"""Model-assisted auto-labeling service powered by NeuroPilot Zoo checkpoints."""

from __future__ import annotations

import base64
import os
import sys
from pathlib import Path
from typing import Any

import cv2
import numpy as np

MODEL_CATALOG: dict[str, dict[str, str]] = {
    "autospeed2": {
        "name": "CIPO & Vehicle Detector",
        "rel_pt": "perception/cipo.pt",
        "mode": "bbox",
    },
    "autosteer2": {
        "name": "Ego Lane Detector",
        "rel_pt": "perception/lane.pt",
        "mode": "lane",
    },
    "autodrive": {
        "name": "Lead Distance & Curvature",
        "rel_pt": "perception/drive.pt",
        "mode": "scene",
    },
    "scene3d": {
        "name": "Monocular 3D Depth",
        "rel_pt": "perception/depth.pt",
        "mode": "depth",
    },
    "openpilot_small": {
        "name": "E2E Planner Small",
        "rel_pt": "planner/pilot_s.pt",
        "mode": "trajectory",
    },
}


def _discover_models_dir() -> Path | None:
    env_dir = os.environ.get("NEUROPILOT_MODELS_DIR")
    if env_dir and Path(env_dir).is_dir():
        return Path(env_dir)
    default_rel = Path.home() / "Documents/AI-project/Vinfast/onnx_reverse_engineering/converted_pt"
    return default_rel if default_rel.is_dir() else None


def _ensure_neuropilot_importable() -> bool:
    e2e_dir = os.environ.get("NEUROPILOT_E2E_DIR") or str(Path.home() / "Documents/AI-project/e2e")
    if Path(e2e_dir).is_dir() and e2e_dir not in sys.path:
        sys.path.insert(0, e2e_dir)
    try:
        import neuro_pilot  # noqa: F401
        import torch  # noqa: F401

        return True
    except ImportError:
        return False


class AssistService:
    """Lazy-cached inference bridge turning NeuroPilot `.pt` outputs into label drafts."""

    _cache: dict[str, Any] = {}

    def list_models(self) -> list[dict[str, Any]]:
        root = _discover_models_dir()
        can_import = _ensure_neuropilot_importable()
        items: list[dict[str, Any]] = []
        for key, meta in MODEL_CATALOG.items():
            pt_file = (root / meta["rel_pt"]) if root else None
            exists = bool(pt_file and pt_file.is_file())
            items.append(
                {
                    "id": key,
                    "name": meta["name"],
                    "mode": meta["mode"],
                    "available": bool(can_import and exists),
                    "reason": (
                        "ready"
                        if (can_import and exists)
                        else ("missing checkpoint" if can_import else "neuro_pilot/torch not in env")
                    ),
                }
            )
        return items

    def _get_model(self, model_id: str) -> Any:
        if model_id in self._cache:
            return self._cache[model_id]
        if model_id not in MODEL_CATALOG:
            raise ValueError(f"Unknown assist model: {model_id}")
        if not _ensure_neuropilot_importable():
            raise RuntimeError("Install torch & neuro_pilot (or set NEUROPILOT_E2E_DIR) for AI assist.")
        root = _discover_models_dir()
        pt_file = (root / MODEL_CATALOG[model_id]["rel_pt"]) if root else None
        if not pt_file or not pt_file.is_file():
            raise FileNotFoundError(f"Checkpoint not found for '{model_id}'. Set NEUROPILOT_MODELS_DIR.")

        import torch
        from neuro_pilot import NeuroPilot

        dev = "cuda" if torch.cuda.is_available() else "cpu"
        runner = NeuroPilot(pt_file, device=dev)
        self._cache[model_id] = runner
        return runner

    @staticmethod
    def _decode_bgr(image_source: Path | bytes) -> np.ndarray:
        if isinstance(image_source, bytes):
            arr = np.frombuffer(image_source, dtype=np.uint8)
            img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        else:
            img = cv2.imread(str(image_source), cv2.IMREAD_COLOR)
        if img is None:
            raise ValueError("Unable to decode image for AI assist")
        return img

    def run_assist(
        self,
        image_source: Path | bytes,
        models: list[str],
        conf_thres: float = 0.45,
        include_depth_overlay: bool = False,
    ) -> dict[str, Any]:
        bgr = self._decode_bgr(image_source)
        draft: dict[str, Any] = {
            "bboxes": [],
            "polylines": [],
            "waypoints": [],
            "scene_attributes": {},
            "depth_overlay": None,
            "ran_models": [],
        }

        requested = list(models)
        if include_depth_overlay and "scene3d" not in requested:
            requested.append("scene3d")

        for mid in requested:
            runner = self._get_model(mid)
            if mid == "autospeed2":
                out = runner.predict(bgr, conf=conf_thres)
                for idx, (x1, y1, x2, y2, score, cid) in enumerate(out["boxes"]):
                    draft["bboxes"].append(
                        {
                            "cx": float(((x1 + x2) / 2.0) / 1024.0),
                            "cy": float(((y1 + y2) / 2.0) / 512.0),
                            "w": float((x2 - x1) / 1024.0),
                            "h": float((y2 - y1) / 512.0),
                            "category": 0,
                            "id": f"ai_box_{idx}",
                            "confidence": round(float(score), 3),
                            "is_cipo": cid == 1,
                            "attributes": {"autospeed_cls": int(cid)},
                        }
                    )
            elif mid == "autosteer2":
                out = runner.predict(bgr)
                pts = [{"x": round(x / 1024.0, 4), "y": round(y / 512.0, 4)} for x, y in out["points"]]
                if len(pts) >= 2:
                    step = max(1, len(pts) // 12)
                    draft["polylines"].append(
                        {
                            "id": "ai_ego_lane",
                            "points": pts[::step],
                            "lane_type": "center",
                            "style": "dashed",
                            "confidence": 0.9,
                        }
                    )
            elif mid == "autodrive":
                out = runner.predict(bgr)
                draft["scene_attributes"]["cipo_distance_m"] = round(float(out["distance_m"]), 1)
                draft["scene_attributes"]["curvature"] = round(float(out["curvature"]), 5)
            elif mid == "scene3d":
                out = runner.predict(bgr)
                ok, png_buf = cv2.imencode(".png", out["depth_vis"])
                if ok:
                    b64 = base64.b64encode(png_buf.tobytes()).decode("ascii")
                    draft["depth_overlay"] = f"data:image/png;base64,{b64}"
            elif mid == "openpilot_small":
                out = runner.predict(bgr, wide_img=bgr)
                plan = out["plan"]
                pts = []
                for idx in np.linspace(0, min(15, len(plan) - 1), 10, dtype=int):
                    dx = float(plan[idx, 0])
                    dy = float(plan[idx, 1])
                    norm_x = float(np.clip(0.5 + dy / max(dx + 4.0, 4.0) * 1.2, 0.05, 0.95))
                    norm_y = float(np.clip(0.92 - (idx / 16.0) * 0.48, 0.25, 0.95))
                    pts.append({"x": round(norm_x, 4), "y": round(norm_y, 4)})
                draft["waypoints"] = pts
            draft["ran_models"].append(mid)

        return draft
