import logging
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path
from typing import Literal

from fastapi import Depends, FastAPI, HTTPException, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field
from rq.exceptions import NoSuchJobError
from rq.job import Job
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import config, ml, tasks
from app.db import Ticket, get_session, init_db

log = logging.getLogger(__name__)
URGENT_WORDS = ("مرتين", "اتخصم", "اتسحب", "فلوس", "مكسور", "اتقفل")
Category = Literal["delivery", "payment", "product", "account"]


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    if not Path(config.MODEL_PATH).exists():
        ml.train()
    yield


app = FastAPI(title="Complaint Triage", lifespan=lifespan)


class TicketIn(BaseModel):
    text: str = Field(min_length=3, max_length=2000, examples=["الفلوس اتخصمت مرتين"])


class TicketPatch(BaseModel):
    category: Category


class TicketOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    text: str
    ml_category: str
    category: str
    confidence: float
    priority: str
    source: str
    status: str
    summary: str | None
    suggested_reply: str | None
    created_at: datetime


class RetrainMetrics(BaseModel):
    rows: int
    corrections: int
    cv_accuracy: float


class RetrainStatusOut(BaseModel):
    status: Literal["running", "succeeded", "failed"]
    result: RetrainMetrics | None = None
    reason: str | None = None


def find(ticket_id: int, session: Session) -> Ticket:
    ticket = session.get(Ticket, ticket_id)
    if ticket is None:
        raise HTTPException(404, "ticket not found")
    return ticket


def enqueue(queue, func, *args) -> str:
    try:
        return queue.enqueue(func, *args, job_timeout=600).id
    except Exception as error:
        log.exception("queue unavailable")
        raise HTTPException(503, "queue unavailable") from error


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/tickets", response_model=TicketOut, status_code=201)
def create_ticket(data: TicketIn, session: Session = Depends(get_session), queue=Depends(tasks.get_queue)):
    category, confidence = ml.predict(data.text)  # instant ML prediction
    ticket = Ticket(
        text=data.text,
        ml_category=category,
        category=category,
        confidence=round(confidence, 3),
        priority="high" if any(w in data.text for w in URGENT_WORDS) else "normal",
    )
    session.add(ticket)
    session.commit()
    try:
        enqueue(queue, tasks.analyze_ticket, ticket.id)  # the LLM runs in the background
    except HTTPException:
        ticket.status = "llm_failed"
        session.commit()
    return ticket


@app.get("/tickets", response_model=list[TicketOut])
def list_tickets(limit: int = 20, session: Session = Depends(get_session)):
    return session.scalars(select(Ticket).order_by(Ticket.id.desc()).limit(min(max(limit, 1), 100))).all()


@app.get("/tickets/{ticket_id}", response_model=TicketOut)
def get_ticket(ticket_id: int, session: Session = Depends(get_session)):
    return find(ticket_id, session)


@app.delete("/tickets/{ticket_id}", status_code=204)
def delete_ticket(ticket_id: int, session: Session = Depends(get_session)) -> Response:
    ticket = find(ticket_id, session)
    session.delete(ticket)
    session.commit()
    return Response(status_code=204)


@app.patch("/tickets/{ticket_id}", response_model=TicketOut)
def correct_ticket(ticket_id: int, patch: TicketPatch, session: Session = Depends(get_session)):
    ticket = find(ticket_id, session)
    ticket.category, ticket.source = patch.category, "human"
    session.commit()
    return ticket


@app.post("/tickets/{ticket_id}/retry", status_code=202)
def retry_ticket(ticket_id: int, session: Session = Depends(get_session), queue=Depends(tasks.get_queue)):
    ticket = find(ticket_id, session)
    job_id = enqueue(queue, tasks.analyze_ticket, ticket.id)
    ticket.status = "pending"
    session.commit()
    return {"job_id": job_id}


@app.post("/retrain", status_code=202)
def retrain(queue=Depends(tasks.get_queue)) -> dict[str, str]:
    return {"job_id": enqueue(queue, tasks.retrain)}


@app.get("/retrain/{job_id}", response_model=RetrainStatusOut)
def retrain_status(job_id: str, queue=Depends(tasks.get_queue)) -> RetrainStatusOut:
    try:
        job = Job.fetch(job_id, connection=queue.connection)
    except NoSuchJobError as error:
        raise HTTPException(404, "retrain job not found") from error

    job_status = job.get_status(refresh=True)
    job_status = getattr(job_status, "value", job_status)
    if job_status == "finished":
        return RetrainStatusOut(status="succeeded", result=job.result)
    if job_status in {"failed", "canceled", "stopped"}:
        details = [line.strip() for line in (job.exc_info or "").splitlines() if line.strip()]
        reason = details[-1][:240] if details else "Training job failed."
        return RetrainStatusOut(status="failed", reason=reason)
    return RetrainStatusOut(status="running")


app.mount("/", StaticFiles(directory=Path(__file__).parent / "static", html=True), name="dashboard")
