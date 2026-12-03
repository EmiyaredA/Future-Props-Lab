"""Public Visual contracts from the independently deployed owner, without I/O."""

from fastapi import FastAPI

from studio.apps.visual_workshop.transport.card_management_http import router as cards
from studio.apps.visual_workshop.transport.creative_workflow_http import router as workflow
from studio.apps.visual_workshop.transport.outputs_http import router as outputs
from studio.apps.visual_workshop.transport.projects_http import router as projects
from studio.apps.visual_workshop.transport.snapshot_http import router as snapshots


def schema():
    app = FastAPI(title="FPL Visual", version="0.1.0")
    app.include_router(cards, prefix="/v1")
    app.include_router(workflow, prefix="/v1")
    app.include_router(projects)
    app.include_router(outputs)
    app.include_router(snapshots)
    return app.openapi()
