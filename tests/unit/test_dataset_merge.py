"""Unit tests for DatasetMergeService: (image, command) dedup, class remap, zebra filter, 33-pt B-Spline."""

from __future__ import annotations

import json
import sqlite3
import zipfile
from pathlib import Path

import cv2
import numpy as np

from app.core.storage.storage_provider import StorageProvider
from app.repositories.project_repository import ProjectRepository
from app.repositories.sample_repository import SampleRepository
from app.services.dataset_merge import DatasetMergeService, is_zebra_crosswalk_box


class _MemoryStorage(StorageProvider):
    def __init__(self) -> None:
        self.blobs: dict[str, bytes] = {}

    def save_file(self, content: bytes, filename: str) -> str:
        self.blobs[filename] = content
        return f"minio://test-bucket/{filename}"

    def get_file_url(self, filename: str) -> str:
        return f"http://local/{filename}"

    def file_exists(self, filename: str) -> bool:
        return filename in self.blobs

    def get_object(self, filename: str) -> bytes | None:
        return self.blobs.get(filename)


def _encode_jpg(img: np.ndarray, quality: int = 95) -> bytes:
    ok, buf = cv2.imencode(".jpg", img, [int(cv2.IMWRITE_JPEG_QUALITY), quality])
    assert ok
    return buf.tobytes()


def _make_road_img(seed: int, size: tuple[int, int] = (320, 180), zebra: bool = False) -> np.ndarray:
    rng = np.random.default_rng(seed)
    w, h = size
    img = np.full((h, w, 3), 110, dtype=np.uint8)
    img += rng.integers(-6, 7, size=img.shape, dtype=np.int16).astype(np.uint8)
    if zebra:
        # Paint 8 crisp white zebra stripes across y in [100..135], x in [40..280]
        for k in range(8):
            x0 = 40 + k * 30
            img[100:135, x0 : x0 + 15] = 235
    else:
        # Paint single continuous solid white stop-line across y in [108..120], x in [40..280]
        img[108:120, 40:280] = 235
    return img


def _make_wp_line(reversed_dir: bool = False) -> str:
    pts = [(0.50 + 0.01 * i, 0.90 - 0.04 * i) for i in range(10)]
    if reversed_dir:
        pts.reverse()
    flat = " ".join(f"{x:.6f} {y:.6f}" for x, y in pts)
    return f"98 0.500000 0.500000 0.100000 0.100000 {flat}"


def _write_yolo_zip(path: Path, class_names: list[str], entries: list[tuple[str, bytes, str]]) -> None:
    with zipfile.ZipFile(path, "w") as zf:
        zf.writestr("data.yaml", "names:\n" + "".join(f"- {c}\n" for c in class_names))
        for stem, jpg, txt in entries:
            zf.writestr(f"train/images/{stem}.jpg", jpg)
            zf.writestr(f"train/labels/{stem}.txt", txt)


def test_zebra_crosswalk_detector_separates_solid_stopline_from_zebra():
    solid_img = _make_road_img(1, zebra=False)
    zebra_img = _make_road_img(2, zebra=True)
    # Box covers x in [40..280] (cx=0.5, w=0.75), y in [105..125] (cy=0.64, h=0.11)
    assert is_zebra_crosswalk_box(solid_img, 0.5, 0.64, 0.75, 0.11) is False
    assert is_zebra_crosswalk_box(zebra_img, 0.5, 0.64, 0.75, 0.11) is True


