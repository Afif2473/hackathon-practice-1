"""AI triage of a claim email, plus plain-code safety nets.

Flow: Claude (structured output) -> rule-based urgency check -> needs_review flag.
If Claude is unavailable or returns something unusable, we fall back to a safe
generic result that is always flagged for human review.
"""
import os
import re

from models import ExtractedFields, TriageResult

MODEL = "claude-opus-5-5"
REVIEW_THRESHOLD = 0.6

SYSTEM_PROMPT = """You triage insurance claim emails (first notice of loss) for a claims team.
Read the email and return the structured triage result.

Claim types: motor, property, travel, health, liability. Use "unknown" if it is not clear.

Urgency rules:
- high: injury, fatality, total loss, fire, theft in progress, vulnerable customer, legal threat.
- medium: significant damage, time-sensitive travel or medical issue.
- low: minor damage, general enquiry, documents only.

Extracted fields: copy values from the email only. Use null for anything not stated; never invent a value.
missing_fields: list what a handler would need but the email does not give
(for example policy_number, date_of_loss, location, estimated_amount, photos, police report number).
confidence: 0 to 1, how sure you are about the claim type and urgency. Use a low value for vague or ambiguous emails.
reasoning: one sentence.

draft_reply: a short, polite email to the customer, signed "Claims Team". It must:
- acknowledge the claim and show empathy (especially if anyone was hurt),
- list any missing information as bullet points,
- state next steps and a realistic timeline (a handler will contact them within 1 business day; 4 hours for urgent claims),
- never confirm coverage, liability or any payout. A human decides that.
If someone may be in danger, tell them to contact emergency services first."""

# Words that force urgency to high regardless of what the model said.
HIGH_URGENCY_PATTERNS = [
    r"\binjur", r"\bhospital", r"\bambulance", r"\bfatal", r"\bdied\b", r"\bdeath\b",
    r"\bfire\b", r"\bburn(ed|t)? down", r"\btotal loss\b", r"\bwritten off\b",
    r"\bstolen\b", r"\bbreak-?in\b", r"\blawyer\b", r"\bsolicitor\b", r"\blegal action\b",
]

URGENCY_RANK = {"low": 0, "medium": 1, "high": 2}


def rule_urgency(text: str) -> tuple[str | None, list[str]]:
    """Return ("high", matched_terms) if any high-urgency keyword appears, else (None, [])."""
    lower = text.lower()
    hits = [p for p in HIGH_URGENCY_PATTERNS if re.search(p, lower)]
    return ("high", hits) if hits else (None, [])


def apply_rules(result: TriageResult, email_text: str) -> tuple[TriageResult, dict | None]:
    """Rules may raise urgency, never lower it. Returns (result, override_details or None)."""
    rule_level, hits = rule_urgency(email_text)
    if rule_level and URGENCY_RANK[rule_level] > URGENCY_RANK[result.urgency]:
        override = {"from": result.urgency, "to": rule_level, "matched": hits}
        result = result.model_copy(update={"urgency": rule_level})
        return result, override
    return result, None


def needs_review(result: TriageResult, source: str) -> bool:
    return (
        source == "fallback"
        or result.confidence < REVIEW_THRESHOLD
        or not result.extracted_fields.policy_number
        or result.claim_type == "unknown"
    )


def fallback_result(email_text: str) -> TriageResult:
    """Safe result when the AI step fails. Always reviewed by a human."""
    level, _ = rule_urgency(email_text)
    policy = re.search(r"\b[A-Z]{2,4}-?\d{4,}\b", email_text)
    return TriageResult(
        claim_type="unknown",
        urgency=level or "medium",
        extracted_fields=ExtractedFields(policy_number=policy.group(0) if policy else None),
        missing_fields=["Automatic triage unavailable - handler to review full email"],
        confidence=0.0,
        reasoning="Automatic triage failed; safe fallback used.",
        draft_reply=(
            "Dear Customer,\n\nThank you for contacting us. We have received your claim and a member "
            "of our claims team will review it and contact you within 1 business day.\n\n"
            "If anyone is in danger, please contact the emergency services first.\n\n"
            "Kind regards,\nClaims Team"
        ),
    )


