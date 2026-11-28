"""Upload router for handling file uploads."""

from fastapi import APIRouter, Depends, File, Form, UploadFile

from app.core.config import Config
from app.core.storage.storage_provider import MinioStorageProvider
from app.repositories.project_repository import ProjectRepository
from app.repositories.sample_repository import SampleRepository
from app.services.hindsight_odometry import CAMERA_PRESETS
from app.services.upload_service import UploadService

router = APIRouter(prefix="/api/v1/upload", tags=["upload"])


def get_upload_service():
    db_path = Config.DB_PATH
    sample_repo = SampleRepository(db_path)
    project_repo = ProjectRepository(db_path)
    storage = MinioStorageProvider(
        endpoint=Config.MINIO_ENDPOINT,
        access_key=Config.MINIO_ACCESS_KEY,
        secret_key=Config.MINIO_SECRET_KEY,
        bucket_name=Config.MINIO_BUCKET_NAME,
        secure=Config.MINIO_SECURE,
    )
    return UploadService(sample_repo, project_repo, storage)


@router.post("/images")
async def upload_images(
    project_id: int = Form(...),
    files: list[UploadFile] = File(...),
    service: UploadService = Depends(get_upload_service),
):
    """Upload multiple images to a project."""
    return await service.upload_images(files, project_id)


@router.post("/video")
async def upload_video(
    project_id: int = Form(...),
    sample_rate: int = Form(5),
    file: UploadFile = File(...),
    service: UploadService = Depends(get_upload_service),
):
    """
    Upload video and extract frames.

    Args:
        project_id: Target project ID
        sample_rate: Frames per second to extract (1-30)
        file: Video file
    """
    return await service.upload_video(file, project_id, sample_rate)


@router.post("/folder")
async def upload_folder(
    project_id: int = Form(...), file: UploadFile = File(...), service: UploadService = Depends(get_upload_service)
):
    """Upload ZIP folder and auto-filter images."""
    return await service.upload_folder_zip(file, project_id)


@router.post("/export")
async def upload_export(
    project_id: int = Form(...), file: UploadFile = File(...), service: UploadService = Depends(get_upload_service)
):
    """Import previously exported ZIP with labels."""
    return await service.upload_export_zip(file, project_id)


@router.get("/camera-presets")
def list_camera_presets():
    """Return available pinhole calibration presets for 3D hindsight trajectory projection."""
    return list(CAMERA_PRESETS.values())


@router.post("/driving-log")
async def upload_driving_log(
    project_id: int = Form(...),
    video: UploadFile = File(...),
    telemetry: UploadFile | None = File(None),
    sample_rate: int = Form(5),
    camera_preset: str = Form("automotive_1x"),
    cam_height_m: float | None = Form(None),
    hfov_deg: float | None = Form(None),
    pitch_deg: float | None = Form(None),
    default_speed_mps: float = Form(5.0),
    min_horizon_s: float = Form(2.0),
    service: UploadService = Depends(get_upload_service),
):
    """Ingest dashcam video (+ optional CSV/JSONL telemetry) and auto-label 3D+2D hindsight plans."""
    return await service.upload_driving_log(
        video=video,
        project_id=project_id,
        telemetry=telemetry,
        sample_rate=sample_rate,
        camera_preset=camera_preset,
        cam_height_m=cam_height_m,
        hfov_deg=hfov_deg,
        pitch_deg=pitch_deg,
        default_speed_mps=default_speed_mps,
        min_horizon_s=min_horizon_s,
    )
