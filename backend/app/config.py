import os
import secrets
from pathlib import Path
from dotenv import load_dotenv

load_dotenv()


def build_database_url() -> str:
    explicit = os.getenv("DATABASE_URL", "").strip()
    if explicit:
        if explicit.startswith("postgresql://"):
            return explicit.replace("postgresql://", "postgresql+psycopg://", 1)
        return explicit

    host = os.getenv("SQL_HOST", "localhost").strip()
    port = os.getenv("SQL_PORT", "5432").strip()
    user = os.getenv("SQL_USER", "postgres").strip()
    password = os.getenv("SQL_PASSWORD", "").strip()
    db_name = os.getenv("SQL_DB_NAME", "studypilot").strip()
    return f"postgresql+psycopg://{user}:{password}@{host}:{port}/{db_name}"


class Settings:
    DATABASE_URL: str = build_database_url()
    SESSION_SECRET: str = (
        os.getenv("SESSION_SECRET", "").strip()
        if len(os.getenv("SESSION_SECRET", "").strip()) >= 16
        else secrets.token_hex(32)
    )
    GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "").strip()
    PRIMARY_AI_MODEL: str = os.getenv("PRIMARY_AI_MODEL", "gemini-4-hydrogen").strip()
    FALLBACK_AI_MODEL: str = os.getenv("FALLBACK_AI_MODEL", "gemini-3.1-flash-lite").strip()
    STRIPE_SECRET_KEY: str = os.getenv("STRIPE_SECRET_KEY", "").strip()
    UPLOAD_DIR: Path = Path(os.getenv("UPLOAD_DIR", "./data/uploads")).resolve()
    MAX_UPLOAD_BYTES: int = int(os.getenv("MAX_UPLOAD_MB", "15")) * 1024 * 1024
    ALLOWED_ORIGINS: list[str] = [
        o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",") if o.strip()
    ]


settings = Settings()
