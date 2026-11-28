"""Persistent JSON-lines GPU worker for NeuroPilot auto-labeling checkpoints.

Runs inside a Python environment that has `torch` + `neuro_pilot` installed (e.g. via
`NEUROPILOT_PYTHON`) so lightweight labeler servers can still execute GPU inference at ~15ms/frame.
"""

from __future__ import annotations

import base64
import json
import os
import sys
import uuid
from pathlib import Path
from typing import Any

import cv2
import numpy as np


def _bootstrap_neuropilot() -> None:
    e2e_dir = os.environ.get("NEUROPILOT_E2E_DIR")
    if e2e_dir and Path(e2e_dir).is_dir() and e2e_dir not in sys.path:
        sys.path.insert(0, e2e_dir)


def _extract_multitask_output(
    out: dict[str, Any],
    img_w: int,
    img_h: int,
    conf_thres: float,
    include_bboxes: bool,
    include_waypoints: bool,
) -> tuple[list[dict[str, Any]], list[dict[str, float]]]:
    bboxes: list[dict[str, Any]] = []
    waypoints: list[dict[str, float]] = []

    if include_bboxes:
        dets = out.get("detections") or out.get("boxes") or []
        ref_wh = out.get("img_wh") or (img_w, img_h)
        ref_w = float(ref_wh[0]) if ref_wh and ref_wh[0] else float(img_w)
        ref_h = float(ref_wh[1]) if ref_wh and ref_wh[1] else float(img_h)
        for idx, row in enumerate(dets):
            if len(row) < 6:
                continue
            x1, y1, x2, y2, score, cid = (
                float(row[0]),
                float(row[1]),
                float(row[2]),
                float(row[3]),
                float(row[4]),
                int(row[5]),
            )
            if score < conf_thres:
                continue
            if max(x2, y2) > 1.5:
                x1, x2 = x1 / max(ref_w, 1.0), x2 / max(ref_w, 1.0)
                y1, y2 = y1 / max(ref_h, 1.0), y2 / max(ref_h, 1.0)
            x1, x2 = max(0.0, min(1.0, x1)), max(0.0, min(1.0, x2))
            y1, y2 = max(0.0, min(1.0, y1)), max(0.0, min(1.0, y2))
            bw, bh = max(0.0, x2 - x1), max(0.0, y2 - y1)
            if bw < 0.0015 or bh < 0.0015:
                continue
            bboxes.append(
                {
                    "cx": round((x1 + x2) / 2.0, 5),
                    "cy": round((y1 + y2) / 2.0, 5),
                    "w": round(bw, 5),
                    "h": round(bh, 5),
                    "category": cid,
                    "id": f"ai_box_{uuid.uuid4().hex[:8]}_{idx}",
                    "confidence": round(score, 3),
                    "is_cipo": False,
                    "attributes": {"source": "neuropilot"},
                }
            )

    if include_waypoints and out.get("waypoints") is not None:
        raw_wps = np.asarray(out["waypoints"], dtype=np.float32)
        if raw_wps.ndim == 3:
            raw_wps = raw_wps[0]
        if raw_wps.ndim == 2 and raw_wps.shape[1] >= 2:
            for pt in raw_wps:
                wx = float(np.clip(pt[0], 0.0, 1.0))
                wy = float(np.clip(pt[1], 0.0, 1.0))
                waypoints.append({"x": round(wx, 5), "y": round(wy, 5)})

    return bboxes, waypoints


def _run_request(cache: dict[str, Any], req: dict[str, Any]) -> dict[str, Any]:
    import torch
    from neuro_pilot import NeuroPilot

    img_b64 = req.get("image_b64")
    img_path = req.get("image_path")
    if img_b64:
        arr = np.frombuffer(base64.b64decode(img_b64), dtype=np.uint8)
        bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    elif img_path:
        bgr = cv2.imread(str(img_path), cv2.IMREAD_COLOR)
    else:
        raise ValueError("Missing image input")
    if bgr is None:
        raise ValueError("Unable to decode image for AI assist")

    img_h, img_w = bgr.shape[:2]
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    conf_thres = float(req.get("conf_thres", 0.35))
    command = int(req.get("command", 0))
    include_bboxes = bool(req.get("include_bboxes", True))
    include_waypoints = bool(req.get("include_waypoints", True))

    draft: dict[str, Any] = {
        "bboxes": [],
        "polylines": [],
        "waypoints": [],
        "scene_attributes": {},
        "depth_overlay": None,
        "ran_models": [],
    }

    for spec in req.get("specs", []):
        mid = str(spec["id"])
        pt_path = str(spec["path"])
        if not Path(pt_path).is_file():
            raise FileNotFoundError(f"Checkpoint not found: {pt_path}")
        if pt_path not in cache:
            cache[pt_path] = NeuroPilot(pt_path, device=dev)
        runner = cache[pt_path]

        if mid in {"pilot_mhp_v2", "custom"}:
            try:
                out = runner.predict(bgr, command=command, conf=conf_thres)
            except TypeError:
                try:
                    out = runner.predict(bgr, conf=conf_thres)
                except TypeError:
                    out = runner.predict(bgr)
            boxes, wps = _extract_multitask_output(
                out, img_w, img_h, conf_thres, include_bboxes, include_waypoints
            )
            draft["bboxes"].extend(boxes)
            if wps:
                draft["waypoints"] = wps
        elif mid == "autospeed2":
            out = runner.predict(bgr, conf=conf_thres)
            if include_bboxes:
                for idx, (x1, y1, x2, y2, score, cid) in enumerate(out.get("boxes", [])):
                    draft["bboxes"].append(
                        {
                            "cx": float(((x1 + x2) / 2.0) / 1024.0),
                            "cy": float(((y1 + y2) / 2.0) / 512.0),
                            "w": float((x2 - x1) / 1024.0),
                            "h": float((y2 - y1) / 512.0),
                            "category": 0,
                            "id": f"ai_box_{uuid.uuid4().hex[:8]}_{idx}",
                            "confidence": round(float(score), 3),
                            "is_cipo": cid == 1,
                            "attributes": {"autospeed_cls": int(cid)},
                        }
                    )
        elif mid == "autosteer2":
            out = runner.predict(bgr)
            pts = [{"x": round(x / 1024.0, 4), "y": round(y / 512.0, 4)} for x, y in out.get("points", [])]
            if len(pts) >= 2:
                step = max(1, len(pts) // 12)
                draft["polylines"].append(
                    {
                        "id": f"ai_ego_lane_{uuid.uuid4().hex[:8]}",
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
            if include_waypoints:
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


def main() -> None:
    _bootstrap_neuropilot()
    # Redirect library startup logs away from stdout protocol channel
    real_stdout = sys.stdout
    sys.stdout = sys.stderr

    cache: dict[str, Any] = {}
    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
            if req.get("cmd") == "ping":
                import neuro_pilot  # noqa: F401
                import torch

                resp: dict[str, Any] = {
                    "ok": True,
                    "cuda": bool(torch.cuda.is_available()),
                    "torch": str(torch.__version__),
                }
            else:
                result = _run_request(cache, req)
                resp = {"ok": True, "result": result}
        except Exception as exc:
            resp = {"ok": False, "error": f"{type(exc).__name__}: {exc}"}

        real_stdout.write(json.dumps(resp) + "\n")
        real_stdout.flush()


if __name__ == "__main__":
    main()
