from functools import lru_cache
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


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
    def resolved_telemetry_store(self) -> Literal["memory", "firestore"]:
        """Resolve active telemetry store backend based on mode and GCP config."""
        if self.telemetry_store_mode == "firestore":
            return "firestore"
        if self.telemetry_store_mode == "auto" and bool(self.google_cloud_project.strip()):
            return "firestore"
        return "memory"

    @property
    def gemini_api_key_configured(self) -> bool:
        """Return True when a non-empty Gemini API key is configured."""
        return bool(self.gemini_api_key.strip())


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()
