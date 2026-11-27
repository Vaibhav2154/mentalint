import os
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

_PLACEHOLDER_API_KEYS: frozenset[str] = frozenset({"your-gemini-api-key-here"})


def _has_gcp_credentials() -> bool:
    """Return True if local or Cloud Run GCP credentials appear available without network calls."""
    for env_var in (
        "FIRESTORE_EMULATOR_HOST",
        "K_SERVICE",
        "GOOGLE_CLOUD_AGENT_ENGINE",
        "GCE_METADATA_HOST",
    ):
        if os.environ.get(env_var, "").strip():
            return True

    gac_path = os.environ.get("GOOGLE_APPLICATION_CREDENTIALS", "").strip()
    if gac_path and Path(gac_path).is_file():
        return True

    cloudsdk_dir = os.environ.get("CLOUDSDK_CONFIG", "").strip()
    adc_base = Path(cloudsdk_dir) if cloudsdk_dir else (Path.home() / ".config" / "gcloud")
    return (adc_base / "application_default_credentials.json").is_file()


class Settings(BaseSettings):
    """Application settings loaded from environment variables and `.env`."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    gemini_api_key: str = ""
    gemini_live_model: str = "gemini-3.8-live"
    gemini_synth_model: str = "gemini-4-hydrogen"
    telemetry_store_mode: Literal["auto", "memory", "firestore"] = "auto"
    google_cloud_project: str = ""
    cors_origins: str = "http://localhost:5173"

    @property
    def cors_origin_list(self) -> list[str]:
        """Return parsed non-empty CORS origins."""
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def normalized_gcp_project(self) -> str:
        """Return GCP project ID stripped of whitespace and any leading 'projects/' prefix."""
        raw = self.google_cloud_project.strip()
        if raw.startswith("projects/"):
            return raw[len("projects/") :].strip()
        return raw

    @property
    def resolved_telemetry_store(self) -> Literal["memory", "firestore"]:
        """Resolve active telemetry store backend based on mode, project, and credentials."""
        if self.telemetry_store_mode == "firestore":
            return "firestore"
        if (
            self.telemetry_store_mode == "auto"
            and bool(self.normalized_gcp_project)
            and _has_gcp_credentials()
        ):
            return "firestore"
        return "memory"

    @property
    def gemini_api_key_configured(self) -> bool:
        """Return True when a non-placeholder Gemini API key is configured."""
        cleaned = self.gemini_api_key.strip()
        return bool(cleaned) and cleaned.lower() not in _PLACEHOLDER_API_KEYS


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()
