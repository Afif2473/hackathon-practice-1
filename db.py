"""SQLite storage: claims and an append-only audit log."""
import json
import os
import sqlite3
from datetime import datetime, timezone

DB_PATH = os.environ.get("CLAIMS_DB", "claims.db")

SCHEMA = """
CREATE TABLE IF NOT EXISTS claims (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    received_at TEXT NOT NULL,
    sender TEXT,
    email_text TEXT NOT NULL,
    claim_type TEXT,
    urgency TEXT,
    confidence REAL,
    reasoning TEXT,
    fields_json TEXT,
    missing_json TEXT,
    draft_reply TEXT,
    needs_review INTEGER DEFAULT 0,
    escalated INTEGER DEFAULT 0,
    duplicate_of INTEGER,
    source TEXT,
    status TEXT NOT NULL DEFAULT 'pending_review',
    final_reply TEXT,
    reviewer TEXT,
    decided_at TEXT,
    sent_at TEXT
);
CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    claim_id INTEGER NOT NULL,
    event TEXT NOT NULL,
    actor TEXT NOT NULL,
    details_json TEXT,
    timestamp_utc TEXT NOT NULL
);
"""


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def connect() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with connect() as conn:
        conn.executescript(SCHEMA)


def log_event(conn, claim_id: int, event: str, actor: str, details: dict | None = None) -> None:
    conn.execute(
        "INSERT INTO audit_log (claim_id, event, actor, details_json, timestamp_utc) VALUES (?,?,?,?,?)",
        (claim_id, event, actor, json.dumps(details or {}), now()),
    )


def row_to_claim(row: sqlite3.Row) -> dict:
    d = dict(row)
    d["extracted_fields"] = json.loads(d.pop("fields_json") or "{}")
    d["missing_fields"] = json.loads(d.pop("missing_json") or "[]")
    d["needs_review"] = bool(d["needs_review"])
    d["escalated"] = bool(d["escalated"])
    return d
