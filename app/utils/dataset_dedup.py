"""Pure utilities for (image, command) deduplication, class remapping, and zebra Stop-Line detection."""

from __future__ import annotations

import hashlib
import io
import re
import zipfile
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import cv2
import numpy as np
import yaml

from .spline import resample_trajectory

IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}


@dataclass
class MergeCandidate:
    source: str
    filename: str
    command: int
    bboxes: list[dict[str, Any]]
    waypoints: list[dict[str, float]]
    control_points: list[dict[str, float]] = field(default_factory=list)
    raw_bytes: bytes | None = None
    existing_image_path: str | None = None
    is_existing: bool = False
    is_labeled: bool = False
    extra_label_data: dict[str, Any] = field(default_factory=dict)
    pixel_sha: str = ""
    vec32: np.ndarray | None = None
    width: int = 0
    height: int = 0


def compute_image_signature(raw_bytes: bytes) -> tuple[str, np.ndarray | None, int, int]:
    """Return (decoded_pixel_sha256, 32x32_gray_vec, width, height)."""
    arr = np.frombuffer(raw_bytes, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        return hashlib.sha256(raw_bytes).hexdigest(), None, 0, 0
    h, w = img.shape[:2]
    pix_sha = hashlib.sha256(img.tobytes()).hexdigest()
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    vec32 = cv2.resize(gray, (32, 32), interpolation=cv2.INTER_AREA).astype(np.float32).ravel()
    return pix_sha, vec32, w, h


def is_zebra_crosswalk_box(
    img_bgr: np.ndarray,
    cx: float,
    cy: float,
    bw: float,
    bh: float,
    inside_thresh: float = 0.92,
    below_thresh: float = 1.20,
) -> bool:
    """Detect whether a Stop-Line bbox sits on periodic zebra crosswalk stripes."""
    h_img, w_img = img_bgr.shape[:2]
    x1 = max(0, int((cx - bw / 2.0) * w_img))
    x2 = min(w_img, int((cx + bw / 2.0) * w_img))
    y1 = max(0, int((cy - bh / 2.0) * h_img))
    y2 = min(h_img, int((cy + bh / 2.0) * h_img))
    bh_px = max(6, y2 - y1)

    def _strip_periodicity(ya: int, yb: int) -> float:
        ya, yb = max(0, ya), min(h_img, yb)
        if yb - ya < 3 or x2 - x1 < 24:
            return 0.0
        gray = cv2.cvtColor(img_bgr[ya:yb, x1:x2], cv2.COLOR_BGR2GRAY).astype(np.float32)
        norm = cv2.resize(gray, (128, 16), interpolation=cv2.INTER_AREA)
        best = 0.0
        for r0, r1 in ((0, 8), (4, 12), (8, 16)):
            prof = norm[r0:r1, :].mean(axis=0)
            sig = prof - cv2.GaussianBlur(prof.reshape(1, -1), (31, 1), 0).ravel()
            std = float(np.std(sig))
            if std < 2.2:
                continue
            s = sig / std
            for period in range(10, 27):
                half = period // 2
                val = float(np.mean(s[:-period] * s[period:]) - np.mean(s[:-half] * s[half:]))
                if val > best:
                    best = val
        return best

    p_in = _strip_periodicity(y1, y2)
    p_below = _strip_periodicity(y2 - max(2, bh_px // 4), y2 + max(10, int(0.9 * bh_px)))
    return p_in >= inside_thresh or p_below >= below_thresh


def build_class_remap(source_names: list[str] | None, target_classes: list[str]) -> dict[int, int]:
    """Map source class indices to target class indices via case-insensitive name matching."""
    if not source_names:
        return {i: i for i in range(len(target_classes))}
    target_lookup = {name.strip().lower(): idx for idx, name in enumerate(target_classes)}
    return {
        src_idx: target_lookup[str(src_name).strip().lower()]
        for src_idx, src_name in enumerate(source_names)
        if str(src_name).strip().lower() in target_lookup
    }


def parse_yolo_text(
    text: str, class_remap: dict[int, int]
) -> tuple[int, list[dict[str, Any]], list[dict[str, float]]]:
    """Parse YOLO-E2E text into (command, remapped_bboxes, waypoints)."""
    command = 0
    bboxes: list[dict[str, Any]] = []
    waypoints: list[dict[str, float]] = []
    for line in text.splitlines():
        parts = line.strip().split()
        if len(parts) < 2:
            continue
        try:
            cid = int(parts[0])
        except ValueError:
            continue
        if cid == 99:
            command = int(parts[1])
            continue
        if len(parts) < 5:
            continue
        if cid == 98:
            waypoints = [
                {"x": float(parts[i]), "y": float(parts[i + 1])}
                for i in range(5, len(parts) - 1, 2)
            ]
        elif cid in class_remap:
            bboxes.append(
                {
                    "category": class_remap[cid],
                    "cx": float(parts[1]),
                    "cy": float(parts[2]),
                    "w": float(parts[3]),
                    "h": float(parts[4]),
                }
            )
    return command, bboxes, waypoints


def normalize_trajectory(
    waypoints: list[dict[str, float]],
    control_points: list[dict[str, float]],
    num_waypoints: int = 33,
) -> tuple[list[dict[str, float]], list[dict[str, float]], bool]:
    """Ensure near-to-far ordering and C2 Clamped Cubic B-Spline with `num_waypoints` points."""
    wps, cps, flipped = list(waypoints), list(control_points), False
    if len(wps) >= 2 and (wps[-1]["y"] - wps[0]["y"]) > 0.05:
        wps.reverse()
        cps.reverse()
        flipped = True
    elif len(wps) < 2 and len(cps) >= 2 and (cps[-1]["y"] - cps[0]["y"]) > 0.05:
        cps.reverse()
        flipped = True
    if len(wps) < 2 and len(cps) < 2:
        return wps, cps, flipped
    new_wps, new_cps, _ = resample_trajectory(
        wps, cps, num_waypoints=num_waypoints, fit_handles=True, num_handles=4, adaptive_tol=0.004
    )
    return new_wps, new_cps, flipped


def extract_zip_candidates(
    zip_source: Path | bytes,
    source_name: str,
    target_classes: list[str],
    filter_zebra_stopline_class: int | None = None,
) -> tuple[list[MergeCandidate], int]:
    """Read a zip (including nested zips) into MergeCandidate entries."""
    candidates: list[MergeCandidate] = []
    dropped_zebra = 0
    zf = (
        zipfile.ZipFile(zip_source, "r")
        if isinstance(zip_source, (Path, str))
        else zipfile.ZipFile(io.BytesIO(zip_source), "r")
    )
    with zf:
        names = [n for n in zf.namelist() if not n.endswith("/")]
        nested = [n for n in names if n.lower().endswith(".zip")]
        if nested:
            for nz in nested:
                sub_cands, sub_drop = extract_zip_candidates(
                    zf.read(nz), f"{source_name}::{nz}", target_classes, filter_zebra_stopline_class
                )
                candidates.extend(sub_cands)
                dropped_zebra += sub_drop
            return candidates, dropped_zebra

        yaml_names: list[str] | None = None
        yamls = [n for n in names if Path(n).name in ("data.yaml", "data.yml")]
        if yamls:
            yd = yaml.safe_load(zf.read(yamls[0]).decode("utf-8", errors="replace")) or {}
            raw_names = yd.get("names")
            if isinstance(raw_names, list):
                yaml_names = [str(x) for x in raw_names]
            elif isinstance(raw_names, dict):
                yaml_names = [str(raw_names[k]) for k in sorted(raw_names.keys(), key=int)]
        class_remap = build_class_remap(yaml_names, target_classes)

        name_set = set(names)
        for img_member in [n for n in names if Path(n).suffix.lower() in IMAGE_EXTENSIONS]:
            lbl_member = None
            if "/images/" in img_member:
                cand = img_member.replace("/images/", "/labels/").rsplit(".", 1)[0] + ".txt"
                if cand in name_set:
                    lbl_member = cand
            elif img_member.startswith("images/"):
                cand = "labels/" + img_member[len("images/") :].rsplit(".", 1)[0] + ".txt"
                if cand in name_set:
                    lbl_member = cand
            if lbl_member is None:
                cand = img_member.rsplit(".", 1)[0] + ".txt"
                if cand in name_set:
                    lbl_member = cand

            raw = zf.read(img_member)
            cmd, bboxes, wps = (0, [], [])
            if lbl_member is not None:
                cmd, bboxes, wps = parse_yolo_text(
                    zf.read(lbl_member).decode("utf-8", errors="replace"), class_remap
                )
            if filter_zebra_stopline_class is not None and any(
                b["category"] == filter_zebra_stopline_class for b in bboxes
            ):
                img_bgr = cv2.imdecode(np.frombuffer(raw, dtype=np.uint8), cv2.IMREAD_COLOR)
                if img_bgr is not None:
                    kept: list[dict[str, Any]] = []
                    for box in bboxes:
                        if box["category"] == filter_zebra_stopline_class and is_zebra_crosswalk_box(
                            img_bgr, box["cx"], box["cy"], box["w"], box["h"]
                        ):
                            dropped_zebra += 1
                            continue
                        kept.append(box)
                    bboxes = kept

            pix_sha, vec32, w, h = compute_image_signature(raw)
            candidates.append(
                MergeCandidate(
                    source=source_name,
                    filename=Path(img_member).name,
                    command=cmd,
                    bboxes=bboxes,
                    waypoints=wps,
                    raw_bytes=raw,
                    is_labeled=bool(bboxes or wps),
                    pixel_sha=pix_sha,
                    vec32=vec32,
                    width=w,
                    height=h,
                )
            )
    return candidates, dropped_zebra


def _winner_rank(c: MergeCandidate) -> tuple[int, int, int, int]:
    return (
        1 if len(c.waypoints) >= 2 or len(c.control_points) >= 2 else 0,
        c.width * c.height,
        len(c.bboxes),
        1 if c.is_existing else 0,
    )


def deduplicate_candidates(
    candidates: list[MergeCandidate], l1_threshold: float = 0.25
) -> tuple[list[MergeCandidate], list[MergeCandidate]]:
    """Deduplicate strictly by (image_identity, command); same image + different command is kept."""
    exact_groups: dict[tuple[str, int], list[MergeCandidate]] = defaultdict(list)
    for cand in candidates:
        exact_groups[(cand.pixel_sha, cand.command)].append(cand)

    stage1: list[MergeCandidate] = []
    dropped_existing: list[MergeCandidate] = []
    for grp in exact_groups.values():
        ordered = sorted(grp, key=_winner_rank, reverse=True)
        stage1.append(ordered[0])
        dropped_existing.extend(x for x in ordered[1:] if x.is_existing)

    if l1_threshold <= 0.0:
        return stage1, dropped_existing

    by_cmd: dict[int, list[int]] = defaultdict(list)
    for idx, c in enumerate(stage1):
        by_cmd[c.command].append(idx)

    parent = list(range(len(stage1)))

    def _find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for idxs in by_cmd.values():
        valid = [i for i in idxs if stage1[i].vec32 is not None]
        if len(valid) < 2:
            continue
        mat = np.stack([stage1[i].vec32 for i in valid], axis=0)  # type: ignore[arg-type]
        n2 = (mat**2).sum(axis=1)
        rms_bound = (l1_threshold * 3.0) ** 2
        for start in range(0, len(valid), 256):
            chunk = mat[start : start + 256]
            c2 = (chunk**2).sum(axis=1, keepdims=True)
            d2 = np.maximum(0.0, c2 + n2[None, :] - 2.0 * (chunk @ mat.T)) / 1024.0
            for ri, cj in zip(*np.where(d2 <= rms_bound)):
                ga = start + int(ri)
                if cj > ga and float(np.abs(mat[ga] - mat[cj]).mean()) <= l1_threshold:
                    ra, rb = _find(valid[ga]), _find(valid[cj])
                    if ra != rb:
                        parent[rb] = ra

    clusters: dict[int, list[MergeCandidate]] = defaultdict(list)
    for idx, c in enumerate(stage1):
        clusters[_find(idx)].append(c)

    winners: list[MergeCandidate] = []
    for grp in clusters.values():
        ordered = sorted(grp, key=_winner_rank, reverse=True)
        winners.append(ordered[0])
        dropped_existing.extend(x for x in ordered[1:] if x.is_existing)
    return winners, dropped_existing


def safe_sample_name(pixel_sha: str, command: int, original_name: str, used_names: set[str]) -> str:
    stem = re.sub(r"^(?:[0-9a-f]{8}_)+", "", Path(original_name).stem)
    stem = re.sub(r"[^A-Za-z0-9._-]+", "_", stem).strip("_")[:80] or "frame"
    ext = Path(original_name).suffix.lower()
    ext = ext if ext in IMAGE_EXTENSIONS else ".jpg"
    base = f"{pixel_sha[:8]}_c{command}_{stem}{ext}"
    if base not in used_names:
        return base
    i = 1
    while f"{pixel_sha[:8]}_c{command}_{stem}_{i}{ext}" in used_names:
        i += 1
    return f"{pixel_sha[:8]}_c{command}_{stem}_{i}{ext}"
