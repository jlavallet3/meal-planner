from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_ROOT = Path(__file__).resolve().parent.parent
REPO_ROOT = BACKEND_ROOT.parent
DEFAULT_SQLITE_PATH = BACKEND_ROOT / "data" / "meal_planner.db"
DEFAULT_STATIC_DIR = REPO_ROOT / "frontend" / "dist"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = f"sqlite:///{DEFAULT_SQLITE_PATH}"
    default_household_slug: str = "demo"
    static_dir: str = str(DEFAULT_STATIC_DIR)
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

    def resolved_static_dir(self) -> Path | None:
        """Return the built frontend directory when it exists.

        Local Vite development does not need this path. Production images set
        STATIC_DIR to the copied frontend build.
        """
        raw = self.static_dir.strip()
        if not raw:
            return None
        path = Path(raw).expanduser()
        if not path.is_absolute():
            path = (BACKEND_ROOT / path).resolve()
        if path.is_dir() and (path / "index.html").is_file():
            return path
        return None


@lru_cache
def get_settings() -> Settings:
    return Settings()
