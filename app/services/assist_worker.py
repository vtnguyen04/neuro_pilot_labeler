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


def _attach_audit_hooks(runner: Any) -> tuple[dict[str, Any], list[Any]]:
    """Attach lightweight forward hooks for FastViT 256-D embeddings & TrajMHPHead uncertainty."""
    captured: dict[str, Any] = {}
    handles: list[Any] = []
    inner = getattr(runner, "model", None)
    layers = getattr(inner, "layers", None) if inner is not None else None
    if layers is None:
        return captured, handles

    feat_layer = None
    mhp_layer = None
    for layer in layers:
        cls_name = type(layer).__name__
        if cls_name in {"VPSPPF", "FastViTHead", "SPPF"}:
            feat_layer = layer
        elif "TrajMHP" in cls_name or "MHP" in cls_name:
            mhp_layer = layer

    if feat_layer is not None:
        def _feat_hook(_m: Any, _inp: Any, out: Any) -> None:
            if hasattr(out, "detach") and out.ndim == 4:
                captured["feat"] = out.detach().mean(dim=(2, 3))[0].float().cpu().numpy()

        handles.append(feat_layer.register_forward_hook(_feat_hook))

    if mhp_layer is not None:
        def _mhp_hook(_m: Any, _inp: Any, out: Any) -> None:
            if isinstance(out, dict):
                if "mode_logits" in out and hasattr(out["mode_logits"], "detach"):
                    captured["mode_logits"] = out["mode_logits"].detach()[0].float().cpu().numpy()
                if "mu" in out and hasattr(out["mu"], "detach"):
                    captured["mu"] = out["mu"].detach()[0].float().cpu().numpy()
                if "log_b" in out and hasattr(out["log_b"], "detach"):
                    captured["log_b"] = out["log_b"].detach()[0].float().cpu().numpy()

        handles.append(mhp_layer.register_forward_hook(_mhp_hook))

    return captured, handles


def _run_audit_batch(cache: dict[str, Any], req: dict[str, Any]) -> list[dict[str, Any]]:
    """Run warm GPU inference on a batch of frames returning detections, waypoints, MHP stats & embeddings."""
    import torch
    from neuro_pilot import NeuroPilot

    pt_path = str(req["checkpoint_path"])
    if not Path(pt_path).is_file():
        raise FileNotFoundError(f"Checkpoint not found: {pt_path}")
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    if pt_path not in cache:
        cache[pt_path] = NeuroPilot(pt_path, device=dev)
    runner = cache[pt_path]
    conf_thres = float(req.get("conf_thres", 0.25))

    captured, handles = _attach_audit_hooks(runner)
    results: list[dict[str, Any]] = []
    try:
        for item in req.get("items", []):
            fname = str(item["filename"])
            img_path = item.get("image_path")
            img_b64 = item.get("image_b64")
            cmd = int(item.get("command", 0))
            if img_path:
                bgr = cv2.imread(str(img_path), cv2.IMREAD_COLOR)
            elif img_b64:
                arr = np.frombuffer(base64.b64decode(img_b64), dtype=np.uint8)
                bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
            else:
                bgr = None
            if bgr is None:
                results.append({"filename": fname, "ok": False})
                continue

            captured.clear()
            img_h, img_w = bgr.shape[:2]
            try:
                out = runner.predict(bgr, command=cmd, conf=conf_thres)
            except TypeError:
                try:
                    out = runner.predict(bgr, conf=conf_thres)
                except TypeError:
                    out = runner.predict(bgr)

            boxes, wps = _extract_multitask_output(
                out, img_w, img_h, conf_thres, include_bboxes=True, include_waypoints=True
            )
            det_confs = [float(b.get("confidence", 0.0)) for b in boxes]

            # MHP entropy, top-1 vs top-2 mode spread, and Laplace scale uncertainty
            mhp_entropy: float | None = None
            mode_spread: float | None = None
            laplace_std: float | None = None
            if "mode_logits" in captured:
                logits = captured["mode_logits"].reshape(-1).astype(np.float64)
                if logits.size > 1:
                    shifted = logits - np.max(logits)
                    probs = np.exp(shifted)
                    probs = probs / max(float(probs.sum()), 1e-12)
                    ent = -float(np.sum(probs * np.log(np.clip(probs, 1e-12, 1.0))))
                    mhp_entropy = round(ent / float(np.log(logits.size)), 4)
                    if "mu" in captured and captured["mu"].ndim == 3:
                        order = np.argsort(probs)[::-1]
                        top1, top2 = captured["mu"][order[0]], captured["mu"][order[1]]
                        mode_spread = round(float(np.linalg.norm(top1 - top2, axis=1).mean()), 5)
            if "log_b" in captured:
                laplace_std = round(float(np.exp(np.clip(captured["log_b"], -6.0, 2.0)).mean()), 5)

            emb_b64: str | None = None
            if "feat" in captured:
                vec = captured["feat"].astype(np.float32)
                norm = float(np.linalg.norm(vec))
                if norm > 1e-9:
                    vec = vec / norm
                emb_b64 = base64.b64encode(vec.astype(np.float16).tobytes()).decode("ascii")
            else:
                # Lightweight deterministic visual fallback descriptor if checkpoint lacks spatial hook
                small = cv2.resize(bgr, (16, 16), interpolation=cv2.INTER_AREA).astype(np.float32)
                vec = small.mean(axis=2).reshape(-1)
                norm = float(np.linalg.norm(vec))
                if norm > 1e-9:
                    vec = vec / norm
                emb_b64 = base64.b64encode(vec.astype(np.float16).tobytes()).decode("ascii")

            results.append(
                {
                    "filename": fname,
                    "ok": True,
                    "bboxes": boxes,
                    "waypoints": wps,
                    "det_confs": det_confs,
                    "mhp_entropy": mhp_entropy,
                    "mode_spread": mode_spread,
                    "laplace_std": laplace_std,
                    "embedding_b64": emb_b64,
                }
            )
    finally:
        for h in handles:
            h.remove()
    return results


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
            elif req.get("cmd") == "audit_batch":
                resp = {"ok": True, "results": _run_audit_batch(cache, req)}
            else:
                result = _run_request(cache, req)
                resp = {"ok": True, "result": result}
        except Exception as exc:
            resp = {"ok": False, "error": f"{type(exc).__name__}: {exc}"}

        real_stdout.write(json.dumps(resp) + "\n")
        real_stdout.flush()


if __name__ == "__main__":
    main()
