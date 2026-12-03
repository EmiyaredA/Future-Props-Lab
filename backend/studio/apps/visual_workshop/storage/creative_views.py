"""Owner-scoped card serialization shared by project definitions and card storage."""

from studio.apps.visual_workshop.schemas.creative_workflow import CardOut, current_card_data


def card_out(row):
    return CardOut(
        id=row.id,
        revision=row.revision,
        source_project_id=row.project_id,
        media_projects=row.media_projects,
        **current_card_data(row.data),
    )
