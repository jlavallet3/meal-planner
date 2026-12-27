from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SQLITE_PATH = BACKEND_ROOT / "data" / "meal_planner.db"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = f"sqlite:///{DEFAULT_SQLITE_PATH}"
    default_household_slug: str = "demo"
    foundry_enabled: str = ""
    foundry_endpoint: str = ""
    foundry_api_key: str = ""
    foundry_deployment: str = ""
    foundry_api_version: str = "2024-10-21"

    @property
    def ai_configured(self) -> bool:
        flag = self.foundry_enabled.strip().lower()
        if flag in {"0", "false", "no", "off"}:
            return False
        credentials_present = bool(
            self.foundry_endpoint.strip()
            and self.foundry_api_key.strip()
            and self.foundry_deployment.strip()
        )
        if flag in {"1", "true", "yes", "on"}:
            return credentials_present
        return credentials_present


@lru_cache
def get_settings() -> Settings:
    return Settings()
