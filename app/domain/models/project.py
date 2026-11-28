"""Project domain entity supporting configurable self-driving modes and schemas."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, Field

from .presets import (
    ALL_ANNOTATION_MODES,
    DEFAULT_LANE_TYPES,
    DEFAULT_POLYGON_CLASSES,
    LEGACY_DEFAULT_COMMANDS,
)


class Project(BaseModel):
    id: int | None = None
    name: str = Field(..., min_length=1)
    description: str | None = None
    preset: str = "full_autonomous"
    modes: list[str] = Field(default_factory=lambda: list(ALL_ANNOTATION_MODES))
    classes: list[str] = Field(default_factory=list)
    commands: list[str] = Field(default_factory=lambda: list(LEGACY_DEFAULT_COMMANDS))
    lane_types: list[str] = Field(default_factory=lambda: list(DEFAULT_LANE_TYPES))
    polygon_classes: list[str] = Field(default_factory=lambda: list(DEFAULT_POLYGON_CLASSES))
    created_at: datetime | None = None
    sample_count: int = 0
    labeled_count: int = 0

    def remove_class(self, class_index: int) -> bool:
        if 0 <= class_index < len(self.classes):
            del self.classes[class_index]
            return True
        return False
