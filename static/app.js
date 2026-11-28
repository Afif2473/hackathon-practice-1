// Plain JS front end. All user/AI text is inserted with textContent to avoid HTML injection.
let selectedId = null;

const $ = (id) => document.getElementById(id);

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c == null) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

async function api(path, opts = {}) {
  const res = await fetch(path, { headers: { "Content-Type": "application/json" }, ...opts });
  const body = await res.json();
  if (!res.ok) throw new Error(body.detail || res.statusText);
  return body;
}

const urgencyBadge = (u) => el("span", { class: `badge u-${u}` }, (u || "?").toUpperCase());

async function loadSamples() {
  const samples = await api("/samples");
  for (const [name, text] of Object.entries(samples)) {
    const label = name.replace(/^\d+_/, "").replace(/_/g, " ");
    $("sampleButtons").append(el("button", { onclick: () => { $("emailText").value = text; } }, label));
  }
}

async function submitClaim() {
  const text = $("emailText").value;
  if (!text.trim()) return;
  $("submitBtn").disabled = true;
  $("submitStatus").textContent = "Triaging with AI...";
  try {
    const claim = await api("/claims", {
      method: "POST",
      body: JSON.stringify({ email_text: text, sender: $("sender").value || null }),
    });
    $("emailText").value = "";
    $("submitStatus").textContent = `Claim #${claim.id} triaged (${claim.source}).`;
    selectedId = claim.id;
    await refresh();
  } catch (e) {
    $("submitStatus").textContent = "Error: " + e.message;
  } finally {
    $("submitBtn").disabled = false;
  }
}

async function loadStats() {
  const s = await api("/stats");
  const high = s.by_urgency.high || 0;
  const pending = s.by_status.pending_review || 0;
  $("stats").replaceChildren(
    ...[["Total", s.total], ["Pending", pending], ["High", high], ["Sent", s.by_status.sent || 0]]
      .map(([k, v]) => el("div", { class: "stat" }, el("b", {}, v), k)),
  );
  const types = Object.entries(s.by_type).map(([k, v]) => `${k}: ${v}`).join(" · ");
  $("statsDetail").textContent =
    `${types || "no claims yet"} | needs review: ${s.needs_review} | possible duplicates: ${s.duplicates}`;
}

async function loadQueue() {
  const claims = await api("/claims");
  if (!claims.length) {
    $("queue").replaceChildren(el("div", { class: "muted" }, "No claims yet."));
    return;
  }
  $("queue").replaceChildren(...claims.map((c) =>
    el("div", { class: "queue-item" + (c.id === selectedId ? " active" : ""), onclick: () => { selectedId = c.id; refresh(); } },
      el("div", { class: "row", style: "margin:0" },
        el("b", {}, `#${c.id}`), urgencyBadge(c.urgency), c.claim_type,
        c.status !== "pending_review" ? el("span", { class: `badge st-${c.status}` }, c.status) : null,
        c.needs_review && c.status === "pending_review" ? el("span", { class: "badge warn" }, "review") : null,
        c.duplicate_of ? el("span", { class: "badge warn" }, `dup of #${c.duplicate_of}`) : null,
      ),
      el("div", { class: "muted", style: "font-size:12px" }, c.email_text.split("\n")[0].slice(0, 70)),
    ),
  ));
}

async function loadDetail() {
  if (selectedId == null) return;
  const [c, log] = await Promise.all([api(`/claims/${selectedId}`), api(`/claims/${selectedId}/log`)]);
  const f = c.extracted_fields;
  const pending = c.status === "pending_review";
  const draft = el("textarea", { rows: 12, id: "draft" });
  draft.value = c.final_reply || c.draft_reply;
  if (!pending) draft.setAttribute("readonly", "");

  const decide = async (action) => {
    let note = null;
    if (action === "reject") note = prompt("Reason for rejecting this draft?") ;
    if (action === "reject" && note === null) return;
    try {
      await api(`/claims/${c.id}/decision`, {
        method: "POST",
        body: JSON.stringify({ action, reviewer: "team_lead", final_reply: draft.value, note }),
      });
      await refresh();
    } catch (e) { alert(e.message); }
  };

  const fieldRows = [
    ["Policy number", f.policy_number], ["Claimant", f.claimant_name], ["Date of loss", f.date_of_loss],
    ["Location", f.location], ["Estimated amount", f.estimated_amount],
    ["Injuries", f.injuries == null ? null : (f.injuries ? "Yes" : "No")], ["Contact", f.contact],
  ].map(([k, v]) => el("tr", {}, el("td", {}, k), el("td", { class: v ? "" : "missing" }, v ?? "missing")));

  $("detail").replaceChildren(
    c.escalated && pending ? el("div", { class: "escalation" }, "⚠ HIGH URGENCY - escalated. Respond within 4 hours.") : null,
    el("div", { class: "card" },
      el("h2", {}, `Claim #${c.id} - AI triage`),
      el("div", { class: "row", style: "margin:0 0 10px" },
        urgencyBadge(c.urgency), el("span", { class: "badge" }, c.claim_type),
        el("span", { class: "badge" + (c.confidence < 0.6 ? " warn" : "") }, `confidence ${Math.round(c.confidence * 100)}%`),
        c.needs_review ? el("span", { class: "badge warn" }, "needs careful review") : null,
        c.duplicate_of ? el("span", { class: "badge warn" }, `possible duplicate of #${c.duplicate_of}`) : null,
        el("span", { class: "muted" }, `via ${c.source}`),
      ),
      el("p", {}, el("i", {}, c.reasoning)),
      el("table", { class: "fields" }, fieldRows),
      c.missing_fields.length ? el("p", {}, el("b", {}, "Missing: "), el("span", { class: "missing" }, c.missing_fields.join(", "))) : null,
      el("details", {}, el("summary", {}, "Original email"), el("pre", { class: "email" }, c.email_text)),
    ),
    el("div", { class: "card" },
      el("h2", {}, pending ? "Draft reply - review before sending" : `Reply ${c.status}`),
      draft,
      pending
        ? el("div", { class: "row" },
            el("button", { class: "primary", onclick: () => decide(draft.value === c.draft_reply ? "approve" : "edit") }, "Approve & send"),
            el("button", { class: "danger", onclick: () => decide("reject") }, "Reject"),
            el("span", { class: "muted" }, "Edit the text above to send a modified reply."))
        : el("p", { class: "muted" }, `${c.status} by ${c.reviewer} at ${c.decided_at}${c.sent_at ? " (simulated send)" : ""}`),
    ),
    el("div", { class: "card" },
      el("h2", {}, "Audit log"),
      el("div", { class: "log" }, log.map((e) =>
        el("div", {}, `${e.timestamp_utc}  ${e.event.padEnd(18)} ${e.actor.padEnd(10)} ${JSON.stringify(e.details)}`))),
    ),
  );
}

async function refresh() {
  await Promise.all([loadStats(), loadQueue(), loadDetail()]);
}

$("submitBtn").addEventListener("click", submitClaim);
loadSamples();
refresh();
