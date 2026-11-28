import os
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))


@pytest.fixture
def client(tmp_path, monkeypatch):
    """API client with a fresh SQLite DB and offline mock triage."""
    monkeypatch.setenv("TRIAGE_MODE", "mock")
    import db
    monkeypatch.setattr(db, "DB_PATH", str(tmp_path / "test.db"))
    from fastapi.testclient import TestClient
    from main import app
    with TestClient(app) as c:
        yield c


SAMPLES = Path(__file__).resolve().parent.parent / "samples"


@pytest.fixture
def samples():
    return {p.stem: p.read_text() for p in SAMPLES.glob("*.txt")}
