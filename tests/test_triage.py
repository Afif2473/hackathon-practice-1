import os
from types import SimpleNamespace

import pytest

import triage
from models import ExtractedFields, TriageResult


def make_result(**over):
    base = dict(
        claim_type="motor", urgency="low",
        extracted_fields=ExtractedFields(policy_number="MTR-123456"),
        missing_fields=[], confidence=0.9, reasoning="x", draft_reply="Dear customer",
    )
    base.update(over)
    return TriageResult(**base)


class FakeClient:
    """Stands in for anthropic.Anthropic so tests never hit the network."""
    def __init__(self, parsed=None, stop_reason="end_turn", exc=None):
        self.messages = self
        self._parsed, self._stop, self._exc = parsed, stop_reason, exc

    def parse(self, **kwargs):
        if self._exc:
            raise self._exc
        return SimpleNamespace(parsed_output=self._parsed, stop_reason=self._stop)


# --- rules ---------------------------------------------------------------

def test_rules_raise_urgency_for_injury():
    result, override = triage.apply_rules(make_result(urgency="low"), "He was taken to hospital")
    assert result.urgency == "high"
    assert override["from"] == "low"


def test_rules_never_lower_urgency():
    result, override = triage.apply_rules(make_result(urgency="high"), "small scratch on bumper")
    assert result.urgency == "high"
    assert override is None


@pytest.mark.parametrize("text", ["house fire", "car is a total loss", "my bike was stolen", "my lawyer says"])
def test_high_urgency_keywords(text):
    assert triage.rule_urgency(text)[0] == "high"


# --- AI call + fallback --------------------------------------------------

def test_valid_ai_output_is_used():
    out = triage.triage("minor dent", client=FakeClient(parsed=make_result()))
    assert out["source"] == "claude"
    assert out["result"].claim_type == "motor"
    assert out["needs_review"] is False


def test_api_error_falls_back_safely():
    out = triage.triage("someone was injured", client=FakeClient(exc=RuntimeError("API down")))
    assert out["source"] == "fallback"
    assert out["needs_review"] is True
    assert out["result"].urgency == "high"  # rules still apply on fallback
    assert "API down" in out["error"]


def test_refusal_or_truncation_falls_back():
    out = triage.triage("text", client=FakeClient(parsed=None, stop_reason="refusal"))
    assert out["source"] == "fallback"
    assert out["needs_review"] is True


def test_invalid_schema_rejected():
    with pytest.raises(Exception):
        TriageResult(claim_type="boat", urgency="low", extracted_fields={}, missing_fields=[],
                     confidence=1, reasoning="", draft_reply="")


def test_low_confidence_needs_review():
    out = triage.triage("x", client=FakeClient(parsed=make_result(confidence=0.3)))
    assert out["needs_review"] is True


def test_missing_policy_number_needs_review():
    r = make_result(extracted_fields=ExtractedFields())
    assert triage.needs_review(r, "claude") is True


def test_confidence_clamped():
    out = triage.triage("x", client=FakeClient(parsed=make_result(confidence=1.7)))
    assert out["result"].confidence == 1.0


def test_fallback_reply_never_promises_payout():
    reply = triage.fallback_result("x").draft_reply.lower()
    assert "covered" not in reply and "will pay" not in reply


@pytest.mark.live
@pytest.mark.skipif(not os.environ.get("ANTHROPIC_API_KEY"), reason="needs ANTHROPIC_API_KEY")
def test_live_claude_urgent(samples):
    import anthropic
    out = triage.triage(samples["3_urgent_injury"], client=anthropic.Anthropic())
    assert out["source"] == "claude"
    assert out["result"].urgency == "high"
    assert out["result"].extracted_fields.policy_number == "MTR-771045"
