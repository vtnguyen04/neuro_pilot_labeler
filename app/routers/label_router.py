"""FastAPI router for projects, presets, labels, filters, and frame propagation."""

from __future__ import annotations

import hashlib
import io
import os
import re
from functools import lru_cache
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse, Response, StreamingResponse
from PIL import Image

from ..core.config import Config
from ..core.storage.hybrid_storage import HybridImageProvider
from ..core.storage.storage_provider import MinioStorageProvider
from ..domain.services.annotation_service import AnnotationService
from ..domain.services.project_service import ProjectService
from ..domain.services.sample_service import SampleService
from ..repositories.project_repository import ProjectRepository
from ..repositories.sample_repository import SampleRepository
from ..schemas.label import (
    LabelUpdate,
    ProjectConfigUpdate,
    ProjectCreate,
    PropagateRequest,
    ResampleTrajectoriesRequest,
)

router = APIRouter(prefix="/api/v1/labels", tags=["labels"])


def get_db_path() -> str:
    return Config.DB_PATH


def get_project_repo(db_path=Depends(get_db_path)) -> ProjectRepository:
    return ProjectRepository(db_path)


def get_sample_repo(db_path=Depends(get_db_path)) -> SampleRepository:
    return SampleRepository(db_path)


def get_project_service(
    project_repo=Depends(get_project_repo), sample_repo=Depends(get_sample_repo)
) -> ProjectService:
    return ProjectService(project_repo, sample_repo)


def get_sample_service(sample_repo=Depends(get_sample_repo)) -> SampleService:
    return SampleService(sample_repo)


def get_annotation_service(
    sample_repo=Depends(get_sample_repo), project_repo=Depends(get_project_repo)
) -> AnnotationService:
    return AnnotationService(sample_repo, project_repo)


@lru_cache(maxsize=4)
def _cached_storage_provider(
    endpoint: str,
    access_key: str,
    secret_key: str,
    bucket_name: str,
    secure: bool,
) -> HybridImageProvider:
    minio = MinioStorageProvider(
        endpoint=endpoint,
        access_key=access_key,
        secret_key=secret_key,
        bucket_name=bucket_name,
        secure=secure,
    )
    return HybridImageProvider(minio)


def get_storage_provider() -> HybridImageProvider:
    return _cached_storage_provider(
        Config.MINIO_ENDPOINT,
        Config.MINIO_ACCESS_KEY,
        Config.MINIO_SECRET_KEY,
        Config.MINIO_BUCKET_NAME,
        Config.MINIO_SECURE,
    )


def _get_or_create_thumbnail(source: Path | bytes, cache_key: str, max_w: int) -> Path | bytes:
    thumb_dir = Config.DATA_DIR / ".thumb_cache"
    digest = hashlib.blake2b(f"{cache_key}:{max_w}".encode(), digest_size=12).hexdigest()
    thumb_path = thumb_dir / f"{digest}.jpg"
    if thumb_path.is_file():
        return thumb_path

    img_stream: Path | io.BytesIO = source if isinstance(source, Path) else io.BytesIO(source)
    with Image.open(img_stream) as im:
        im = im.convert("RGB")
        if im.width > max_w:
            new_h = max(1, round(im.height * (max_w / im.width)))
            im = im.resize((max_w, new_h), Image.Resampling.BILINEAR)
        buf = io.BytesIO()
        im.save(buf, format="JPEG", quality=78, optimize=False)
        data = buf.getvalue()

    try:
        thumb_dir.mkdir(parents=True, exist_ok=True)
        tmp = thumb_path.with_name(f"{thumb_path.name}.{os.getpid()}.tmp")
        tmp.write_bytes(data)
        os.replace(tmp, thumb_path)
        return thumb_path
    except OSError:
        return data


@router.get("/presets")
def list_presets():
    return ProjectService.list_presets()


@router.get("/projects")
def get_projects(service: ProjectService = Depends(get_project_service)):
    return service.get_projects()


