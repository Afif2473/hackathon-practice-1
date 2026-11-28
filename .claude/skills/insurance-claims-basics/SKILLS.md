# Insurance Claims Basics

## Key terms
- FNOL: first notice of loss, the first report of a claim.
- Policy: the contract. Policyholder: the customer.
- Claim: a request for payment or service under a policy.
- Adjuster or handler: person who assesses and decides the claim.
- Underwriting: assessing risk before issuing a policy.
- Deductible or excess: amount the customer pays first.
- Total loss: repair cost exceeds the item's value.

## Common claim types
Motor, property, travel, health, liability.

## Fields to extract from a claim email
Policy number, claimant name, date and time of loss, location, claim type, short description, estimated amount, injuries (yes or no), documents attached, contact details.

## Urgency rules (default, adjust if told otherwise)
- High: injury, fatality, total loss, fire, theft in progress, vulnerable customer, legal threat.
- Medium: significant damage, time-sensitive travel or medical issue.
- Low: minor damage, general enquiry, documents only.

## Safe reply drafting
- Acknowledge the claim and show empathy.
- List missing information clearly.
- State next steps and realistic timelines without promising payout or coverage.
- Never confirm coverage or liability. A human decides that.

## Triage output format
Return JSON: claim_type, urgency, extracted_fields, missing_fields, confidence (0 to 1), reasoning (one sentence), draft_reply.
If confidence is low or the email is ambiguous, flag for human review.

## Data handling
Use fake data for practice. Do not log unnecessary personal data.