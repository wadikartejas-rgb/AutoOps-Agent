import json
import logging
import os
import re
import uuid
from datetime import datetime, timedelta, timezone
from io import BytesIO
from typing import Any, Optional

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from google import genai
from openpyxl import Workbook
from pydantic import BaseModel, Field

load_dotenv()
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("autoops")

app = FastAPI(title="AutoOps Escalation Engine", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("CORS_ORIGINS", "*").split(","),
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

SEED_TICKETS = [
    {
        "id": "AO-4821",
        "customer": "Northstar Capital",
        "contact": "Maya Chen",
        "subject": "URGENT: settlement batch failed for our institutional accounts",
        "message": "Our 9am settlement batch failed again and $2.4M is still pending. This is the second time this week. If this isn't resolved before market close we will move our treasury operations elsewhere. Please get an engineer on this immediately.",
        "channel": "Email",
        "received_at": (datetime.now(timezone.utc) - timedelta(minutes=18)).isoformat(),
        "sla_due_at": (datetime.now(timezone.utc) + timedelta(minutes=12)).isoformat(),
        "status": "Open",
        "risk_score": 96,
        "sentiment": "Critical",
        "root_cause": "Payment settlement failure",
        "team_owner": "Payments Reliability",
        "draft_response": "Hi Maya, I’m sorry your settlement batch has failed again. We understand the urgency of the pending $2.4M and have escalated this to our Payments Reliability team for immediate investigation. A senior engineer is reviewing the batch now; we’ll update you within 15 minutes with a clear resolution timeline. I’ll remain your point of contact until this is resolved.",
        "priority": "Critical",
        "ai_source": "Rules engine",
        "dispatched_response": None,
    },
    {
        "id": "AO-4819",
        "customer": "Meridian Bank",
        "contact": "Daniel Foster",
        "subject": "Repeated API timeouts affecting payment initiation",
        "message": "We are seeing intermittent 504s on the payments endpoint since 10:15 UTC. Our retry queue is growing and merchants are asking for updates. Can someone confirm whether this is a platform incident?",
        "channel": "Support portal",
        "received_at": (datetime.now(timezone.utc) - timedelta(minutes=42)).isoformat(),
        "sla_due_at": (datetime.now(timezone.utc) + timedelta(minutes=28)).isoformat(),
        "status": "Open",
        "risk_score": 78,
        "sentiment": "Urgent",
        "root_cause": "API availability / latency",
        "team_owner": "Platform Operations",
        "draft_response": "Hi Daniel, thanks for flagging the 504s. Our Platform Operations team is checking payment initiation availability and request latency now. We’ll confirm whether this is part of a broader incident and share an update within 30 minutes. In the meantime, your existing retries are safe to continue.",
        "priority": "High",
        "ai_source": "Rules engine",
        "dispatched_response": None,
    },
    {
        "id": "AO-4817",
        "customer": "Atlas Commerce",
        "contact": "Priya Raman",
        "subject": "Dispute webhook delivery is delayed",
        "message": "Hello team, webhook deliveries for a few dispute updates are arriving 10-15 minutes late today. We can work around this for now, but wanted to check if there is anything we should change on our side.",
        "channel": "Email",
        "received_at": (datetime.now(timezone.utc) - timedelta(hours=1, minutes=5)).isoformat(),
        "sla_due_at": (datetime.now(timezone.utc) + timedelta(hours=2, minutes=55)).isoformat(),
        "status": "Open",
        "risk_score": 42,
        "sentiment": "Routine",
        "root_cause": "Webhook delivery delay",
        "team_owner": "Integrations Support",
        "draft_response": "Hi Priya, thanks for letting us know. We’re checking webhook delivery latency for dispute events. No changes are needed on your side for now; we’ll follow up with what we find and an expected recovery time.",
        "priority": "Normal",
        "ai_source": "Rules engine",
        "dispatched_response": None,
    },
    {
        "id": "AO-4814",
        "customer": "Cobalt Financial",
        "contact": "Elliot James",
        "subject": "Need help reconciling yesterday's ledger export",
        "message": "Could you help us understand why the ledger export has two entries marked pending? The totals otherwise look correct and this is not blocking today's close. Thanks!",
        "channel": "Email",
        "received_at": (datetime.now(timezone.utc) - timedelta(hours=2, minutes=10)).isoformat(),
        "sla_due_at": (datetime.now(timezone.utc) + timedelta(hours=5, minutes=50)).isoformat(),
        "status": "Open",
        "risk_score": 18,
        "sentiment": "Routine",
        "root_cause": "Ledger reconciliation question",
        "team_owner": "Finance Operations",
        "draft_response": "Hi Elliot, happy to help. We’ll review the two pending ledger entries and confirm how they affect the export totals. Since today’s close is not blocked, we’ll get back to you within our standard response window.",
        "priority": "Normal",
        "ai_source": "Rules engine",
        "dispatched_response": None,
    },
    {
        "id": "AO-4810",
        "customer": "Vertex Pay",
        "contact": "Amara Okafor",
        "subject": "Our account was charged twice for the same transfer",
        "message": "We have a duplicate debit on transfer TR-883104. The merchant has already complained, and our finance team needs confirmation that the second charge will be reversed today. Please investigate and let us know.",
        "channel": "Support portal",
        "received_at": (datetime.now(timezone.utc) - timedelta(minutes=55)).isoformat(),
        "sla_due_at": (datetime.now(timezone.utc) + timedelta(minutes=35)).isoformat(),
        "status": "Open",
        "risk_score": 69,
        "sentiment": "Urgent",
        "root_cause": "Duplicate transaction / billing",
        "team_owner": "Payments Operations",
        "draft_response": "Hi Amara, I’m sorry about the duplicate debit. We’ve sent transfer TR-883104 to Payments Operations for a transaction-level review and will confirm the reversal status and timing as soon as it’s verified. We’ll keep you updated today.",
        "priority": "High",
        "ai_source": "Rules engine",
        "dispatched_response": None,
    },
    {
        "id": "AO-4806",
        "customer": "Pioneer Treasury",
        "contact": "Lucas Weber",
        "subject": "Request for updated compliance documentation",
        "message": "Hi, our annual vendor review is underway. Please share the latest SOC 2 report and confirm whether your data retention policy changed this year. There is no immediate deadline, but we hope to complete our review this month.",
        "channel": "Email",
        "received_at": (datetime.now(timezone.utc) - timedelta(hours=3, minutes=20)).isoformat(),
        "sla_due_at": (datetime.now(timezone.utc) + timedelta(hours=20, minutes=40)).isoformat(),
        "status": "Open",
        "risk_score": 12,
        "sentiment": "Routine",
        "root_cause": "Compliance documentation request",
        "team_owner": "Trust & Compliance",
        "draft_response": "Hi Lucas, thanks for reaching out. We can provide the current SOC 2 report through our secure document portal and confirm the latest data retention policy. I’ll coordinate with our Trust & Compliance team and follow up with the right materials.",
        "priority": "Normal",
        "ai_source": "Rules engine",
        "dispatched_response": None,
    },
]

tickets: list[dict[str, Any]] = SEED_TICKETS


class TicketInput(BaseModel):
    customer: str = Field(min_length=1, max_length=120)
    contact: str = Field(default="Customer", max_length=120)
    subject: str = Field(min_length=1, max_length=240)
    message: str = Field(min_length=1, max_length=8000)
    channel: str = Field(default="Email", max_length=40)


class DispatchInput(BaseModel):
    response: str = Field(min_length=1, max_length=8000)


class BulkTriageInput(BaseModel):
    ticket_ids: list[str] = Field(min_length=1, max_length=100)


def _fallback_triage(subject: str, message: str, customer: str, contact: str) -> dict[str, str | int]:
    text = f"{subject} {message}".lower()
    risk = 12
    category = "General support request"
    team = "Customer Operations"
    sentiment = "Routine"
    priority = "Normal"

    rules = [
        (("settlement", "payout", "funds stuck", "payment failed", "payment failure"), 37, "Payment settlement failure", "Payments Reliability"),
        (("duplicate", "double charge", "charged twice", "refund", "chargeback"), 28, "Duplicate transaction / billing", "Payments Operations"),
        (("api", "timeout", "504", "latency", "unavailable", "outage", "incident"), 30, "API availability / latency", "Platform Operations"),
        (("webhook", "callback", "integration", "delivery delay"), 18, "Webhook / integration issue", "Integrations Support"),
        (("ledger", "reconcil", "export", "balance"), 14, "Ledger reconciliation question", "Finance Operations"),
        (("soc 2", "compliance", "retention", "security questionnaire"), 8, "Compliance documentation request", "Trust & Compliance"),
        (("login", "locked out", "authentication", "access"), 20, "Account access issue", "Identity Support"),
    ]
    for words, points, label, owner in rules:
        if any(word in text for word in words):
            risk += points
            category, team = label, owner
            break

    critical_terms = ("move our business", "cancel", "terminate", "leaving", "lost millions", "second time", "again")
    urgent_terms = ("urgent", "immediately", "asap", "blocked", "deadline", "today", "failed", "error", "timeout", "504", "growing", "delayed", "can't", "cannot")
    negative_terms = ("angry", "unacceptable", "furious", "frustrated", "disappointed", "complaint", "not acceptable")
    if any(term in text for term in critical_terms):
        risk += 34
        sentiment, priority = "Critical", "Critical"
    elif any(term in text for term in urgent_terms):
        risk += 20
        sentiment, priority = "Urgent", "High"
    elif any(term in text for term in negative_terms):
        risk += 15
        sentiment, priority = "Urgent", "High"
    if any(term in text for term in ("million", "$", "enterprise", "institutional", "market close")):
        risk += 12
    risk = min(99, risk)

    if sentiment == "Routine" and risk >= 60:
        sentiment, priority = "Urgent", "High"
    if risk >= 85:
        sentiment, priority = "Critical", "Critical"

    greeting_name = (contact.strip().split() or ["there"])[0]
    response = (
        f"Hi {greeting_name}, thanks for bringing this to our attention. "
        f"We understand the impact this is having on {customer} and have routed it to our {team} team "
        f"for review. We’ll investigate the {category.lower()} and share a clear update as soon as we have one. "
        "We appreciate your patience and will keep you informed."
    )
    return {
        "risk_score": risk,
        "sentiment": sentiment,
        "priority": priority,
        "root_cause": category,
        "team_owner": team,
        "draft_response": response,
        "ai_source": "Rules engine",
    }


def _gemini_triage(subject: str, message: str, customer: str, contact: str) -> Optional[dict[str, Any]]:
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        return None
    try:
        client = genai.Client(api_key=api_key)
        prompt = f"""You are an enterprise fintech customer operations triage assistant.
Analyze the customer request and return ONLY a valid JSON object with keys:
risk_score (integer 0-100), sentiment (Critical, Urgent, or Routine),
priority (Critical, High, or Normal), root_cause (short classification),
team_owner (one relevant team), draft_response (empathetic, specific, concise response; do not claim an action happened),
ai_source ("Gemini").
Customer: {customer}
Contact: {contact}
Subject: {subject}
Message: {message}"""
        result = client.models.generate_content(
            model=os.getenv("GEMINI_MODEL", "gemini-2.0-flash"),
            contents=prompt,
        )
        content = (result.text or "").strip()
        content = re.sub(r"^```(?:json)?\s*|\s*```$", "", content, flags=re.IGNORECASE)
        parsed = json.loads(content)
        score = max(0, min(100, int(parsed["risk_score"])))
        sentiment = parsed["sentiment"]
        if sentiment not in {"Critical", "Urgent", "Routine"}:
            raise ValueError("Gemini returned an unsupported sentiment")
        return {
            "risk_score": score,
            "sentiment": sentiment,
            "priority": parsed.get("priority", "High" if score >= 60 else "Normal"),
            "root_cause": str(parsed["root_cause"])[:120],
            "team_owner": str(parsed["team_owner"])[:120],
            "draft_response": str(parsed["draft_response"])[:8000],
            "ai_source": "Gemini",
        }
    except Exception:
        logger.exception("Gemini triage failed; using deterministic fallback")
        return None


def _classify(data: TicketInput) -> dict[str, Any]:
    result = _gemini_triage(data.subject, data.message, data.customer, data.contact)
    if result is None:
        result = _fallback_triage(data.subject, data.message, data.customer, data.contact)
    now = datetime.now(timezone.utc)
    sla_minutes = 15 if result["sentiment"] == "Critical" else (60 if result["sentiment"] == "Urgent" else 480)
    return {
        "id": f"AO-{uuid.uuid4().hex[:6].upper()}",
        "customer": data.customer.strip(),
        "contact": data.contact.strip() or "Customer",
        "subject": data.subject.strip(),
        "message": data.message.strip(),
        "channel": data.channel,
        "received_at": now.isoformat(),
        "sla_due_at": (now + timedelta(minutes=sla_minutes)).isoformat(),
        "status": "Open",
        "dispatched_response": None,
        **result,
    }


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok", "engine": "gemini" if os.getenv("GEMINI_API_KEY") else "rules"}


@app.get("/api/tickets")
def list_tickets() -> dict[str, Any]:
    return {"tickets": tickets, "total": len(tickets)}


@app.post("/api/tickets", status_code=201)
def create_ticket(data: TicketInput) -> dict[str, Any]:
    ticket = _classify(data)
    tickets.insert(0, ticket)
    return ticket


@app.post("/api/triage")
def triage_ticket(data: TicketInput) -> dict[str, Any]:
    return _classify(data)


@app.post("/api/tickets/bulk-triage")
def bulk_triage(data: BulkTriageInput) -> dict[str, Any]:
    by_id = {ticket["id"]: ticket for ticket in tickets}
    missing = [ticket_id for ticket_id in data.ticket_ids if ticket_id not in by_id]
    if missing:
        raise HTTPException(status_code=404, detail=f"Unknown ticket IDs: {', '.join(missing)}")
    results = []
    for ticket_id in data.ticket_ids:
        ticket = by_id[ticket_id]
        update = _classify(TicketInput(**{key: ticket[key] for key in ("customer", "contact", "subject", "message", "channel")}))
        for key in ("risk_score", "sentiment", "priority", "root_cause", "team_owner", "draft_response", "ai_source"):
            ticket[key] = update[key]
        results.append(ticket)
    return {"tickets": results, "total": len(results)}


@app.post("/api/tickets/{ticket_id}/dispatch")
def dispatch_ticket(ticket_id: str, data: DispatchInput) -> dict[str, Any]:
    ticket = next((item for item in tickets if item["id"] == ticket_id), None)
    if ticket is None:
        raise HTTPException(status_code=404, detail="Ticket not found")
    ticket["dispatched_response"] = data.response.strip()
    ticket["status"] = "Resolved"
    ticket["dispatched_at"] = datetime.now(timezone.utc).isoformat()
    return ticket


@app.get("/api/audit.xlsx")
def export_audit() -> StreamingResponse:
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "SLA Escalation Audit"
    headers = [
        "Ticket ID", "Customer", "Contact", "Subject", "Channel", "Received At",
        "SLA Due At", "Status", "Risk Score", "Sentiment", "Priority",
        "Root Cause", "Team Owner", "AI Source", "Dispatched At",
    ]
    sheet.append(headers)

    def safe_cell(value: Any) -> Any:
        if isinstance(value, str) and value.startswith(("=", "+", "-", "@")):
            return "'" + value
        return value

    for ticket in tickets:
        sheet.append([safe_cell(value) for value in [
            ticket.get("id"), ticket.get("customer"), ticket.get("contact"),
            ticket.get("subject"), ticket.get("channel"), ticket.get("received_at"),
            ticket.get("sla_due_at"), ticket.get("status"), ticket.get("risk_score"),
            ticket.get("sentiment"), ticket.get("priority"), ticket.get("root_cause"),
            ticket.get("team_owner"), ticket.get("ai_source"), ticket.get("dispatched_at", ""),
        ]])
    sheet.freeze_panes = "A2"
    sheet.auto_filter.ref = sheet.dimensions
    for column in sheet.columns:
        width = min(max(max(len(str(cell.value or "")) for cell in column) + 2, 12), 42)
        sheet.column_dimensions[column[0].column_letter].width = width
    output = BytesIO()
    workbook.save(output)
    output.seek(0)
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="autoops-sla-escalation-audit.xlsx"'},
    )
