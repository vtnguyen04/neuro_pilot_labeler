"""Model-assisted auto-labeling service powered by NeuroPilot checkpoints.

Supports both direct in-process inference (when `torch` and `neuro_pilot` are installed in the
current environment) and a persistent warm GPU worker subprocess (`NEUROPILOT_PYTHON`) when the
labeler server runs in a lightweight virtual environment.
"""

from __future__ import annotations

import atexit
import base64
import json
import os
import subprocess
import sys
import threading
from pathlib import Path
from typing import Any

from ..utils.spline import fit_bspline_handles

MODEL_CATALOG: dict[str, dict[str, str]] = {
    "pilot_mhp_v2": {
        "name": "NeuroPilot v2 (Waypoints + BBox)",
        "rel_pt": "pilot_mhp_v2.pt",
        "mode": "multitask",
    },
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
    local_dir = Path(__file__).resolve().parents[2] / "models"
    return local_dir if local_dir.is_dir() else None


def _resolve_checkpoint_path(model_id: str) -> Path | None:
    if model_id == "pilot_mhp_v2":
        env_ckpt = os.environ.get("NEUROPILOT_V2_CKPT")
        if env_ckpt and Path(env_ckpt).is_file():
            return Path(env_ckpt)
    root = _discover_models_dir()
    if root and model_id in MODEL_CATALOG:
        cand = root / MODEL_CATALOG[model_id]["rel_pt"]
        if cand.is_file():
            return cand
        flat = root / Path(MODEL_CATALOG[model_id]["rel_pt"]).name
        if flat.is_file():
            return flat
    return None


def _in_process_ready() -> bool:
    e2e_dir = os.environ.get("NEUROPILOT_E2E_DIR")
    if e2e_dir and Path(e2e_dir).is_dir() and e2e_dir not in sys.path:
        sys.path.insert(0, e2e_dir)
    try:
        import neuro_pilot  # noqa: F401
        import torch  # noqa: F401

        return True
    except ImportError:
        return False


def _discover_worker_python() -> str | None:
    env_py = os.environ.get("NEUROPILOT_PYTHON")
    if env_py and Path(env_py).is_file():
        return env_py
    return None


class _WorkerBridge:
    """Thread-safe persistent worker process keeping GPU checkpoints hot across frames."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._proc: subprocess.Popen[str] | None = None
        self._python_path: str | None = None
        self._verified: bool | None = None
        atexit.register(self.close)

    def close(self) -> None:
        with self._lock:
            if self._proc is not None:
                try:
                    self._proc.terminate()
                    self._proc.wait(timeout=2)
                except Exception:
                    pass
                self._proc = None

    def _ensure_started(self, py_exec: str) -> subprocess.Popen[str]:
        if self._proc is not None and self._proc.poll() is None and self._python_path == py_exec:
            return self._proc
        worker_script = Path(__file__).resolve().with_name("assist_worker.py")
        env = os.environ.copy()
        self._proc = subprocess.Popen(
            [py_exec, str(worker_script)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            text=True,
            bufsize=1,
            env=env,
        )
        self._python_path = py_exec
        return self._proc

    def call(self, payload: dict[str, Any]) -> dict[str, Any]:
        py_exec = _discover_worker_python()
        if not py_exec:
            raise RuntimeError("Set NEUROPILOT_PYTHON (or install torch & neuro_pilot) for AI assist.")
        with self._lock:
            proc = self._ensure_started(py_exec)
            assert proc.stdin is not None and proc.stdout is not None
            proc.stdin.write(json.dumps(payload) + "\n")
            proc.stdin.flush()
            line = proc.stdout.readline()
            if not line:
                self._proc = None
                raise RuntimeError("AI assist worker exited unexpectedly.")
            resp = json.loads(line)
            if not resp.get("ok"):
                raise RuntimeError(resp.get("error", "AI assist worker error"))
            return resp

    def is_ready(self) -> bool:
        py_exec = _discover_worker_python()
        if not py_exec:
            return False
        if self._verified is not None and self._python_path == py_exec:
            return self._verified
        try:
            resp = self.call({"cmd": "ping"})
            self._verified = bool(resp.get("ok"))
        except Exception:
            self._verified = False
        return self._verified


class AssistService:
    """Lazy-cached inference bridge turning NeuroPilot `.pt` outputs into label drafts."""

    _cache: dict[str, Any] = {}
    _worker = _WorkerBridge()

    def _backend_ready(self) -> bool:
        return _in_process_ready() or self._worker.is_ready()

    def list_models(self) -> list[dict[str, Any]]:
        can_run = self._backend_ready()
        items: list[dict[str, Any]] = []
        for key, meta in MODEL_CATALOG.items():
            pt_file = _resolve_checkpoint_path(key)
            exists = bool(pt_file and pt_file.is_file())
            items.append(
                {
                    "id": key,
                    "name": meta["name"],
                    "mode": meta["mode"],
                    "available": bool(can_run and exists),
                    "checkpoint": str(pt_file) if exists else None,
                    "reason": (
                        "ready"
                        if (can_run and exists)
                        else ("missing checkpoint" if can_run else "neuro_pilot/torch not configured")
                    ),
                }
            )
        return items

    def run_assist(
        self,
        image_source: Path | bytes,
        models: list[str],
        conf_thres: float = 0.35,
        command: int = 0,
        include_bboxes: bool = True,
        include_waypoints: bool = True,
        include_depth_overlay: bool = False,
        checkpoint_path: str | None = None,
    ) -> dict[str, Any]:
        requested = list(models)
        if include_depth_overlay and "scene3d" not in requested:
            requested.append("scene3d")

        specs: list[dict[str, str]] = []
        if checkpoint_path and checkpoint_path.strip():
            ckpt = Path(checkpoint_path.strip()).expanduser()
            if not ckpt.is_file():
                raise FileNotFoundError(f"Checkpoint not found: {ckpt}")
            specs.append({"id": "custom", "path": str(ckpt)})
        else:
            for mid in requested:
                if mid not in MODEL_CATALOG:
                    raise ValueError(f"Unknown assist model: {mid}")
                pt_file = _resolve_checkpoint_path(mid)
                if not pt_file or not pt_file.is_file():
                    raise FileNotFoundError(
                        f"Checkpoint not found for '{mid}'. Set NEUROPILOT_V2_CKPT or NEUROPILOT_MODELS_DIR."
                    )
                specs.append({"id": mid, "path": str(pt_file)})

        if not specs:
            raise ValueError("Select at least one assist model or provide a checkpoint path.")

        req_payload: dict[str, Any] = {
            "specs": specs,
            "conf_thres": conf_thres,
            "command": command,
            "include_bboxes": include_bboxes,
            "include_waypoints": include_waypoints,
        }
        if isinstance(image_source, bytes):
            req_payload["image_b64"] = base64.b64encode(image_source).decode("ascii")
        else:
            req_payload["image_path"] = str(image_source)

        if _in_process_ready():
            from .assist_worker import _run_request

            draft = _run_request(self._cache, req_payload)
        else:
            resp = self._worker.call(req_payload)
            draft = resp["result"]

        # Fit 4 smooth C2 B-spline control handles automatically for editable trajectory drafts
        wps = draft.get("waypoints") or []
        if len(wps) >= 2:
            draft["control_points"] = fit_bspline_handles(wps, num_handles=4)
        else:
            draft["control_points"] = []

        return draft

    def run_audit_batch(
        self,
        items: list[dict[str, Any]],
        checkpoint_path: str | None = None,
        conf_thres: float = 0.25,
    ) -> tuple[list[dict[str, Any]], str]:
        """Execute warm GPU audit batch returning detections, waypoints, MHP stats & embeddings."""
        if checkpoint_path and checkpoint_path.strip():
            ckpt = Path(checkpoint_path.strip()).expanduser()
        else:
            ckpt = _resolve_checkpoint_path("pilot_mhp_v2")
        if ckpt is None or not ckpt.is_file():
            raise FileNotFoundError(
                "No NeuroPilot v2 checkpoint available. Set NEUROPILOT_V2_CKPT or pass checkpoint_path."
            )

        payload = {
            "cmd": "audit_batch",
            "checkpoint_path": str(ckpt),
            "conf_thres": conf_thres,
            "items": items,
        }
        if _in_process_ready():
            from .assist_worker import _run_audit_batch

            return _run_audit_batch(self._cache, payload), ckpt.name
        resp = self._worker.call(payload)
        return resp["results"], ckpt.name
