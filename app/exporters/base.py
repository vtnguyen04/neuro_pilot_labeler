"""Plugin registry and abstract contract for dataset exporters."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from ..domain.models.project import Project
from ..domain.models.sample import Sample


@dataclass
class ExportContext:
    version_dir: Path
    project: Project
    classes: list[str]
    splits: dict[str, list[Sample]] = field(default_factory=dict)
    image_sizes: dict[str, tuple[int, int]] = field(default_factory=dict)


class DatasetExporter(ABC):
    """Base plugin contract for exporting a labeled dataset split."""

    format_id: str = ""
    display_name: str = ""
    description: str = ""

    def prepare_dirs(self, version_dir: Path) -> None:
        for split in ("train", "val", "test"):
            (version_dir / split / "images").mkdir(parents=True, exist_ok=True)
            (version_dir / split / "labels").mkdir(parents=True, exist_ok=True)

    @abstractmethod
    def write_sample_label(
        self, ctx: ExportContext, split: str, sample: Sample, img_size: tuple[int, int]
    ) -> None:
        """Write annotation artifact for one exported image sample."""

    @abstractmethod
    def finalize(self, ctx: ExportContext) -> dict[str, Any]:
        """Write dataset manifest / YAML / COCO JSON after all samples are exported."""


class ExporterRegistry:
    """Registry mapping format IDs to concrete DatasetExporter classes."""

    def __init__(self) -> None:
        self._items: dict[str, type[DatasetExporter]] = {}

    def register(self, format_id: str):
        def _wrap(cls: type[DatasetExporter]) -> type[DatasetExporter]:
            cls.format_id = format_id
            self._items[format_id] = cls
            return cls

        return _wrap

    def create(self, format_id: str) -> DatasetExporter:
        if format_id not in self._items:
            avail = ", ".join(sorted(self._items))
            raise ValueError(f"Unknown export format '{format_id}'. Available: [{avail}]")
        return self._items[format_id]()

    def describe_all(self) -> list[dict[str, str]]:
        return [
            {
                "id": fmt,
                "name": cls.display_name,
                "description": cls.description,
            }
            for fmt, cls in self._items.items()
        ]


EXPORTER_REGISTRY = ExporterRegistry()
