from contextlib import asynccontextmanager

from fastapi import FastAPI
from starlette.middleware.cors import CORSMiddleware

from app.api.router import api_router
from app.core.config import get_settings, parse_cors_origins
from app.db.session import dispose_engines


@asynccontextmanager
async def lifespan(_app: FastAPI):
    yield
    dispose_engines()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="RWA Platform",
        description=(
            "Multi-tenant operations, asset & reconciliation platform for "
            "residential societies (RWAs)."
        ),
        version="0.0.1",
        lifespan=lifespan,
        debug=settings.debug,
        openapi_tags=[
            {"name": "health", "description": "Liveness and readiness probes"},
            {"name": "auth", "description": "Authentication (platform admin; tenant tiers later)"},
            {"name": "admin", "description": "Platform admin console — tenant registration & listing"},
        ],
    )

    cors_origins = parse_cors_origins(settings.cors_allowed_origins)
    if cors_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=cors_origins,
            allow_credentials=True,
            allow_methods=["*"],
            allow_headers=["*"],
        )

    app.include_router(api_router, prefix="/api/v1")
    return app


app = create_app()