def mock_triage(email_text: str) -> TriageResult:
    """Deterministic offline triage for tests and a no-network demo backup."""
    lower = email_text.lower()
    claim_type = "unknown"
    for kind, words in [
        ("motor", ["car", "vehicle", "collision", "crash", "motor"]),
        ("property", ["house", "flat", "roof", "flood", "kitchen", "property", "leak"]),
        ("travel", ["flight", "luggage", "baggage", "trip", "travel"]),
        ("health", ["doctor", "clinic", "treatment", "surgery"]),
    ]:
        if any(w in lower for w in words):
            claim_type = kind
            break
    policy = re.search(r"\b[A-Z]{2,4}-?\d{4,}\b", email_text)
    date = re.search(r"\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b|\b\d{4}-\d{2}-\d{2}\b", email_text)
    amount = re.search(r"[£$€]\s?[\d,]+(?:\.\d{2})?", email_text)
    injured, _ = rule_urgency(email_text)
    fields = ExtractedFields(
        policy_number=policy.group(0) if policy else None,
        date_of_loss=date.group(0) if date else None,
        estimated_amount=amount.group(0) if amount else None,
        injuries=bool(re.search(r"\binjur|\bhospital", lower)),
    )
    missing = [k for k in ("policy_number", "date_of_loss", "location", "estimated_amount")
               if not getattr(fields, k)]
    bullets = "\n".join(f"- {m.replace('_', ' ')}" for m in missing) or "- nothing further at this stage"
    return TriageResult(
        claim_type=claim_type,
        urgency=injured or ("medium" if amount else "low"),
        extracted_fields=fields,
        missing_fields=missing,
        confidence=0.5 if claim_type == "unknown" else 0.75,
        reasoning="Mock triage (offline mode) based on keywords.",
        draft_reply=(
            "Dear Customer,\n\nThank you for reporting this, and we're sorry to hear what happened. "
            f"Please send us the following so we can progress your claim:\n{bullets}\n\n"
            "A claims handler will contact you within 1 business day.\n\nKind regards,\nClaims Team"
        ),
    )


def call_claude(email_text: str, client=None) -> TriageResult:
    import anthropic

    client = client or anthropic.Anthropic()
    response = client.messages.parse(
        model=MODEL,
        max_tokens=4000,
        system=SYSTEM_PROMPT,
        output_config={"effort": "low"},
        messages=[{"role": "user", "content": f"<email>\n{email_text}\n</email>"}],
        output_format=TriageResult,
    )
    if response.stop_reason != "end_turn" or response.parsed_output is None:
        raise ValueError(f"Unusable model response (stop_reason={response.stop_reason})")
    return response.parsed_output


def use_mock() -> bool:
    return os.environ.get("TRIAGE_MODE") == "mock" or not os.environ.get("ANTHROPIC_API_KEY")


def triage(email_text: str, client=None) -> dict:
    """Run the full triage. Returns result plus metadata for logging."""
    source = "mock" if use_mock() and client is None else "claude"
    error = None
    try:
        result = mock_triage(email_text) if source == "mock" else call_claude(email_text, client)
    except Exception as exc:  # any API/validation failure -> safe fallback, never crash the demo
        error = f"{type(exc).__name__}: {exc}"[:300]
        source = "fallback"
        result = fallback_result(email_text)

    result = result.model_copy(update={"confidence": max(0.0, min(1.0, result.confidence))})
    result, override = apply_rules(result, email_text)
    return {
        "result": result,
        "source": source,
        "error": error,
        "rule_override": override,
        "needs_review": needs_review(result, source),
    }
