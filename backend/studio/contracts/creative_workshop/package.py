"""Portable public releases; no website installation or private integration state."""

from typing import Literal

from pydantic import BaseModel, Field

from studio.contracts.creative_workshop.catalog import CreativeReleaseOut


class CreativePackagePart(BaseModel):
    release: CreativeReleaseOut
    archive_base64: str = Field(default="", max_length=28 * 1024 * 1024)
    archive_sha256: str = ""


class CreativePackage(BaseModel):
    schema_version: Literal[1] = 1
    release_id: str
    parts: list[CreativePackagePart] = Field(min_length=1, max_length=30)
