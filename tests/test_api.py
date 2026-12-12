import pytest
from fastapi.testclient import TestClient

from app import llm, ml, tasks
from app.main import Job, app


class InlineQueue:
    """Runs jobs immediately, without Redis."""

    connection = None

    def enqueue(self, func, *args, **kwargs):
        func(*args)
        return type("Job", (), {"id": "test"})()


class FakeRetrainJob:
    def __init__(self, status, result=None, exc_info=None):
        self.status = status
        self.result = result
        self.exc_info = exc_info

    def get_status(self, refresh=True):
        return self.status


@pytest.fixture
def client(monkeypatch):
    fake = llm.Analysis(category="product", summary="ملخص", suggested_reply="رد")
    monkeypatch.setattr(llm, "analyze", lambda text: fake)
    app.dependency_overrides[tasks.get_queue] = InlineQueue
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def create(client, text):
    ticket_id = client.post("/tickets", json={"text": text}).json()["id"]
    return client.get(f"/tickets/{ticket_id}").json()


def test_confident_ml_keeps_category_and_gets_reply(client):
    ticket = create(client, "الفلوس اتخصمت مرتين")
    assert (ticket["category"], ticket["source"], ticket["priority"]) == ("payment", "ml", "high")
    assert ticket["suggested_reply"] == "رد"


def test_low_confidence_uses_llm(client):
    ticket = create(client, "التيشيرت طلع مقطوع")
    assert (ticket["category"], ticket["source"]) == ("product", "llm")


def test_llm_failure_keeps_ml_result(client, monkeypatch):
    def boom(text):
        raise RuntimeError("ollama down")

    monkeypatch.setattr(llm, "analyze", boom)
    ticket = create(client, "المندوب مجاش")
    assert (ticket["status"], ticket["category"]) == ("llm_failed", "delivery")


def test_correction_and_retrain(client):
    ticket = create(client, "التيشيرت طلع مقطوع")
    patched = client.patch(f"/tickets/{ticket['id']}", json={"category": "product"}).json()
    assert patched["source"] == "human"
    assert client.post("/retrain").status_code == 202
    assert create(client, "التيشيرت طلع مقطوع")["ml_category"] == "product"


def test_validation_and_404(client):
    assert client.post("/tickets", json={"text": "a"}).status_code == 422
    assert client.get("/tickets/999999").status_code == 404


def test_delete_ticket(client):
    ticket = create(client, "التيشيرت طلع مقطوع")

    response = client.delete(f"/tickets/{ticket['id']}")

    assert response.status_code == 204
    assert response.content == b""
    assert client.get(f"/tickets/{ticket['id']}").status_code == 404
    assert client.delete(f"/tickets/{ticket['id']}").status_code == 404


def test_deleting_human_correction_removes_it_from_future_training(client, monkeypatch):
    ticket_text = "العلبة وصلت مفتوحة وفيها قطعة ناقصة جدا"
    ticket = create(client, ticket_text)
    client.patch(f"/tickets/{ticket['id']}", json={"category": "product"})
    corrections_seen = []

    def fake_train(corrections):
        corrections_seen.extend(corrections)
        return {"rows": 600, "corrections": len(corrections), "cv_accuracy": 0.5}

    monkeypatch.setattr(ml, "train", fake_train)
    assert client.delete(f"/tickets/{ticket['id']}").status_code == 204

    assert client.post("/retrain").status_code == 202
    assert (ticket_text, "product") not in corrections_seen


def test_retrain_status_returns_metrics(client, monkeypatch):
    job = FakeRetrainJob(
        "finished",
        result={"rows": 605, "corrections": 1, "cv_accuracy": 0.52},
    )
    monkeypatch.setattr(Job, "fetch", classmethod(lambda cls, job_id, connection=None: job))

    response = client.get("/retrain/test")

    assert response.status_code == 200
    assert response.json() == {
        "status": "succeeded",
        "result": {"rows": 605, "corrections": 1, "cv_accuracy": 0.52},
        "reason": None,
    }


def test_retrain_status_reports_running_and_failure(client, monkeypatch):
    job = FakeRetrainJob("started")
    monkeypatch.setattr(Job, "fetch", classmethod(lambda cls, job_id, connection=None: job))
    assert client.get("/retrain/test").json()["status"] == "running"

    job.status = "failed"
    job.exc_info = "Traceback (most recent call last):\nRuntimeError: training failed"
    assert client.get("/retrain/test").json() == {
        "status": "failed",
        "result": None,
        "reason": "RuntimeError: training failed",
    }


def test_dashboard_and_docs_are_available(client):
    dashboard = client.get("/")
    assert dashboard.status_code == 200
    assert "text/html" in dashboard.headers["content-type"]
    assert client.get("/docs").status_code == 200
