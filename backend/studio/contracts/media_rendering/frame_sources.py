"""Canonical original-file identities shared by render and snapshot requests."""

import hashlib

from pydantic import BaseModel, ConfigDict, Field, model_validator

from studio.contracts.asset_library.descriptions import ID

DIGEST = r"[0-9a-f]{64}"
MAX_SCOPE_BYTES = 48 * 1024
MAX_SNAPSHOT_SCOPE_BYTES = 4 * 1024 * 1024


def sha256(body):
    return hashlib.sha256(body).hexdigest()


class FrameFile(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    id: str = Field(pattern="^" + ID + "$")
    revision: int = Field(ge=0, strict=True)


class FrameScope(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    files: tuple[FrameFile, ...] = Field(max_length=200)

    @model_validator(mode="after")
    def canonical_ids(self):
        ids = [file.id for file in self.files]
        if ids != sorted(set(ids)):
            raise ValueError("渲染文件必须按标识排序且不得重复")
        return self

    @property
    def digest(self):
        return sha256(self.model_dump_json().encode())


class SnapshotScope(FrameScope):
    files: tuple[FrameFile, ...] = Field(max_length=10000)
