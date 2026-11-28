import tempfile
import uuid
import zipfile
from pathlib import Path

import cv2
from fastapi import UploadFile

from app.core.config import Config
from app.core.storage.storage_provider import StorageProvider
from app.domain.models.label import CameraCalibration, LabelData, SceneAttributes
from app.domain.models.sample import Sample
from app.repositories.project_repository import ProjectRepository
from app.repositories.sample_repository import SampleRepository
from app.services.hindsight_odometry import (
    CAMERA_PRESETS,
    estimate_vo_poses_from_frames,
    extract_hindsight_plan_3d,
    parse_telemetry_log,
    project_plan_3d_to_image,
    reconstruct_poses_from_telemetry,
)


class UploadService:
    def __init__(self, sample_repo: SampleRepository, project_repo: ProjectRepository, storage: StorageProvider):
        self.sample_repo = sample_repo
        self.project_repo = project_repo
        self.storage = storage

        Config.UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

    async def upload_images(self, files: list[UploadFile], project_id: int) -> dict:
        uploaded = []

        for file in files:
            content = await file.read()
            ext = Path(file.filename).suffix.lower()

            if ext not in [".jpg", ".jpeg", ".png", ".bmp"]:
                continue

            unique_name = f"{uuid.uuid4().hex[:8]}_{file.filename}"
            storage_uri = self.storage.save_file(content, unique_name)

            sample = Sample(filename=unique_name, image_path=storage_uri, project_id=project_id)
            self.sample_repo.add_sample(sample)

            uploaded.append(unique_name)

        return {"status": "success", "uploaded_count": len(uploaded), "filenames": uploaded}

    async def upload_video(self, file: UploadFile, project_id: int, sample_rate: int = 5) -> dict:
        content = await file.read()

        with tempfile.NamedTemporaryFile(suffix=Path(file.filename).suffix, delete=False) as tmp:
            tmp.write(content)
            tmp_path = tmp.name

        try:
            cap = cv2.VideoCapture(tmp_path)
            fps = cap.get(cv2.CAP_PROP_FPS)
            total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))

            frame_interval = max(1, int(fps / sample_rate))

            extracted = []
            frame_idx = 0

            while True:
                ret, frame = cap.read()
                if not ret:
                    break

                if frame_idx % frame_interval == 0:
                    video_base = Path(file.filename).stem
                    frame_name = f"{video_base}_frame_{frame_idx:06d}.jpg"
                    unique_name = f"{uuid.uuid4().hex[:8]}_{frame_name}"

                    _, buffer = cv2.imencode(".jpg", frame)
                    frame_bytes = buffer.tobytes()

                    storage_uri = self.storage.save_file(frame_bytes, unique_name)

                    sample = Sample(filename=unique_name, image_path=storage_uri, project_id=project_id)
                    self.sample_repo.add_sample(sample)

                    extracted.append(unique_name)

                frame_idx += 1

            cap.release()

            return {
                "status": "success",
                "total_frames": total_frames,
                "extracted_count": len(extracted),
                "filenames": extracted,
                "sample_rate": sample_rate,
            }

        finally:
            Path(tmp_path).unlink(missing_ok=True)

    async def upload_folder_zip(self, file: UploadFile, project_id: int) -> dict:
        content = await file.read()
        uploaded = []

        with tempfile.TemporaryDirectory() as tmp_dir:
            tmp_zip = Path(tmp_dir) / "upload.zip"
            tmp_zip.write_bytes(content)

            with zipfile.ZipFile(tmp_zip, "r") as zip_ref:
                zip_ref.extractall(tmp_dir)

            for img_path in Path(tmp_dir).rglob("*"):
                if img_path.is_file() and img_path.suffix.lower() in [".jpg", ".jpeg", ".png", ".bmp"]:
                    unique_name = f"{uuid.uuid4().hex[:8]}_{img_path.name}"
                    img_content = img_path.read_bytes()
                    storage_uri = self.storage.save_file(img_content, unique_name)

                    sample = Sample(filename=unique_name, image_path=storage_uri, project_id=project_id)
                    self.sample_repo.add_sample(sample)

                    uploaded.append(unique_name)

        return {"status": "success", "uploaded_count": len(uploaded), "filenames": uploaded}

    async def upload_export_zip(self, file: UploadFile, project_id: int) -> dict:
        from app.utils.yolo_utils import parse_yolo_label

        content = await file.read()
        imported = []
        image_extensions = {".jpg", ".jpeg", ".png", ".bmp"}

        with tempfile.TemporaryDirectory() as tmp_dir:
            tmp_zip = Path(tmp_dir) / "export.zip"
            tmp_zip.write_bytes(content)

            with zipfile.ZipFile(tmp_zip, "r") as zip_ref:
                zip_ref.extractall(tmp_dir)

            # Search for data.yaml anywhere
            yaml_files = list(Path(tmp_dir).rglob("data.yaml"))
            if yaml_files:
                import yaml
                try:
                    with open(yaml_files[0]) as f:
                        yaml_data = yaml.safe_load(f)
                        if yaml_data and "names" in yaml_data:
                            raw_names = yaml_data["names"]
                            if isinstance(raw_names, dict):
                                class_names = [
                                    str(v)
                                    for _, v in sorted(
                                        raw_names.items(), key=lambda kv: int(kv[0])
                                    )
                                ]
                            elif isinstance(raw_names, list):
                                class_names = [str(v) for v in raw_names]
                            else:
                                class_names = []
                            if class_names:
                                self.project_repo.update_classes(project_id, class_names)
                except Exception as e:
                    print(f"Error parsing yaml: {e}")

            # Find all image files and their potential labels
            for img_path in Path(tmp_dir).rglob("*"):
                if img_path.is_file() and img_path.suffix.lower() in image_extensions:
                    # Try to find corresponding label
                    # Option 1: Conventional YOLO structure (images/ -> labels/)
                    label_path = None
                    img_path_str = str(img_path)
                    if "/images/" in img_path_str:
                        label_path_str = img_path_str.replace("/images/", "/labels/").rsplit(".", 1)[0] + ".txt"
                        label_path = Path(label_path_str)

                    # Option 2: Same directory
                    if label_path is None or not label_path.exists():
                        label_path = img_path.with_suffix(".txt")

                    unique_name = f"{uuid.uuid4().hex[:8]}_{img_path.name}"
                    img_content = img_path.read_bytes()
                    storage_uri = self.storage.save_file(img_content, unique_name)

                    bboxes = []
                    waypoints = []
                    command = 0

                    if label_path.exists():
                        cls_ids, bbox_list, kpts, cmd = parse_yolo_label(label_path)

                        for cls_id, bbox in zip(cls_ids, bbox_list):
                            bboxes.append(
                                {
                                    "category": int(cls_id),
                                    "cx": float(bbox[0]),
                                    "cy": float(bbox[1]),
                                    "w": float(bbox[2]),
                                    "h": float(bbox[3]),
                                }
                            )

                        if kpts and len(kpts) > 0:
                            for i in range(0, len(kpts), 2):
                                if i + 1 < len(kpts):
                                    waypoints.append({"x": float(kpts[i]), "y": float(kpts[i + 1])})

                        command = cmd if cmd is not None else 0

                    sample = Sample(
                        filename=unique_name,
                        image_path=storage_uri,
                        project_id=project_id,
                        label_data=LabelData(bboxes=bboxes, waypoints=waypoints, command=command),
                        is_labeled=(len(bboxes) > 0 or len(waypoints) > 0),
                    )
                    self.sample_repo.add_sample(sample)
                    imported.append(unique_name)

        return {"status": "success", "imported_count": len(imported), "filenames": imported}

    async def upload_driving_log(
        self,
        video: UploadFile,
        project_id: int,
        telemetry: UploadFile | None = None,
        sample_rate: int = 5,
        camera_preset: str = "automotive_1x",
        cam_height_m: float | None = None,
        hfov_deg: float | None = None,
        pitch_deg: float | None = None,
        default_speed_mps: float = 5.0,
        min_horizon_s: float = 2.0,
    ) -> dict:
        """Ingest video + optional CAN/IMU/SLAM telemetry and auto-label 3D+2D hindsight plans."""
        preset_cfg = CAMERA_PRESETS.get(camera_preset, CAMERA_PRESETS["automotive_1x"])
        calib = CameraCalibration(
            cam_height_m=cam_height_m if cam_height_m is not None else preset_cfg["cam_height_m"],
            hfov_deg=hfov_deg if hfov_deg is not None else preset_cfg["hfov_deg"],
            pitch_deg=pitch_deg if pitch_deg is not None else preset_cfg["pitch_deg"],
            yaw_deg=preset_cfg["yaw_deg"],
            roll_deg=preset_cfg["roll_deg"],
        )

        video_bytes = await video.read()
        telemetry_bytes = await telemetry.read() if telemetry is not None else None

        with tempfile.NamedTemporaryFile(suffix=Path(video.filename or "drive.mp4").suffix, delete=False) as tmp:
            tmp.write(video_bytes)
            tmp_path = tmp.name

        try:
            cap = cv2.VideoCapture(tmp_path)
            fps = float(cap.get(cv2.CAP_PROP_FPS) or 20.0)
            if fps <= 0:
                fps = 20.0
            frame_interval = max(1, int(round(fps / max(1, sample_rate))))

            kept_frames: list[tuple[int, float, bytes, int, int]] = []
            vo_grays: list = []
            frame_idx = 0
            while True:
                ret, frame = cap.read()
                if not ret:
                    break
                if frame_idx % frame_interval == 0:
                    h, w = frame.shape[:2]
                    _, buf = cv2.imencode(".jpg", frame)
                    kept_frames.append((frame_idx, frame_idx / fps, buf.tobytes(), w, h))
                    if telemetry_bytes is None:
                        vo_grays.append(cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY))
                frame_idx += 1
            cap.release()

            if len(kept_frames) < 2:
                raise ValueError("Video must yield at least 2 sampled frames for hindsight labeling.")

            calib.width, calib.height = kept_frames[0][3], kept_frames[0][4]
            if telemetry_bytes is not None:
                records = parse_telemetry_log(telemetry_bytes, telemetry.filename or "telemetry.csv")
                track = reconstruct_poses_from_telemetry(records)
                source_mode = "telemetry"
            else:
                track = estimate_vo_poses_from_frames(
                    vo_grays,
                    [f[1] for f in kept_frames],
                    calib,
                    default_speed_mps=default_speed_mps,
                )
                source_mode = "visual_odometry"

            t_end = float(track["t"][-1])
            video_base = Path(video.filename or "drive").stem
            saved: list[str] = []
            skipped_tail = 0

            for f_idx, f_time, jpg_bytes, w, h in kept_frames:
                if (t_end - f_time) < min_horizon_s:
                    skipped_tail += 1
                    continue
                plan_3d, meta = extract_hindsight_plan_3d(track, f_time)
                wps_2d = project_plan_3d_to_image(plan_3d, calib, w, h, max_points=12)

                unique_name = f"{uuid.uuid4().hex[:8]}_{video_base}_f{f_idx:06d}.jpg"
                storage_uri = self.storage.save_file(jpg_bytes, unique_name)
                label_data = LabelData(
                    command=meta["command"],
                    waypoints=wps_2d,
                    trajectory_3d=plan_3d,
                    camera_calibration=calib,
                    scene_attributes=SceneAttributes(
                        ego_speed_kmh=meta["ego_speed_kmh"],
                        curvature=meta["curvature"],
                    ),
                )
                sample = Sample(
                    filename=unique_name,
                    image_path=storage_uri,
                    project_id=project_id,
                    label_data=label_data,
                    is_labeled=True,
                )
                self.sample_repo.add_sample(sample)
                saved.append(unique_name)

            return {
                "status": "success",
                "mode": source_mode,
                "labeled_count": len(saved),
                "skipped_tail_frames": skipped_tail,
                "sample_rate": sample_rate,
                "camera_calibration": calib.model_dump(),
                "filenames": saved,
            }
        finally:
            Path(tmp_path).unlink(missing_ok=True)
