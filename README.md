# Claims Triage Agent

AI-assisted triage for insurance claim emails, with a human still in control.

A claim email comes in, Claude classifies it and drafts a reply, a team lead approves, edits or rejects the draft, and the approved reply is "sent" (simulated). Every step is logged with a UTC timestamp.

<video controls src="my-video/src/claims-triage.mp4" title="Title"></video>

## Quick start

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
export ANTHROPIC_API_KEY=sk-ant-...      # optional: without it the app runs in offline mock mode
uvicorn main:app --reload
# open http://127.0.0.1:8000
```

Run the tests (offline, no API key needed):

```bash
pytest
```

`pytest -m live` also runs one test against the real Claude API, if `ANTHROPIC_API_KEY` is set.

## Demo (3 sample emails in `samples/`)

| Sample | What it shows |
|---|---|
| `1_normal_motor` | A clean motor claim: fields extracted, medium urgency, ready to approve |
| `2_messy_property` | A messy phone-typed email with no policy number: missing info listed, flagged for review |
| `3_urgent_injury` | Injury and total loss: high urgency, red escalation banner, top of the queue |

Click a sample button, then **Triage**, review the draft, then **Approve & send**, edit it, or **Reject**. The audit log and dashboard update straight away. Submitting the same email twice shows the duplicate flag.

## How it works

```
email ─► POST /claims ─► Claude (structured JSON) ─► rule checks ─► SQLite (pending_review)
                                                                        │
                    team lead reviews in UI ◄───────────────────────────┘
                              │
          approve / edit / reject ─► POST /claims/{id}/decision ─► "sent" + audit log
```

| File | Role |
|---|---|
| `triage.py` | Claude call, urgency rules, review flag, fallback, mock mode |
| `models.py` | Pydantic schemas (AI output contract, decision input) |
| `main.py` | FastAPI routes |
| `db.py` | SQLite: `claims` and append-only `audit_log` |
| `static/` | Plain HTML and JavaScript UI |

API: `POST /claims`, `GET /claims`, `GET /claims/{id}`, `POST /claims/{id}/decision`, `GET /claims/{id}/log`, `GET /stats`.

## Where AI is used, and where plain code is used instead

**AI (Claude Opus 5.5, one call per email):** it classifies the claim type and urgency, extracts the fields, lists the missing information, gives a confidence score and writes the draft reply. Output is forced into a Pydantic schema (`messages.parse`), so it is validated before we use it.

**Plain code (predictable, testable):**
- **Urgency safety net:** keywords such as injury, hospital, fire, total loss, stolen or lawyer raise urgency to high. Rules can raise urgency but never lower it. Every override is logged.
- **Review flag:** a claim is flagged for review when confidence is below 0.6, the policy number is missing, the claim type is unknown, or it is a possible duplicate.
- **Duplicate detection:** a claim with the same policy number and date of loss as an earlier claim is flagged.
- **Escalation:** high-urgency claims get a banner, an `escalated` log event and go to the top of the queue.

**When the AI is wrong or unavailable:** API errors, refusals and invalid output all fall back to a safe generic acknowledgement. The claim type is set to `unknown`, the keyword rules still set urgency, and the claim is always flagged for review. The demo never crashes.

**Human in control:** nothing is sent without a team lead's decision. A claim can only be decided once. The draft prompt tells the model never to confirm coverage, liability or payout.

## Data and safety

- All sample data is fake.
- The API key comes only from the `ANTHROPIC_API_KEY` environment variable and is never stored.
- "Sending" is simulated: it is recorded in the database and log, and no email leaves the system.

## Next steps (with another week)

- Read from a real inbox (IMAP or Microsoft Graph) instead of pasting.
- Reviewer login, and route claims to handlers by type.
- Measure AI accuracy against a labelled set of past claims (urgency recall matters most).
- Mask personal data in the log.
