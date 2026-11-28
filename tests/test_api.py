def submit(client, text, sender="customer@example.com"):
    r = client.post("/claims", json={"email_text": text, "sender": sender})
    assert r.status_code == 200, r.text
    return r.json()


def events(client, cid):
    return [e["event"] for e in client.get(f"/claims/{cid}/log").json()]


def test_submit_claim_is_triaged_and_pending(client, samples):
    c = submit(client, samples["1_normal_motor"])
    assert c["status"] == "pending_review"
    assert c["claim_type"] == "motor"
    assert c["extracted_fields"]["policy_number"] == "MTR-482913"
    assert c["draft_reply"]
    assert events(client, c["id"])[:2] == ["received", "ai_triaged"]


def test_empty_email_rejected(client):
    assert client.post("/claims", json={"email_text": "   "}).status_code == 400


def test_urgent_claim_is_escalated(client, samples):
    c = submit(client, samples["3_urgent_injury"])
    assert c["urgency"] == "high"
    assert c["escalated"] is True
    assert "escalated" in events(client, c["id"])


def test_messy_claim_flags_missing_info_and_review(client, samples):
    c = submit(client, samples["2_messy_property"])
    assert c["needs_review"] is True
    assert "policy_number" in c["missing_fields"]


def test_approve_sends_draft(client, samples):
    c = submit(client, samples["1_normal_motor"])
    r = client.post(f"/claims/{c['id']}/decision", json={"action": "approve", "reviewer": "lead1"}).json()
    assert r["status"] == "sent"
    assert r["final_reply"] == c["draft_reply"]
    assert r["sent_at"] and r["reviewer"] == "lead1"
    assert events(client, c["id"])[-2:] == ["approved", "sent"]


def test_edit_sends_edited_text(client, samples):
    c = submit(client, samples["1_normal_motor"])
    r = client.post(f"/claims/{c['id']}/decision",
                    json={"action": "edit", "final_reply": "Edited reply"}).json()
    assert r["status"] == "sent" and r["final_reply"] == "Edited reply"
    assert "edited" in events(client, c["id"])


def test_reject_does_not_send(client, samples):
    c = submit(client, samples["1_normal_motor"])
    r = client.post(f"/claims/{c['id']}/decision", json={"action": "reject", "note": "wrong tone"}).json()
    assert r["status"] == "rejected"
    assert r["sent_at"] is None
    assert "sent" not in events(client, c["id"])


def test_cannot_decide_twice(client, samples):
    c = submit(client, samples["1_normal_motor"])
    client.post(f"/claims/{c['id']}/decision", json={"action": "approve"})
    assert client.post(f"/claims/{c['id']}/decision", json={"action": "approve"}).status_code == 409


def test_log_entries_have_timestamps(client, samples):
    c = submit(client, samples["1_normal_motor"])
    for e in client.get(f"/claims/{c['id']}/log").json():
        assert e["timestamp_utc"].endswith("+00:00")


def test_duplicate_flagged(client, samples):
    first = submit(client, samples["1_normal_motor"])
    second = submit(client, samples["1_normal_motor"])
    assert first["duplicate_of"] is None
    assert second["duplicate_of"] == first["id"]
    assert second["needs_review"] is True


def test_stats_counts(client, samples):
    for name in samples:
        submit(client, samples[name])
    s = client.get("/stats").json()
    assert s["total"] == 3
    assert s["by_urgency"]["high"] == 1
    assert s["by_status"]["pending_review"] == 3


def test_unknown_claim_404(client):
    assert client.get("/claims/999").status_code == 404
