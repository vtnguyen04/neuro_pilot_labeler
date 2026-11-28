"""Self-improving Data Engine orchestrating all 6 active/HITL flywheel techniques."""

from __future__ import annotations

import base64
import json
import random
import re
import threading
import time
from pathlib import Path
from typing import Any

from ..domain.models.label import LabelData
from ..repositories.flywheel_repository import FlywheelRepository
from ..repositories.sample_repository import SampleRepository
from ..utils.spline import fit_bspline_handles
from .assist_service import AssistService
from .flywheel_metrics import (
    compute_correction_delta,
    compute_label_error_score,
    compute_trajectory_ade,
    compute_uncertainty_score,
    cosine_top_k,
)

_FRAME_NUM_RE = re.compile(r"^(.*?)(?:_frame_|_)(\d+)\.[^.]+$")


def _clip_prefix(filename: str) -> str:
    m = _FRAME_NUM_RE.match(filename)
    return m.group(1) if m else filename[:16]


class FlywheelService:
    """Coordinates GPU audit scans, similarity mining, pseudo-labeling, DAgger, and Gold Val."""

    _jobs_lock = threading.Lock()
    _jobs: dict[int, dict[str, Any]] = {}
    _cancel_events: dict[int, threading.Event] = {}

    def __init__(
        self,
        flywheel_repo: FlywheelRepository,
        sample_repo: SampleRepository,
        storage: Any,
        assist_service: AssistService | None = None,
    ) -> None:
        self.fw_repo = flywheel_repo
        self.sample_repo = sample_repo
        self.storage = storage
        self.assist = assist_service or AssistService()

    def get_scan_status(self, project_id: int) -> dict[str, Any]:
        with self._jobs_lock:
            job = self._jobs.get(project_id)
            return dict(job) if job else {"status": "idle", "processed": 0, "total": 0}

    def cancel_scan(self, project_id: int) -> dict[str, Any]:
        with self._jobs_lock:
            ev = self._cancel_events.get(project_id)
            if ev is not None:
                ev.set()
            job = self._jobs.get(project_id)
            if job and job.get("status") == "running":
                job["status"] = "cancelling"
        return self.get_scan_status(project_id)

    def get_overview(self, project_id: int) -> dict[str, Any]:
        stats = self.fw_repo.get_project_overview(project_id)
        stats["scan_job"] = self.get_scan_status(project_id)
        return stats

    def start_scan(
        self,
        project_id: int,
        limit: int | None = None,
        only_unscanned: bool = False,
        checkpoint_path: str | None = None,
        conf_thres: float = 0.25,
    ) -> dict[str, Any]:
        with self._jobs_lock:
            existing = self._jobs.get(project_id)
            if existing and existing.get("status") == "running":
                return dict(existing)

        all_samples = self.sample_repo.get_all_samples(limit=100_000, project_id=project_id)
        if not all_samples:
            raise ValueError("No samples found in this project.")

        ckpt_name = Path(checkpoint_path).name if checkpoint_path else "pilot_mhp_v2.pt"
        if only_unscanned:
            already = self.fw_repo.get_scanned_filenames(project_id, ckpt_name)
            candidates = [s for s in all_samples if s.filename not in already]
        else:
            candidates = all_samples

        if limit is not None and limit > 0:
            candidates = candidates[:limit]

        cancel_ev = threading.Event()
        job_state: dict[str, Any] = {
            "status": "running",
            "project_id": project_id,
            "processed": 0,
            "total": len(candidates),
            "fps": 0.0,
            "model_tag": ckpt_name,
            "error": None,
            "started_at": time.time(),
        }
        with self._jobs_lock:
            self._cancel_events[project_id] = cancel_ev
            self._jobs[project_id] = job_state

        worker = threading.Thread(
            target=self._run_scan_loop,
            args=(project_id, candidates, checkpoint_path, conf_thres, cancel_ev),
            daemon=True,
        )
        worker.start()
        return dict(job_state)

    def _resolve_batch_items(self, batch: list[Any]) -> list[dict[str, Any]]:
        items: list[dict[str, Any]] = []
        for s in batch:
            resolved = self.storage.resolve_file_path(s.filename, s.image_path)
            if resolved is None:
                continue
            entry: dict[str, Any] = {
                "filename": s.filename,
                "command": int(s.label_data.command),
            }
            if isinstance(resolved, Path):
                entry["image_path"] = str(resolved)
            else:
                entry["image_b64"] = base64.b64encode(resolved).decode("ascii")
            items.append(entry)
        return items

    def _run_scan_loop(
        self,
        project_id: int,
        candidates: list[Any],
        checkpoint_path: str | None,
        conf_thres: float,
        cancel_ev: threading.Event,
    ) -> None:
        t_start = time.perf_counter()
        batch_size = 16
        prev_clip: str | None = None
        prev_wps: list[dict[str, Any]] | None = None
        processed = 0

        try:
            for i in range(0, len(candidates), batch_size):
                if cancel_ev.is_set():
                    with self._jobs_lock:
                        self._jobs[project_id]["status"] = "cancelled"
                    return

                chunk = candidates[i : i + batch_size]
                sample_map = {s.filename: s for s in chunk}
                items = self._resolve_batch_items(chunk)
                if not items:
                    processed += len(chunk)
                    continue

                preds, model_tag = self.assist.run_audit_batch(
                    items, checkpoint_path=checkpoint_path, conf_thres=conf_thres
                )
                db_rows: list[dict[str, Any]] = []
                for pred in preds:
                    if not pred.get("ok"):
                        continue
                    fname = pred["filename"]
                    sample = sample_map.get(fname)
                    if sample is None:
                        continue

                    pred_boxes = pred.get("bboxes") or []
                    pred_wps = pred.get("waypoints") or []
                    clip = _clip_prefix(fname)
                    jitter: float | None = None
                    if prev_clip == clip and prev_wps and pred_wps:
                        jitter = compute_trajectory_ade(prev_wps, pred_wps)
                    prev_clip = clip
                    prev_wps = pred_wps if pred_wps else None

                    err_score, err_meta, err_flags = compute_label_error_score(
                        sample.label_data.to_dict(),
                        pred_boxes,
                        pred_wps,
                        is_labeled=sample.is_labeled,
                    )
                    unc_score, unc_flags = compute_uncertainty_score(
                        mhp_entropy=pred.get("mhp_entropy"),
                        mode_spread=pred.get("mode_spread"),
                        laplace_std=pred.get("laplace_std"),
                        det_confs=pred.get("det_confs"),
                        temporal_jitter=jitter,
                    )
                    pri_score = round(max(err_score, unc_score), 4)
                    emb_b64 = pred.get("embedding_b64")
                    emb_bytes = base64.b64decode(emb_b64) if emb_b64 else None

                    compact_wps = [
                        {"x": round(float(w["x"]), 3), "y": round(float(w["y"]), 3)}
                        for w in (pred_wps[:: max(1, len(pred_wps) // 9)] if pred_wps else [])
                    ]
                    compact_boxes = [
                        {
                            "cx": round(float(b["cx"]), 3),
                            "cy": round(float(b["cy"]), 3),
                            "w": round(float(b["w"]), 3),
                            "h": round(float(b["h"]), 3),
                            "category": int(b.get("category", 0)),
                        }
                        for b in pred_boxes[:8]
                    ]
                    summary = {
                        **err_meta,
                        "mhp_entropy": pred.get("mhp_entropy"),
                        "mode_spread": pred.get("mode_spread"),
                        "laplace_std": pred.get("laplace_std"),
                        "temporal_jitter": round(jitter, 5) if jitter is not None else None,
                        "det_count": len(pred_boxes),
                        "pred_waypoints": compact_wps,
                        "pred_bboxes": compact_boxes,
                    }
                    db_rows.append(
                        {
                            "image_name": fname,
                            "project_id": project_id,
                            "model_tag": model_tag,
                            "error_score": err_score,
                            "uncertainty_score": unc_score,
                            "priority_score": pri_score,
                            "error_flags": json.dumps((err_flags + unc_flags)[:6]),
                            "pred_summary": json.dumps(summary),
                            "embedding": emb_bytes,
                        }
                    )

                self.fw_repo.upsert_scan_batch(db_rows)
                processed += len(chunk)
                elapsed = max(time.perf_counter() - t_start, 1e-3)
                with self._jobs_lock:
                    self._jobs[project_id]["processed"] = processed
                    self._jobs[project_id]["fps"] = round(processed / elapsed, 1)
                    self._jobs[project_id]["model_tag"] = model_tag

            with self._jobs_lock:
                self._jobs[project_id]["status"] = "completed"
                self._jobs[project_id]["processed"] = len(candidates)
        except Exception as exc:
            with self._jobs_lock:
                self._jobs[project_id]["status"] = "error"
                self._jobs[project_id]["error"] = str(exc)

    def find_similar(
        self,
        project_id: int,
        filename: str,
        top_k: int = 24,
        include_unlabeled: bool = True,
        checkpoint_path: str | None = None,
    ) -> dict[str, Any]:
        """Technique #5: Fast 256-D cosine similarity failure-slice mining."""
        query_emb = self.fw_repo.get_embedding(filename)
        if query_emb is None:
            sample = self.sample_repo.get_sample(filename)
            if sample is None:
                raise FileNotFoundError(f"Sample not found: {filename}")
            items = self._resolve_batch_items([sample])
            if not items:
                raise FileNotFoundError(f"Image not found for sample: {filename}")
            preds, model_tag = self.assist.run_audit_batch(items, checkpoint_path=checkpoint_path)
            if not preds or not preds[0].get("embedding_b64"):
                raise RuntimeError("Unable to extract visual embedding for query frame.")
            query_emb = base64.b64decode(preds[0]["embedding_b64"])
            self.fw_repo.upsert_scan_batch(
                [
                    {
                        "image_name": filename,
                        "project_id": project_id,
                        "model_tag": model_tag,
                        "error_score": 0.0,
                        "uncertainty_score": 0.0,
                        "priority_score": 0.0,
                        "error_flags": "[]",
                        "pred_summary": "{}",
                        "embedding": query_emb,
                    }
                ]
            )

        candidates = self.fw_repo.get_project_embeddings(
            project_id, include_unlabeled=include_unlabeled
        )
        ranked = cosine_top_k(query_emb, candidates, top_k=top_k, exclude_filename=filename)
        results: list[dict[str, Any]] = []
        for fn, sim in ranked:
            meta = self.fw_repo.get_sample_meta(fn) or {}
            sample = self.sample_repo.get_sample(fn)
            results.append(
                {
                    "filename": fn,
                    "similarity": sim,
                    "is_labeled": bool(sample.is_labeled) if sample else False,
                    "data": sample.label_data.to_json_str() if sample else None,
                    "error_score": meta.get("error_score", 0.0),
                    "uncertainty_score": meta.get("uncertainty_score", 0.0),
                    "is_dagger": meta.get("is_dagger", False),
                    "is_gold_val": meta.get("is_gold_val", False),
                    "error_flags": meta.get("error_flags", []),
                }
            )
        seed_sample = self.sample_repo.get_sample(filename)
        seed_meta = self.fw_repo.get_sample_meta(filename) or {}
        return {
            "seed_filename": filename,
            "seed": {
                "filename": filename,
                "similarity": 1.0,
                "is_labeled": bool(seed_sample.is_labeled) if seed_sample else False,
                "data": seed_sample.label_data.to_json_str() if seed_sample else None,
                "error_score": seed_meta.get("error_score", 0.0),
                "uncertainty_score": seed_meta.get("uncertainty_score", 0.0),
                "is_dagger": seed_meta.get("is_dagger", False),
                "is_gold_val": seed_meta.get("is_gold_val", False),
                "error_flags": seed_meta.get("error_flags", []),
            },
            "total_indexed": len(candidates),
            "matches": results,
        }

    def run_pseudo_label(
        self,
        project_id: int,
        max_frames: int = 200,
        min_det_conf: float = 0.78,
        max_uncertainty: float = 0.38,
        checkpoint_path: str | None = None,
    ) -> dict[str, Any]:
        """Technique #6: Teacher-Student batch pseudo-labeling on high-confidence unlabeled frames."""
        unlabeled = self.sample_repo.get_all_samples(
            limit=max_frames, is_labeled=False, project_id=project_id
        )
        if not unlabeled:
            return {"status": "success", "scanned": 0, "accepted": 0, "skipped": 0}

        accepted = 0
        skipped = 0
        batch_size = 16
        for i in range(0, len(unlabeled), batch_size):
            chunk = unlabeled[i : i + batch_size]
            sample_map = {s.filename: s for s in chunk}
            items = self._resolve_batch_items(chunk)
            if not items:
                skipped += len(chunk)
                continue
            preds, model_tag = self.assist.run_audit_batch(
                items, checkpoint_path=checkpoint_path, conf_thres=min_det_conf
            )
            fw_rows: list[dict[str, Any]] = []
            for pred in preds:
                if not pred.get("ok"):
                    skipped += 1
                    continue
                fname = pred["filename"]
                sample = sample_map.get(fname)
                if sample is None:
                    continue
                boxes = pred.get("bboxes") or []
                wps = pred.get("waypoints") or []
                unc_score, unc_flags = compute_uncertainty_score(
                    mhp_entropy=pred.get("mhp_entropy"),
                    mode_spread=pred.get("mode_spread"),
                    laplace_std=pred.get("laplace_std"),
                    det_confs=pred.get("det_confs"),
                )
                emb_b64 = pred.get("embedding_b64")
                emb_bytes = base64.b64decode(emb_b64) if emb_b64 else None
                fw_rows.append(
                    {
                        "image_name": fname,
                        "project_id": project_id,
                        "model_tag": model_tag,
                        "error_score": 0.0,
                        "uncertainty_score": unc_score,
                        "priority_score": unc_score,
                        "error_flags": json.dumps(unc_flags[:4]),
                        "pred_summary": json.dumps({"det_count": len(boxes)}),
                        "embedding": emb_bytes,
                    }
                )
                if unc_score <= max_uncertainty and (boxes or len(wps) >= 2):
                    ctrls = fit_bspline_handles(wps, num_handles=4) if len(wps) >= 2 else []
                    new_label = LabelData(
                        command=sample.label_data.command,
                        bboxes=boxes,
                        waypoints=wps,
                        control_points=ctrls,
                        scene_attributes=sample.label_data.scene_attributes,
                    )
                    sample.update_label(new_label)
                    self.sample_repo.save_label(sample)
                    self.fw_repo.update_sample_flags(
                        fname, project_id, is_pseudo=True, sample_weight=0.65
                    )
                    accepted += 1
                else:
                    skipped += 1
            self.fw_repo.upsert_scan_batch(fw_rows)

        return {
            "status": "success",
            "scanned": len(unlabeled),
            "accepted": accepted,
            "skipped": skipped,
        }

    def freeze_gold_val(
        self, project_id: int, count: int = 300, replace: bool = False
    ) -> dict[str, Any]:
        """Freeze a clean, stratified Gold Validation set locked out of training splits."""
        labeled = self.sample_repo.get_all_samples(
            limit=100_000, is_labeled=True, project_id=project_id
        )
        if not labeled:
            raise ValueError("No labeled samples available to freeze as Gold Validation.")

        meta_map = self.fw_repo.get_export_metadata_map(project_id)
        eligible = [
            s
            for s in labeled
            if not meta_map.get(s.filename, {}).get("is_pseudo", False)
            and not meta_map.get(s.filename, {}).get("is_dagger", False)
        ]
        if not eligible:
            eligible = labeled

        # Stratify by behavioral command while preferring lower suspected error scores
        buckets: dict[int, list[Any]] = {}
        for s in eligible:
            buckets.setdefault(int(s.label_data.command), []).append(s)
        rng = random.Random(42)
        for items in buckets.values():
            rng.shuffle(items)
            items.sort(key=lambda s: meta_map.get(s.filename, {}).get("error_score", 0.0))

        target = min(max(1, count), len(eligible))
        chosen: list[str] = []
        keys = sorted(buckets.keys())
        idx = 0
        while len(chosen) < target and any(buckets.values()):
            k = keys[idx % len(keys)]
            if buckets[k]:
                chosen.append(buckets[k].pop(0).filename)
            idx += 1

        locked = self.fw_repo.set_gold_val_batch(project_id, chosen, replace=replace)
        return {"status": "success", "locked_count": locked, "replace": replace}

    def record_correction(
        self, filename: str, ai_draft: dict[str, Any], saved_label: dict[str, Any]
    ) -> dict[str, Any]:
        """Technique #3: Track human correction effort on AI Assist drafts & boost sample weight."""
        sample = self.sample_repo.get_sample(filename)
        if sample is None:
            raise FileNotFoundError(f"Sample not found: {filename}")
        delta, weight = compute_correction_delta(ai_draft, saved_label)
        existing = self.fw_repo.get_sample_meta(filename)
        if existing and existing.get("is_dagger"):
            weight = max(weight, 2.5)
        return self.fw_repo.update_sample_flags(
            filename,
            sample.project_id,
            is_pseudo=False,
            correction_delta=delta,
            sample_weight=weight,
        )

    def bulk_tag_dagger(
        self, project_id: int, filenames: list[str], is_dagger: bool = True, weight: float = 2.5
    ) -> dict[str, Any]:
        """Technique #4: Mark frames or a mined failure slice as DAgger recovery examples."""
        updated = 0
        for fn in filenames:
            self.fw_repo.update_sample_flags(
                fn,
                project_id,
                is_dagger=is_dagger,
                sample_weight=weight if is_dagger else 1.0,
            )
            updated += 1
        return {"status": "success", "updated": updated, "is_dagger": is_dagger}
