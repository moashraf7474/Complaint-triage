"""Background jobs executed by the worker."""
import logging

from redis import Redis
from rq import Queue
from sqlalchemy import select

from app import config, llm, ml
from app.db import SessionLocal, Ticket

log = logging.getLogger(__name__)


def get_queue() -> Queue:
    return Queue("default", connection=Redis.from_url(config.REDIS_URL))


def analyze_ticket(ticket_id: int) -> None:
    with SessionLocal() as session:
        ticket = session.get(Ticket, ticket_id)
        if ticket is None:
            return
        try:
            result = llm.analyze(ticket.text)
        except Exception:
            log.exception("LLM failed for ticket %s", ticket_id)
            ticket.status = "llm_failed"
            session.commit()
            return
        session.refresh(ticket)  # a human may have corrected it while the LLM was running
        ticket.summary = result.summary
        ticket.suggested_reply = result.suggested_reply
        if ticket.source != "human" and ticket.confidence < config.CONFIDENCE_THRESHOLD:
            ticket.category, ticket.source = result.category, "llm"
        ticket.status = "done"
        session.commit()


def retrain() -> dict[str, float]:
    with SessionLocal() as session:
        query = select(Ticket.text, Ticket.category).where(Ticket.source == "human")
        corrections = [(text, category) for text, category in session.execute(query)]
    metrics = ml.train(corrections)
    if config.MLFLOW_TRACKING_URI:
        try:
            import mlflow

            mlflow.set_tracking_uri(config.MLFLOW_TRACKING_URI)
            mlflow.set_experiment("complaint-triage")
            with mlflow.start_run():
                mlflow.log_params({"model": "tfidf+logreg", "rows": metrics["rows"]})
                mlflow.log_metrics(metrics)
                mlflow.log_artifact(config.MODEL_PATH)
        except Exception:
            log.exception("MLflow logging failed")
    return metrics
