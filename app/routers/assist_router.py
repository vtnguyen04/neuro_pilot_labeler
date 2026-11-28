"""FastAPI router exposing NeuroPilot AI auto-labeling endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException

from ..core.storage.hybrid_storage import HybridImageProvider
from ..repositories.sample_repository import SampleRepository
from ..schemas.label import AssistRequest
from ..services.assist_service import AssistService
from .label_router import get_sample_repo, get_storage_provider

router = APIRouter(prefix="/api/v1/assist", tags=["assist"])
_assist_service = AssistService()


@router.get("/models")
def list_assist_models():
    """Return available NeuroPilot Zoo models ready for AI-assisted labeling."""
    return _assist_service.list_models()


@router.post("/predict/{filename}")
def predict_assist(
    filename: str,
    payload: AssistRequest,
    sample_repo: SampleRepository = Depends(get_sample_repo),
    storage: HybridImageProvider = Depends(get_storage_provider),
):
    """Run selected NeuroPilot models on a stored sample and return draft labels."""
    sample = sample_repo.get_sample(filename)
    resolved = storage.resolve_file_path(filename, sample.image_path if sample else None)
    if resolved is None:
        raise HTTPException(status_code=404, detail=f"Image '{filename}' not found")
    try:
        return _assist_service.run_assist(
            image_source=resolved,
            models=payload.models,
            conf_thres=payload.conf_thres,
            command=payload.command,
            include_bboxes=payload.include_bboxes,
            include_waypoints=payload.include_waypoints,
            include_depth_overlay=payload.include_depth_overlay,
            checkpoint_path=payload.checkpoint_path,
        )
    except (ValueError, FileNotFoundError, RuntimeError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
