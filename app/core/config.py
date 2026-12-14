from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_env: str = "development"
    debug: bool = False
    log_level: str = "INFO"

    # The API connects as the non-superuser role and is therefore SUBJECT to RLS.
    database_url: str = "postgresql+psycopg://rwa_app:rwa_app@localhost:5432/rwa"
    # Migrations + platform-level provisioning connect as the owner/superuser (BYPASSES RLS).
    migration_database_url: str = "postgresql+psycopg://rwa:rwa@localhost:5432/rwa"

    db_pool_size: int = 5
    db_max_overflow: int = 10
    db_pool_pre_ping: bool = True

    # ── Auth / JWT ──
    jwt_secret: str = "dev-insecure-change-me-set-a-real-32B+-secret-in-prod"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 720

    # Comma-separated web origins allowed by CORS (the Expo web dev server, etc.).
    cors_allowed_origins: str = "http://localhost:8081,http://localhost:19006,http://localhost:3000"


def parse_cors_origins(value: str) -> list[str]:
    return [o.strip() for o in value.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
