"""Pydantic models shared by the API and the AI triage step."""
from typing import List, Literal, Optional

from pydantic import BaseModel

ClaimType = Literal["motor", "property", "travel", "health", "liability", "unknown"]
Urgency = Literal["low", "medium", "high"]


class ExtractedFields(BaseModel):
    policy_number: Optional[str] = None
    claimant_name: Optional[str] = None
    date_of_loss: Optional[str] = None
    location: Optional[str] = None
    estimated_amount: Optional[str] = None
    injuries: Optional[bool] = None
    contact: Optional[str] = None


class TriageResult(BaseModel):
    """What Claude must return. Validated by the SDK before we use it."""
    claim_type: ClaimType
    urgency: Urgency
    extracted_fields: ExtractedFields
    missing_fields: List[str]
    confidence: float
    reasoning: str
    draft_reply: str


class ClaimIn(BaseModel):
    email_text: str
    sender: Optional[str] = None


class Decision(BaseModel):
    action: Literal["approve", "edit", "reject"]
    reviewer: str = "team_lead"
    final_reply: Optional[str] = None
    note: Optional[str] = None
