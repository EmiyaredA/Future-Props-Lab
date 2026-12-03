"""Immutable editor input history contract."""

from typing import Literal

from pydantic import BaseModel, Field, model_validator

from studio.apps.visual_workshop.schemas.input_references import VisualInputReferenceSnapshot


class VisualOutputInputRevision(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    kind: Literal["image", "video", "audio"]
    status: Literal["complete", "recovered", "partial"] = "complete"
    prompt_version_id: str | None = None
    prompt_version_name: str | None = None
    draft: dict = Field(default_factory=dict)
    references: VisualInputReferenceSnapshot
    submitted_prompt: str = ""
    resolved_inputs: list[dict] = Field(default_factory=list)

    @model_validator(mode="after")
    def valid_editor_draft(self):
        from studio.apps.visual_workshop.schemas.workshop import (
            VisualCanvasAudioGenerationDraft,
            VisualCanvasImageGenerationDraft,
            VisualCanvasVideoGenerationDraft,
        )

        model = {
            "image": VisualCanvasImageGenerationDraft,
            "video": VisualCanvasVideoGenerationDraft,
            "audio": VisualCanvasAudioGenerationDraft,
        }[self.kind]
        draft = {
            key: value
            for key, value in self.draft.items()
            if key not in {"prompt_versions", "active_prompt_version_id"}
        }
        # Providers use null for unspecified options. The editor uses concrete
        # defaults; leave the original request untouched and label recovered inputs.
        for key, field in model.model_fields.items():
            if (
                key in draft
                and draft[key] is None
                and not field.is_required()
                and field.default is not None
            ):
                draft.pop(key)
        self.draft = model.model_validate(draft).model_dump(
            mode="json", exclude={"prompt_versions", "active_prompt_version_id"}
        )
        return self
