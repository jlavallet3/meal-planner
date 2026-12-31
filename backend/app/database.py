"""Data-access boundary.

This slice persists to SQLite. Later, set DATABASE_URL to an Azure SQL
connection string and keep the same repository functions.
"""

from collections.abc import Generator
from pathlib import Path

from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import get_settings


class Base(DeclarativeBase):
    pass


def _ensure_sqlite_directory(database_url: str) -> None:
    if not database_url.startswith("sqlite:///"):
        return
    raw_path = database_url.removeprefix("sqlite:///")
    if raw_path in {":memory:", ""}:
        return
    Path(raw_path).expanduser().resolve().parent.mkdir(parents=True, exist_ok=True)


def make_engine(database_url: str | None = None) -> Engine:
    url = database_url or get_settings().database_url
    _ensure_sqlite_directory(url)
    connect_args = {"check_same_thread": False} if url.startswith("sqlite") else {}
    engine = create_engine(url, future=True, connect_args=connect_args)

    if url.startswith("sqlite"):

        @event.listens_for(engine, "connect")
        def _set_sqlite_pragma(dbapi_connection, _connection_record) -> None:  # type: ignore[no-untyped-def]
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

    return engine


engine = make_engine()
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, future=True)


def configure_engine(database_url: str) -> None:
    """Swap the engine. Tests use this to isolate SQLite files."""
    global engine, SessionLocal
    engine.dispose()
    engine = make_engine(database_url)
    SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, future=True)


def ensure_schema() -> None:
    """Add columns that create_all will not alter on an existing SQLite file."""
    inspector = inspect(engine)
    if "recipes" not in inspector.get_table_names():
        return
    columns = {column["name"] for column in inspector.get_columns("recipes")}
    if "instructions" not in columns:
        with engine.begin() as connection:
            connection.execute(text("ALTER TABLE recipes ADD COLUMN instructions TEXT DEFAULT ''"))
    if "households" in inspector.get_table_names():
        household_columns = {column["name"] for column in inspector.get_columns("households")}
        with engine.begin() as connection:
            if "preferred_store_name" not in household_columns:
                connection.execute(text("ALTER TABLE households ADD COLUMN preferred_store_name VARCHAR(160) DEFAULT ''"))
            if "preferred_store_location" not in household_columns:
                connection.execute(
                    text("ALTER TABLE households ADD COLUMN preferred_store_location VARCHAR(160) DEFAULT ''")
                )
    if "pantry_items" in inspector.get_table_names():
        pantry_columns = {column["name"] for column in inspector.get_columns("pantry_items")}
        if "price" not in pantry_columns:
            with engine.begin() as connection:
                connection.execute(text("ALTER TABLE pantry_items ADD COLUMN price FLOAT DEFAULT 0"))


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
