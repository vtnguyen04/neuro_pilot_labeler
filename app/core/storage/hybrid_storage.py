"""Hybrid local/MinIO image resolver with atomic SSD cache for instant frame serving."""

from __future__ import annotations

import hashlib
import logging
import os
import re
from pathlib import Path

from ...domain.interfaces.storage import IStorageProvider
from ..config import Config
from .storage_provider import StorageProvider

logger = logging.getLogger("uvicorn")


class HybridImageProvider(IStorageProvider):
    def __init__(self, minio_provider: StorageProvider):
        self.minio = minio_provider

    def save_file(self, content: bytes, filename: str) -> str:
        return self.minio.save_file(content, filename)

    def get_object(self, object_name: str) -> bytes | None:
        return self.minio.get_object(object_name)

    @staticmethod
    def _cache_path_for(object_name: str) -> Path:
        cache_dir = Config.DATA_DIR / ".img_cache"
        digest = hashlib.blake2b(object_name.encode("utf-8"), digest_size=12).hexdigest()
        suffix = Path(object_name).suffix.lower()
        if suffix not in {".jpg", ".jpeg", ".png", ".webp", ".bmp"}:
            suffix = ".jpg"
        return cache_dir / f"{digest}{suffix}"

    def _get_minio_cached(self, object_name: str) -> Path | bytes | None:
        cached = self._cache_path_for(object_name)
        if cached.is_file():
            return cached
        try:
            content = self.get_object(object_name)
        except Exception:
            return None
        if not content:
            return None
        try:
            cached.parent.mkdir(parents=True, exist_ok=True)
            tmp = cached.with_name(f"{cached.name}.{os.getpid()}.tmp")
            tmp.write_bytes(content)
            os.replace(tmp, cached)
            return cached
        except OSError:
            return content

    def resolve_file_path(self, filename: str, sample_uri: str | None = None) -> bytes | Path | None:
        base_filename = re.sub(r"_dup\d+", "", filename)

        # 1. Resolve directly via sample_uri FIRST (avoids 2x wasted MinIO 404 probes!)
        if sample_uri:
            if sample_uri.startswith("minio://"):
                obj_name = sample_uri.split("/", 3)[-1]
                hit = self._get_minio_cached(obj_name)
                if hit is not None:
                    logger.debug("Serving %s from cached/MinIO object %s", filename, obj_name)
                    return hit
            else:
                local_p = Path(sample_uri)
                if local_p.is_file():
                    return local_p
                if base_filename != filename:
                    alt_local_p = Path(str(local_p).replace(filename, base_filename))
                    if alt_local_p.is_file():
                        return alt_local_p

        # 2. Fallback to MinIO by unique candidate names (deduplicated)
        candidates = list(dict.fromkeys([filename, base_filename]))
        for name in candidates:
            hit = self._get_minio_cached(name)
            if hit is not None:
                logger.debug("Serving %s from MinIO storage (%s)", filename, name)
                return hit

        # 3. Fallback to local directories
        search_dirs = [Config.RAW_DIR, Config.TRAIN_DIR, Config.VAL_DIR, Config.TEST_DIR]
        for d in search_dirs:
            for name in candidates:
                p = d / name
                if p.is_file():
                    return p

        for d in search_dirs:
            if d.exists():
                for name in candidates:
                    matches = list(d.glob(f"*_{name}"))
                    if matches:
                        return matches[0]

        if Config.LEGACY_IMAGES_DIR.exists():
            for name in candidates:
                matches = list(Config.LEGACY_IMAGES_DIR.rglob(name))
                if matches:
                    return matches[0]

        return None
