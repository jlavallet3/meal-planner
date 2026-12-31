import os
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

TEST_DB = Path(__file__).resolve().parent / "test_meal_planner.db"


@pytest.fixture()
def client(tmp_path, monkeypatch):
    db_path = tmp_path / "planner.db"
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db_path}")
    monkeypatch.setenv("FOUNDRY_ENABLED", "false")
    monkeypatch.setenv("STATIC_DIR", str(tmp_path / "no-frontend-build"))
    monkeypatch.delenv("FOUNDRY_ENDPOINT", raising=False)
    monkeypatch.delenv("FOUNDRY_API_KEY", raising=False)
    monkeypatch.delenv("FOUNDRY_DEPLOYMENT", raising=False)

    from app.config import get_settings

    get_settings.cache_clear()

    from app.database import Base, configure_engine, ensure_schema
    import app.database as database
    from app.main import app
    from app.seed import bootstrap

    configure_engine(f"sqlite:///{db_path}")
    Base.metadata.create_all(bind=database.engine)
    ensure_schema()
    db = database.SessionLocal()
    try:
        bootstrap(db)
    finally:
        db.close()

    with TestClient(app) as test_client:
        yield test_client

    get_settings.cache_clear()
    if TEST_DB.exists():
        TEST_DB.unlink()
    os.environ.pop("DATABASE_URL", None)
