"""Claims Triage Agent - FastAPI app."""
import json
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

import db
from models import ClaimIn, Decision
from triage import triage

BASE = Path(__file__).parent


@asynccontextmanager
async def lifespan(app: FastAPI):
    db.init_db()
    yield


app = FastAPI(title="Claims Triage Agent", lifespan=lifespan)
app.mount("/static", StaticFiles(directory=BASE / "static"), name="static")


def get_claim_or_404(conn, claim_id: int) -> dict:
    row = conn.execute("SELECT * FROM claims WHERE id = ?", (claim_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Claim not found")
    return db.row_to_claim(row)


def find_duplicate(conn, fields: dict) -> int | None:
    """Same policy number and date of loss as an earlier claim -> possible duplicate."""
    policy, date = fields.get("policy_number"), fields.get("date_of_loss")
    if not policy or not date:
        return None
    for row in conn.execute("SELECT id, fields_json FROM claims ORDER BY id"):
        other = json.loads(row["fields_json"] or "{}")
        if other.get("policy_number") == policy and other.get("date_of_loss") == date:
            return row["id"]
    return None


@app.get("/")
def index():
    return FileResponse(BASE / "static" / "index.html")


@app.get("/samples")
def samples():
    return {p.stem: p.read_text() for p in sorted((BASE / "samples").glob("*.txt"))}


@app.post("/claims")
def create_claim(claim: ClaimIn):
    if not claim.email_text.strip():
        raise HTTPException(400, "Email text is empty")
    out = triage(claim.email_text)
    r = out["result"]
    fields = r.extracted_fields.model_dump()
    with db.connect() as conn:
        dup = find_duplicate(conn, fields)
        escalated = r.urgency == "high"
        cur = conn.execute(
            """INSERT INTO claims (received_at, sender, email_text, claim_type, urgency, confidence,
               reasoning, fields_json, missing_json, draft_reply, needs_review, escalated,
               duplicate_of, source)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (db.now(), claim.sender, claim.email_text, r.claim_type, r.urgency, r.confidence,
             r.reasoning, json.dumps(fields), json.dumps(r.missing_fields), r.draft_reply,
             int(out["needs_review"] or dup is not None), int(escalated), dup, out["source"]),
        )
        cid = cur.lastrowid
        db.log_event(conn, cid, "received", "system", {"sender": claim.sender})
        db.log_event(conn, cid, "ai_triaged", out["source"], {
            "claim_type": r.claim_type, "urgency": r.urgency, "confidence": r.confidence,
            "reasoning": r.reasoning, "error": out["error"],
        })
        if out["rule_override"]:
            db.log_event(conn, cid, "rule_override", "rules", out["rule_override"])
        if escalated:
            db.log_event(conn, cid, "escalated", "system", {"reason": "high urgency"})
        if dup:
            db.log_event(conn, cid, "possible_duplicate", "system", {"duplicate_of": dup})
        return get_claim_or_404(conn, cid)


@app.get("/claims")
def list_claims():
    with db.connect() as conn:
        rows = conn.execute(
            """SELECT * FROM claims ORDER BY
               CASE status WHEN 'pending_review' THEN 0 ELSE 1 END,
               CASE urgency WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END,
               id DESC"""
        ).fetchall()
        return [db.row_to_claim(r) for r in rows]


@app.get("/claims/{claim_id}")
def get_claim(claim_id: int):
    with db.connect() as conn:
        return get_claim_or_404(conn, claim_id)


@app.post("/claims/{claim_id}/decision")
def decide(claim_id: int, decision: Decision):
    with db.connect() as conn:
        claim = get_claim_or_404(conn, claim_id)
        if claim["status"] != "pending_review":
            raise HTTPException(409, f"Claim already {claim['status']}")
        ts = db.now()
        if decision.action == "reject":
            conn.execute(
                "UPDATE claims SET status='rejected', reviewer=?, decided_at=? WHERE id=?",
                (decision.reviewer, ts, claim_id),
            )
            db.log_event(conn, claim_id, "rejected", decision.reviewer, {"note": decision.note})
        else:
            if decision.action == "edit" and not (decision.final_reply or "").strip():
                raise HTTPException(400, "Edited reply is empty")
            final = decision.final_reply if decision.action == "edit" else claim["draft_reply"]
            event = "edited" if decision.action == "edit" else "approved"
            conn.execute(
                """UPDATE claims SET status='sent', final_reply=?, reviewer=?, decided_at=?, sent_at=?
                   WHERE id=?""",
                (final, decision.reviewer, ts, ts, claim_id),
            )
            db.log_event(conn, claim_id, event, decision.reviewer, {
                "note": decision.note, "changed": final != claim["draft_reply"],
            })
            # Simulated send: we record it instead of emailing anyone.
            db.log_event(conn, claim_id, "sent", "system", {"to": claim["sender"], "simulated": True})
        return get_claim_or_404(conn, claim_id)


@app.get("/claims/{claim_id}/log")
def claim_log(claim_id: int):
    with db.connect() as conn:
        get_claim_or_404(conn, claim_id)
        rows = conn.execute(
            "SELECT * FROM audit_log WHERE claim_id=? ORDER BY id", (claim_id,)
        ).fetchall()
        return [{**dict(r), "details": json.loads(r["details_json"])} for r in rows]


@app.get("/stats")
def stats():
    with db.connect() as conn:
        def count_by(col):
            return {r[0]: r[1] for r in conn.execute(f"SELECT {col}, COUNT(*) FROM claims GROUP BY {col}")}
        total = conn.execute("SELECT COUNT(*) FROM claims").fetchone()[0]
        return {
            "total": total,
            "by_type": count_by("claim_type"),
            "by_urgency": count_by("urgency"),
            "by_status": count_by("status"),
            "needs_review": conn.execute("SELECT COUNT(*) FROM claims WHERE needs_review=1").fetchone()[0],
            "duplicates": conn.execute("SELECT COUNT(*) FROM claims WHERE duplicate_of IS NOT NULL").fetchone()[0],
        }
