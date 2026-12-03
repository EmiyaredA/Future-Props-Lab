"""Frozen request shapes used only to validate historical editing receipts."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, model_validator

from studio.contracts.motion_compositor.document import MotionComposition, MotionLayer


class MotionOperation(BaseModel):
    type: Literal[
        "addLayer",
        "updateLayer",
        "removeLayer",
        "reorderLayers",
        "updateSettings",
        "replaceDocument",
    ]
    layer: MotionLayer | None = None
    layer_id: str | None = Field(default=None, alias="layerId")
    patch: dict | None = None
    layer_ids: list[str] | None = Field(default=None, alias="layerIds")
    document: MotionComposition | None = None


class OperationBatchIn(BaseModel):
    expected_revision: int = Field(alias="expectedRevision", ge=0)
    request_id: str = Field(alias="requestId", min_length=8, max_length=64)
    operations: list[MotionOperation] = Field(min_length=1, max_length=100)


class ExportCreateIn(BaseModel):
    expected_revision: int = Field(alias="expectedRevision", ge=0)
    request_id: str = Field(alias="requestId", min_length=8, max_length=64)
    formats: list[Literal["mp4", "mov4444", "png-sequence"]] = Field(min_length=1, max_length=3)
    start_frame: int = Field(default=0, alias="startFrame", ge=0)
    end_frame: int | None = Field(default=None, alias="endFrame", gt=0)

    @model_validator(mode="after")
    def valid_range(self) -> ExportCreateIn:
        if len(set(self.formats)) != len(self.formats):
            raise ValueError("导出格式不能重复")
        if self.end_frame is not None and self.end_frame <= self.start_frame:
            raise ValueError("结束帧必须晚于开始帧")
        return self
