"""FastAPI router exposing the 6-technique Data Engine / Self-Improving Flywheel APIs."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from ..core.config import Config
from ..repositories.flywheel_repository import FlywheelRepository
from ..repositories.project_repository import ProjectRepository
from ..repositories.sample_repository import SampleRepository
from ..services.assist_service import AssistService
from ..services.flywheel_clusters import build_project_clusters
from ..services.flywheel_service import FlywheelService
from .label_router import get_project_repo, get_sample_repo, get_storage_provider

router = APIRouter(prefix="/api/v1/flywheel", tags=["flywheel"])
_shared_assist = AssistService()


class ScanStartRequest(BaseModel):
    limit: int | None = Field(default=None, ge=1, le=50000)
    only_unscanned: bool = False
    checkpoint_path: str | None = None
    conf_thres: float = Field(default=0.25, ge=0.05, le=0.95)


class PseudoLabelRequest(BaseModel):
    max_frames: int = Field(default=200, ge=1, le=5000)
    min_det_conf: float = Field(default=0.78, ge=0.3, le=0.99)
    max_uncertainty: float = Field(default=0.38, ge=0.05, le=0.95)
    checkpoint_path: str | None = None


class GoldValFreezeRequest(BaseModel):
    count: int = Field(default=300, ge=1, le=20000)
    replace: bool = False


class SampleFlagsPatch(BaseModel):
    is_dagger: bool | None = None
    is_gold_val: bool | None = None
    is_pseudo: bool | None = None
    sample_weight: float | None = Field(default=None, ge=0.1, le=10.0)


class CorrectionRecordRequest(BaseModel):
    ai_draft: dict[str, Any]
    saved_label: dict[str, Any]


class BulkDaggerRequest(BaseModel):
    filenames: list[str]
    is_dagger: bool = True
    weight: float = Field(default=2.5, ge=0.5, le=10.0)


def get_flywheel_repo() -> FlywheelRepository:
    return FlywheelRepository(Config.DB_PATH)


def get_flywheel_service(
    fw_repo: FlywheelRepository = Depends(get_flywheel_repo),
    sample_repo: SampleRepository = Depends(get_sample_repo),
    storage=Depends(get_storage_provider),
) -> FlywheelService:
    return FlywheelService(fw_repo, sample_repo, storage, _shared_assist)


@router.get("/{project_id}/overview")
def get_flywheel_overview(
    project_id: int, svc: FlywheelService = Depends(get_flywheel_service)
):
    return svc.get_overview(project_id)


@router.post("/{project_id}/scan")
def start_flywheel_scan(
    project_id: int,
    payload: ScanStartRequest,
    svc: FlywheelService = Depends(get_flywheel_service),
):
    try:
        return svc.start_scan(
            project_id=project_id,
            limit=payload.limit,
            only_unscanned=payload.only_unscanned,
            checkpoint_path=payload.checkpoint_path,
            conf_thres=payload.conf_thres,
        )
    except (ValueError, FileNotFoundError, RuntimeError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/{project_id}/scan/cancel")
def cancel_flywheel_scan(
    project_id: int, svc: FlywheelService = Depends(get_flywheel_service)
):
    return svc.cancel_scan(project_id)


@router.get("/{project_id}/queue")
def list_flywheel_queue(
    project_id: int,
    mode: str = Query(default="error"),
    limit: int = Query(default=60, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    min_error: float | None = Query(default=None, ge=0.0, le=1.0),
    error_flag: str | None = Query(default=None),
    fw_repo: FlywheelRepository = Depends(get_flywheel_repo),
):
    return fw_repo.list_ranked_queue(
        project_id,
        mode=mode,
        limit=limit,
        offset=offset,
        min_error=min_error,
        error_flag=error_flag,
    )


@router.get("/{project_id}/queue/count")
def count_flywheel_queue(
    project_id: int,
    mode: str = Query(default="error"),
    min_error: float | None = Query(default=None, ge=0.0, le=1.0),
    error_flag: str | None = Query(default=None),
    fw_repo: FlywheelRepository = Depends(get_flywheel_repo),
):
    return {
        "count": fw_repo.count_ranked_queue(
            project_id, mode=mode, min_error=min_error, error_flag=error_flag
        )
    }


@router.get("/{project_id}/clusters")
def list_visual_similarity_clusters(
    project_id: int,
    sim_threshold: float = Query(default=0.85, ge=0.5, le=0.99),
    min_cluster_size: int = Query(default=3, ge=2, le=100),
    sort_by: str = Query(default="inconsistency"),
    limit: int = Query(default=40, ge=0, le=1000),
    offset: int = Query(default=0, ge=0),
    fw_repo: FlywheelRepository = Depends(get_flywheel_repo),
    sample_repo: SampleRepository = Depends(get_sample_repo),
    project_repo: ProjectRepository = Depends(get_project_repo),
):
    return build_project_clusters(
        fw_repo,
        sample_repo,
        project_repo,
        project_id=project_id,
        sim_threshold=sim_threshold,
        min_cluster_size=min_cluster_size,
        sort_by=sort_by,
        limit=limit,
        offset=offset,
    )


@router.get("/{project_id}/similar/{filename}")
def mine_similar_failures(
    project_id: int,
    filename: str,
    top_k: int = Query(default=0, ge=0, le=50000),
    min_sim: float = Query(default=0.0, ge=0.0, le=0.99),
    include_unlabeled: bool = True,
    include_data: bool = True,
    checkpoint_path: str | None = None,
    svc: FlywheelService = Depends(get_flywheel_service),
):
    try:
        return svc.find_similar(
            project_id,
            filename,
            top_k=top_k,
            include_unlabeled=include_unlabeled,
            checkpoint_path=checkpoint_path,
            min_sim=min_sim,
            include_data=include_data,
        )
    except (FileNotFoundError, RuntimeError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/{project_id}/pseudo-label")
def run_teacher_pseudo_label(
    project_id: int,
    payload: PseudoLabelRequest,
    svc: FlywheelService = Depends(get_flywheel_service),
):
    try:
        return svc.run_pseudo_label(
            project_id=project_id,
            max_frames=payload.max_frames,
            min_det_conf=payload.min_det_conf,
            max_uncertainty=payload.max_uncertainty,
            checkpoint_path=payload.checkpoint_path,
        )
    except (FileNotFoundError, RuntimeError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/{project_id}/gold-val/freeze")
def freeze_project_gold_val(
    project_id: int,
    payload: GoldValFreezeRequest,
    svc: FlywheelService = Depends(get_flywheel_service),
):
    try:
        return svc.freeze_gold_val(project_id, count=payload.count, replace=payload.replace)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/{project_id}/dagger/bulk")
def bulk_tag_dagger_slice(
    project_id: int,
    payload: BulkDaggerRequest,
    svc: FlywheelService = Depends(get_flywheel_service),
):
    return svc.bulk_tag_dagger(
        project_id, payload.filenames, is_dagger=payload.is_dagger, weight=payload.weight
    )


@router.get("/sample/{filename}")
def get_sample_flywheel_meta(
    filename: str, fw_repo: FlywheelRepository = Depends(get_flywheel_repo)
):
    return fw_repo.get_sample_meta(filename) or {
        "filename": filename,
        "error_score": 0.0,
        "uncertainty_score": 0.0,
        "priority_score": 0.0,
        "correction_delta": 0.0,
        "sample_weight": 1.0,
        "is_dagger": False,
        "is_gold_val": False,
        "is_pseudo": False,
        "error_flags": [],
        "pred_summary": {},
        "has_embedding": False,
    }


@router.patch("/sample/{filename}/flags")
def patch_sample_flywheel_flags(
    filename: str,
    payload: SampleFlagsPatch,
    sample_repo: SampleRepository = Depends(get_sample_repo),
    fw_repo: FlywheelRepository = Depends(get_flywheel_repo),
):
    sample = sample_repo.get_sample(filename)
    if sample is None:
        raise HTTPException(status_code=404, detail="Sample not found")
    weight = payload.sample_weight
    if weight is None and payload.is_dagger is not None:
        weight = 2.5 if payload.is_dagger else 1.0
    return fw_repo.update_sample_flags(
        filename,
        sample.project_id,
        is_dagger=payload.is_dagger,
        is_gold_val=payload.is_gold_val,
        is_pseudo=payload.is_pseudo,
        sample_weight=weight,
    )


@router.post("/sample/{filename}/correction")
def record_sample_correction(
    filename: str,
    payload: CorrectionRecordRequest,
    svc: FlywheelService = Depends(get_flywheel_service),
):
    try:
        return svc.record_correction(filename, payload.ai_draft, payload.saved_label)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