def test_merge_deduplicates_same_image_same_cmd_but_keeps_different_cmd(tmp_path: Path):
    db = str(tmp_path / "merge.db")
    proj_repo = ProjectRepository(db)
    proj_repo._init_db()
    sample_repo = SampleRepository(db)
    sample_repo._init_db()
    storage = _MemoryStorage()

    classes = ["Stop", "Pedestrian", "Car", "Crosswalk", "Stop-Line"]
    with sqlite3.connect(db) as conn:
        conn.execute(
            "INSERT INTO projects (id, name, classes) VALUES (2, 'fg', ?)",
            (json.dumps(classes),),
        )
        conn.commit()

    img_a = _encode_jpg(_make_road_img(10, zebra=False))
    img_b_solid = _encode_jpg(_make_road_img(20, zebra=False))
    img_c_zebra = _encode_jpg(_make_road_img(30, zebra=True))

    # Seed DB with 2 INTERNAL exact duplicates of (img_a, cmd=0)
    uri_a1 = storage.save_file(img_a, "existing_a1.jpg")
    uri_a2 = storage.save_file(img_a, "existing_a2.jpg")
    pts_10 = [{"x": 0.5, "y": 0.9 - 0.04 * i} for i in range(10)]
    with sqlite3.connect(db) as conn:
        for fname, uri, boxes in [
            ("existing_a1.jpg", uri_a1, [{"category": 0, "cx": 0.2, "cy": 0.3, "w": 0.1, "h": 0.1}]),
            ("existing_a2.jpg", uri_a2, []),
        ]:
            conn.execute(
                "INSERT INTO samples (image_name, image_path, project_id, data, is_labeled) VALUES (?, ?, 2, ?, 1)",
                (fname, uri, json.dumps({"command": 0, "bboxes": boxes, "waypoints": pts_10})),
            )
        conn.commit()

    # Zip 1 (reordered class names + lowercase Stop-line + zebra filter ON):
    # - img_a with cmd=0 (duplicate of existing_a1 -> MUST drop!)
    # - img_a with cmd=1 (SAME image, DIFFERENT command -> MUST KEEP!)
    # - img_b_solid with solid Stop-Line + reversed waypoints -> MUST KEEP Stop-Line & flip near->far!
    # - img_c_zebra with zebra Stop-Line + Crosswalk sign -> MUST drop zebra Stop-Line, KEEP Crosswalk sign!
    reordered = ["Stop-line", "Crosswalk", "Stop", "Pedestrian", "Car"]
    zip1 = tmp_path / "v1.zip"
    _write_yolo_zip(
        zip1,
        reordered,
        [
            ("a_dup", img_a, f"99 0\n2 0.2 0.3 0.1 0.1\n{_make_wp_line()}"),
            ("a_left", img_a, f"99 1\n2 0.2 0.3 0.1 0.1\n{_make_wp_line()}"),
            ("b_solid", img_b_solid, f"99 2\n0 0.5 0.64 0.75 0.11\n{_make_wp_line(reversed_dir=True)}"),
            (
                "c_zebra",
                img_c_zebra,
                f"99 3\n1 0.8 0.3 0.08 0.1\n0 0.5 0.64 0.75 0.11\n{_make_wp_line()}",
            ),
        ],
    )

    svc = DatasetMergeService(sample_repo, proj_repo, storage)
    report = svc.merge_zips_into_project(project_id=2, zip_specs=[(zip1, True)], num_waypoints=33)

    assert report["internal_db_duplicates_deleted"] == 1
    assert report["final_unique_samples"] == 4  # (a,0), (a,1), (b,2), (c,3)
    assert report["unique_images"] == 3
    assert report["multi_command_images"] == 1  # img_a appears with cmd=0 and cmd=1
    assert report["zebra_stopline_boxes_dropped"] == 1
    assert report["reversed_trajectories_fixed"] == 1

    samples = sample_repo.get_all_samples(limit=50, project_id=2)
    assert len(samples) == 4
    by_cmd = {s.label_data.command: s for s in samples}
    assert set(by_cmd.keys()) == {0, 1, 2, 3}

    # img_a (cmd=0 and cmd=1) must share the SAME MinIO URI (zero duplicated image blobs!)
    assert by_cmd[0].image_path == by_cmd[1].image_path
    assert by_cmd[0].filename == "existing_a1.jpg"  # Kept the richer existing sample!

    # Every trajectory has 33 waypoints, 4-6 C2 handles, and runs near-to-far (y[0] > y[-1])
    for s in samples:
        assert len(s.label_data.waypoints) == 33
        assert 4 <= len(s.label_data.control_points) <= 6
        assert s.label_data.waypoints[0].y > s.label_data.waypoints[-1].y

    # img_b_solid kept its remapped Stop-Line (index 4 in target classes)
    assert [b.category for b in by_cmd[2].label_data.bboxes] == [4]
    # img_c_zebra dropped zebra Stop-Line (4) and kept remapped Crosswalk sign (index 3 in target classes)
    assert [b.category for b in by_cmd[3].label_data.bboxes] == [3]
