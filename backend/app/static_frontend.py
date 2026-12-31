"""Serve the built React app from the same origin as /api.

Local development keeps using the Vite dev server, so these routes stay
inactive until a frontend build exists. API routes always win over the SPA
fallback. Handlers resolve STATIC_DIR on each request so tests can point at
a temporary build without re-importing the app.
"""

from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse

from app.config import get_settings


def attach_frontend(app: FastAPI) -> None:
    if getattr(app.state, "frontend_attached", False):
        return
    app.state.frontend_attached = True

    @app.get("/")
    def spa_index() -> FileResponse:
        return FileResponse(_require_static_dir() / "index.html")

    @app.get("/assets/{asset_path:path}")
    def frontend_asset(asset_path: str) -> FileResponse:
        static_dir = _require_static_dir()
        candidate = _safe_file(static_dir / "assets", asset_path)
        if candidate is None:
            raise HTTPException(status_code=404, detail="Not Found")
        return FileResponse(candidate)

    @app.get("/{full_path:path}")
    def spa_fallback(full_path: str) -> FileResponse:
        if full_path == "api" or full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not Found")
        static_dir = _require_static_dir()
        candidate = _safe_file(static_dir, full_path)
        if candidate is not None:
            return FileResponse(candidate)
        return FileResponse(static_dir / "index.html")


def _require_static_dir() -> Path:
    static_dir = get_settings().resolved_static_dir()
    if static_dir is None:
        raise HTTPException(status_code=404, detail="Not Found")
    return static_dir


def _safe_file(root: Path, relative_path: str) -> Path | None:
    candidate = (root / relative_path).resolve()
    try:
        candidate.relative_to(root.resolve())
    except ValueError:
        return None
    if candidate.is_file():
        return candidate
    return None
