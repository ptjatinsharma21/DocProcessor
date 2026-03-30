# DocProcessor

A production-style async document processing system.

## Architecture

```
Browser (Next.js)
    │  HTTP + Server-Sent Events
    ▼
FastAPI backend
    │  SQLAlchemy (asyncpg)           Redis Pub/Sub ◄──── Celery worker
    ▼                                     │                    │
PostgreSQL                        SSE progress stream    Processing pipeline
(metadata + results)              to browser             (parse → extract → store)
```

**Key design decisions:**

- Documents are **never processed inside the request handler**. Upload saves the file and dispatches a Celery task immediately.
- Workers publish fine-grained **Redis Pub/Sub events** at each pipeline stage.
- FastAPI subscribes and forwards them as **Server-Sent Events** to the browser.
- `task_acks_late=True` on Celery means tasks are only acknowledged after success — a crashed worker causes automatic re-delivery (idempotent retry).
- Two separate SQLAlchemy engines: `asyncpg` for FastAPI, `psycopg2` for Celery workers.

## Run with Docker (recommended)

```bash
docker compose up --build
```

- Frontend: http://localhost:3000
- API: http://localhost:8000
- API docs: http://localhost:8000/docs

## Run locally

**Prerequisites:** Python 3.12+, Node 20+, PostgreSQL, Redis running locally.

```bash
# Backend
cd backend
cp .env.example .env          # edit DB/Redis URLs if needed
pip install -r requirements.txt
uvicorn main:app --reload &

# Worker (separate terminal)
celery -A app.workers.celery_app worker --loglevel=info

# Frontend
cd frontend
npm install
npm run dev
```

## API surface

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/documents/upload` | Upload one or more files |
| GET | `/api/documents` | List with search, filter, sort, pagination |
| GET | `/api/documents/{id}` | Document detail |
| GET | `/api/documents/{id}/progress` | SSE progress stream |
| PATCH | `/api/documents/{id}` | Update extracted data |
| POST | `/api/documents/{id}/finalize` | Finalize reviewed document |
| POST | `/api/documents/{id}/retry` | Retry a failed job |
| GET | `/api/documents/{id}/export/json` | Export as JSON |
| GET | `/api/documents/{id}/export/csv` | Export as CSV |

## Processing pipeline stages

```
job_started (5%)
  → document_parsing_started (20%)
  → document_parsing_completed (45%)
  → field_extraction_started (60%)
  → field_extraction_completed (85%)
  → job_completed (100%)   OR   job_failed
```

## Assumptions & tradeoffs

- **SSE over WebSockets**: SSE is simpler for a one-directional progress stream and requires no extra library on the client.
- **Simulated parsing**: `_parse_file()` reads plain text files and mocks others. Swap in `pdfplumber` / `python-docx` for real extraction.
- **Local file storage**: Files are stored on disk. The abstraction in `tasks.py` makes swapping to S3/GCS straightforward.
- **No auth**: Authentication is out of scope per the assignment brief but straightforward to add with `fastapi-users`.

## Notes

AI tools were used to assist with scaffolding and boilerplate.
