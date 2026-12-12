# Complaint Triage

An AI-powered complaint triage system that quickly categorizes customer complaints written in Egyptian Arabic. It uses ML for immediate classification and an LLM (Groq) to generate summaries and suggested replies. Everything can run locally with free tiers and a free Groq API key.

## Requirements

- Docker Desktop (free for personal use) or Docker Engine on Linux
- A free API key from https://console.groq.com/keys
- An active internet connection

## Running the Project

Copy `.env.example` to `.env`, then add your API key after `GROQ_API_KEY=`. Do not share or commit this key.

```bash
docker compose up --build
```

The first run downloads the required images and may take some time.

- API documentation: http://localhost:8000/docs
- Complaint dashboard: http://localhost:8000/
- MLflow: http://localhost:5000

## Try It

1. Send a `POST /tickets` request with text such as: `التيشيرت طلع مقطوع`
2. Wait briefly, then send `GET /tickets/{id}` to retrieve the `summary` and `suggested_reply`.
3. Correct a classification with `PATCH /tickets/{id}`.
4. Start retraining with `POST /retrain`. Use `GET /retrain/{job_id}` with the returned job ID to check the status and result.

Retraining learns from human corrections and affects newly submitted complaints only. Existing complaints are not changed.

## How It Works

```text
client -> FastAPI (ML) -> Postgres
                  |-> Redis -> worker -> Groq (LLM) / retrain -> MLflow
```

- If ML confidence is below `0.6`, the LLM classification is used.
- Human corrections take precedence over both the ML and LLM classifications.

## Files

| File | Purpose |
|---|---|
| `app/main.py` | API endpoints |
| `app/ml.py` | Training and prediction |
| `app/llm.py` | Groq integration |
| `app/tasks.py` | Worker tasks |
| `app/db.py` | Complaint database table |
| `app/data.py` | Training data |

## Commands

```bash
docker compose run --rm --no-deps api python -m pytest   # Run tests
docker compose logs -f worker                            # Follow worker logs
docker compose down                                      # Stop the project
docker compose down -v                                   # Stop and remove all data
```

## Important Notes

- Complaint text is sent to Groq, so do not submit real sensitive or personal data.
- Groq's free tier has request limits.
- The training data is synthetic and small. Accuracy for new sentences is approximately 46%.
- Add realistic, diverse data to `app/data.py` to improve accuracy.
- There is no login system, so keep the project running locally and do not expose these ports to the internet.
- After editing `app/data.py`, rebuild the services and call `POST /retrain`.
