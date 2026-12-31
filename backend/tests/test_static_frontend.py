from pathlib import Path

from fastapi.testclient import TestClient


def _write_dist(root: Path) -> Path:
    dist = root / "dist"
    assets = dist / "assets"
    backgrounds = dist / "backgrounds"
    assets.mkdir(parents=True)
    backgrounds.mkdir()
    (dist / "index.html").write_text(
        "<!doctype html><html><body><div id='root'>Meal planner shell</div></body></html>",
        encoding="utf-8",
    )
    (assets / "app.js").write_text("console.log('planner')", encoding="utf-8")
    (dist / "favicon.svg").write_text("<svg xmlns='http://www.w3.org/2000/svg'></svg>", encoding="utf-8")
    (backgrounds / "farmhouse.jpg").write_bytes(b"fake-jpeg")
    return dist


def _client_with_static(tmp_path, monkeypatch, static_dir: Path | None) -> TestClient:
    db_path = tmp_path / "planner.db"
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db_path}")
    monkeypatch.setenv("FOUNDRY_ENABLED", "false")
    if static_dir is None:
        monkeypatch.setenv("STATIC_DIR", str(tmp_path / "missing-dist"))
    else:
        monkeypatch.setenv("STATIC_DIR", str(static_dir))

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

    return TestClient(app)


def test_api_routes_work_without_a_frontend_build(tmp_path, monkeypatch):
    with _client_with_static(tmp_path, monkeypatch, None) as client:
        health = client.get("/api/health")
        assert health.status_code == 200
        assert health.json() == {"status": "ok"}
        assert client.get("/api/recipes").status_code == 200
        assert client.get("/").status_code == 404


def test_serves_spa_and_static_files_alongside_api(tmp_path, monkeypatch):
    dist = _write_dist(tmp_path)
    with _client_with_static(tmp_path, monkeypatch, dist) as client:
        health = client.get("/api/health")
        assert health.status_code == 200
        assert health.json()["status"] == "ok"

        recipes = client.get("/api/recipes")
        assert recipes.status_code == 200
        assert recipes.json()

        index = client.get("/")
        assert index.status_code == 200
        assert "Meal planner shell" in index.text
        assert "text/html" in index.headers["content-type"]

        deep_link = client.get("/week/history")
        assert deep_link.status_code == 200
        assert "Meal planner shell" in deep_link.text

        script = client.get("/assets/app.js")
        assert script.status_code == 200
        assert "console.log('planner')" in script.text

        favicon = client.get("/favicon.svg")
        assert favicon.status_code == 200

        photo = client.get("/backgrounds/farmhouse.jpg")
        assert photo.status_code == 200
        assert photo.content == b"fake-jpeg"


def test_unknown_api_routes_stay_json_404(tmp_path, monkeypatch):
    dist = _write_dist(tmp_path)
    with _client_with_static(tmp_path, monkeypatch, dist) as client:
        missing = client.get("/api/does-not-exist")
        assert missing.status_code == 404
        assert missing.json()["detail"] == "Not Found"
        assert "Meal planner shell" not in missing.text