@router.get("/projects/{project_id}")
def get_project(project_id: int, service: ProjectService = Depends(get_project_service)):
    proj = service.get_project(project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")
    return proj


@router.patch("/projects/{project_id}/config")
def update_project_config(
    project_id: int,
    payload: ProjectConfigUpdate,
    service: ProjectService = Depends(get_project_service),
):
    updated = service.update_config(
        project_id,
        modes=payload.modes,
        classes=payload.classes,
        commands=payload.commands,
        lane_types=payload.lane_types,
        polygon_classes=payload.polygon_classes,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Project not found")
    return updated


@router.get("/projects/{project_id}/analytics")
def get_analytics(project_id: int, service: ProjectService = Depends(get_project_service)):
    return service.get_analytics(project_id)


@router.post("/projects/{project_id}/resample-trajectories")
def resample_project_trajectories(
    project_id: int,
    payload: ResampleTrajectoriesRequest,
    service: AnnotationService = Depends(get_annotation_service),
):
    return service.resample_project_trajectories(project_id, payload)


@router.post("/projects")
def create_project(project: ProjectCreate, service: ProjectService = Depends(get_project_service)):
    return service.create_project(
        name=project.name,
        description=project.description,
        classes=project.classes,
        commands=project.commands,
        preset=project.preset,
        modes=project.modes,
        lane_types=project.lane_types,
        polygon_classes=project.polygon_classes,
    )


@router.delete("/projects/{project_id}")
def delete_project(project_id: int, service: ProjectService = Depends(get_project_service)):
    service.delete_project(project_id)
    return {"status": "success"}


@router.post("/projects/merge")
def merge_projects(payload: dict, service: ProjectService = Depends(get_project_service)):
    project_ids = payload.get("project_ids", [])
    new_name = payload.get("new_name")
    description = payload.get("description")
    if not project_ids or not new_name:
        raise HTTPException(status_code=400, detail="Missing project_ids or new_name")
    new_id = service.merge_projects(project_ids, new_name, description)
    return {"status": "success", "new_project_id": new_id}


@router.get("/projects/{project_id}/classes")
def get_classes(project_id: int, service: ProjectService = Depends(get_project_service)):
    return service.get_classes(project_id)


@router.post("/projects/{project_id}/classes")
def update_classes(
    project_id: int, classes: list[str], service: ProjectService = Depends(get_project_service)
):
    service.update_classes(project_id, classes)
    return {"status": "success"}


@router.delete("/projects/{project_id}/classes/{class_index}")
def delete_class(
    project_id: int, class_index: int, service: ProjectService = Depends(get_project_service)
):
    res = service.delete_class(project_id, class_index)
    if res.get("status") == "error":
        raise HTTPException(status_code=400, detail=res.get("message", "Invalid class index"))
    return res


@router.get("/projects/{project_id}/commands")
def get_commands(project_id: int, service: ProjectService = Depends(get_project_service)):
    return service.get_commands(project_id)


@router.post("/projects/{project_id}/commands")
def update_commands(
    project_id: int, commands: list[str], service: ProjectService = Depends(get_project_service)
):
    service.update_commands(project_id, commands)
    return {"status": "success"}


@router.get("/stats")
def get_stats(project_id: int | None = None, service: SampleService = Depends(get_sample_service)):
    return service.get_stats(project_id)


@router.get("/")
def list_labels(
    limit: int = 100,
    offset: int = 0,
    is_labeled: bool | None = None,
    split: str | None = None,
    project_id: int | None = None,
    class_id: int | None = None,
    command: int | None = None,
    has_control_points: bool | None = None,
    has_lanes: bool | None = None,
    has_polygons: bool | None = None,
    weather: str | None = None,
    time_of_day: str | None = None,
    search: str | None = None,
    summary: bool = False,
    sort_by: str | None = None,
    pool: str | None = None,
    min_error: float | None = Query(default=None, ge=0.0, le=1.0),
    error_flag: str | None = None,
    service: SampleService = Depends(get_sample_service),
):
    return service.get_samples(
        limit,
        offset,
        is_labeled,
        split,
        project_id,
        class_id,
        command,
        has_control_points,
        has_lanes,
        has_polygons,
        weather,
        time_of_day,
        search,
        summary=summary,
        sort_by=sort_by,
        pool=pool,
        min_error=min_error,
        error_flag=error_flag,
    )


@router.get("/image/{filename}")
def get_image(
    filename: str,
    w: int | None = Query(default=None, ge=32, le=1920),
    sample_repo: SampleRepository = Depends(get_sample_repo),
    storage: HybridImageProvider = Depends(get_storage_provider),
):
    image_path: str | None = None
    if hasattr(sample_repo, "get_sample_image_path"):
        image_path = sample_repo.get_sample_image_path(filename) or sample_repo.get_sample_image_path(
            re.sub(r"_dup\d+", "", filename)
        )
    else:
        sample = sample_repo.get_sample(filename) or sample_repo.get_sample(
            re.sub(r"_dup\d+", "", filename)
        )
        image_path = sample.image_path if sample else None

    result = storage.resolve_file_path(filename, image_path)
    if result is None:
        raise HTTPException(status_code=404, detail="Image resource not found.")

    cache_headers = {"Cache-Control": "public, max-age=86400, immutable"}
    if w is not None:
        try:
            thumb = _get_or_create_thumbnail(result, f"{filename}:{image_path or ''}", w)
            if isinstance(thumb, Path):
                return FileResponse(thumb, media_type="image/jpeg", headers=cache_headers)
            return Response(content=thumb, media_type="image/jpeg", headers=cache_headers)
        except Exception:
            pass

    if isinstance(result, bytes):
        return StreamingResponse(io.BytesIO(result), media_type="image/jpeg", headers=cache_headers)
    if isinstance(result, Path):
        return FileResponse(result, headers=cache_headers)


@router.get("/{filename}")
def get_label(filename: str, service: AnnotationService = Depends(get_annotation_service)):
    res = service.get_sample_detail(filename)
    if not res:
        raise HTTPException(status_code=404)
    return res


@router.post("/{filename}")
def save_label(
    filename: str, update: LabelUpdate, service: AnnotationService = Depends(get_annotation_service)
):
    res = service.update_label(filename, update)
    if res.get("status") == "error":
        raise HTTPException(status_code=404, detail=res.get("message", "Sample not found"))
    return res


@router.post("/{filename}/propagate")
def propagate_label(
    filename: str,
    payload: PropagateRequest,
    service: AnnotationService = Depends(get_annotation_service),
):
    res = service.propagate_label(filename, payload)
    if res.get("status") == "error":
        raise HTTPException(status_code=404, detail=res.get("message"))
    return res


@router.post("/batch/delete")
def delete_batch(payload: dict, service: SampleService = Depends(get_sample_service)):
    return service.delete_batch(payload.get("filenames", []))


@router.delete("/{filename}")
def delete_label(filename: str, service: SampleService = Depends(get_sample_service)):
    return service.delete_sample(filename)


@router.post("/{filename}/reset")
def reset_label(filename: str, service: AnnotationService = Depends(get_annotation_service)):
    return service.reset_label(filename)


@router.post("/batch/delete-unlabeled")
def delete_unlabeled_samples(payload: dict, service: SampleService = Depends(get_sample_service)):
    return service.delete_all_unlabeled(payload.get("project_id"))


@router.post("/batch/delete-by-filter")
def delete_by_filter(payload: dict, service: SampleService = Depends(get_sample_service)):
    def _to_bool(val):
        if val is None or isinstance(val, bool):
            return val
        return str(val).lower() == "true"

    res = service.delete_samples_by_filter(
        is_labeled=_to_bool(payload.get("is_labeled")),
        split=payload.get("split"),
        project_id=payload.get("project_id"),
        class_id=payload.get("class_id"),
        command=payload.get("command"),
        has_control_points=_to_bool(payload.get("has_control_points")),
        has_lanes=_to_bool(payload.get("has_lanes")),
        has_polygons=_to_bool(payload.get("has_polygons")),
        weather=payload.get("weather"),
        time_of_day=payload.get("time_of_day"),
        search=payload.get("search"),
    )
    if res.get("status") == "error":
        raise HTTPException(status_code=400, detail=res.get("message", "Delete failed"))
    return res


@router.post("/{filename}/duplicate")
def duplicate_label(
    filename: str, new_filename: str, service: AnnotationService = Depends(get_annotation_service)
):
    return service.duplicate_sample(filename, new_filename)
