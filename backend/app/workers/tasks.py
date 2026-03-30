import json
import time

import redis
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.core.config import settings
from app.models.document import Document, JobStatus
from app.workers.celery_app import celery_app

# ---------------- DB + Redis Setup ---------------- #

_sync_engine = create_engine(settings.SYNC_DATABASE_URL)
_SyncSession = sessionmaker(bind=_sync_engine)

_redis = redis.from_url(settings.REDIS_URL, decode_responses=True)

CHANNEL = "doc_progress:{doc_id}"


# ---------------- Helper Functions ---------------- #

def _publish(doc_id: str, event: str, progress: int, message: str = "") -> None:
    """Publish progress event to Redis Pub/Sub"""
    payload = json.dumps({
        "event": event,
        "progress": progress,
        "message": message,
        "doc_id": doc_id
    })
    _redis.publish(CHANNEL.format(doc_id=doc_id), payload)


def _update(session, doc_id: str, **kwargs) -> Document:
    """Update document safely"""
    doc = session.get(Document, doc_id)
    if not doc:
        return None

    for k, v in kwargs.items():
        setattr(doc, k, v)

    session.commit()
    session.refresh(doc)
    return doc


# ---------------- Celery Task ---------------- #

@celery_app.task(bind=True, max_retries=3, default_retry_delay=10)
def process_document(self, doc_id: str) -> None:
    session = _SyncSession()

    try:
        # ---------- Stage 1: Job Started ----------
        _update(session, doc_id,
                status=JobStatus.processing,
                progress=5,
                current_stage="job_started")
        _publish(doc_id, "job_started", 5, "Job started")
        time.sleep(0.5)

        # ---------- Stage 2: Parsing ----------
        _update(session, doc_id, progress=20, current_stage="document_parsing_started")
        _publish(doc_id, "document_parsing_started", 20, "Parsing document...")
        time.sleep(1)

        doc = session.get(Document, doc_id)
        parsed_text = _parse_file(doc.file_path, doc.file_type)

        _update(session, doc_id, progress=45, current_stage="document_parsing_completed")
        _publish(doc_id, "document_parsing_completed", 45, "Parsing complete")
        time.sleep(0.5)

        # ---------- Stage 3: Extraction ----------
        _update(session, doc_id, progress=60, current_stage="field_extraction_started")
        _publish(doc_id, "field_extraction_started", 60, "Extracting fields...")
        time.sleep(1)

        extracted = _extract_fields(
            parsed_text, doc.filename, doc.file_type, doc.file_size
        )

        _update(session, doc_id, progress=85, current_stage="field_extraction_completed")
        _publish(doc_id, "field_extraction_completed", 85, "Fields extracted")
        time.sleep(0.5)

        # ---------- Stage 4: Completed ----------
        _update(
            session,
            doc_id,
            progress=100,
            status=JobStatus.completed,
            current_stage="job_completed",
            extracted_data=extracted,
        )
        _publish(doc_id, "job_completed", 100, "Processing complete")

    except Exception as exc:
        _update(
            session,
            doc_id,
            status=JobStatus.failed,
            current_stage="job_failed",
            error_message=str(exc),
        )
        _publish(doc_id, "job_failed", 0, str(exc))
        raise self.retry(exc=exc)

    finally:
        session.close()


# ---------------- Processing Logic ---------------- #

def _parse_file(path: str, file_type: str) -> str:
    try:
        if file_type in ("text/plain", "text/csv", "application/json"):
            with open(path, "r", errors="ignore") as f:
                return f.read(10000)
        return f"[Simulated content for {path}]"
    except Exception:
        return "[Could not read file]"


def _extract_fields(text: str, filename: str, file_type: str, size: int) -> dict:
    words = text.lower().split()
    freq = {}

    for w in words:
        w = w.strip(".,!?;:()'\"")
        if len(w) > 4:
            freq[w] = freq.get(w, 0) + 1

    keywords = sorted(freq, key=lambda k: freq[k], reverse=True)[:8]

    return {
        "title": filename.rsplit(".", 1)[0].replace("_", " ").replace("-", " ").title(),
        "category": _guess_category(filename),
        "summary": (text[:300] + "...") if len(text) > 300 else text,
        "keywords": keywords,
        "word_count": len(words),
        "file_metadata": {
            "filename": filename,
            "type": file_type,
            "size_bytes": size,
        },
    }


def _guess_category(filename: str) -> str:
    name = filename.lower()

    if any(x in name for x in ("invoice", "receipt", "bill")):
        return "Finance"
    if any(x in name for x in ("report", "analysis", "summary")):
        return "Report"
    if any(x in name for x in ("contract", "agreement")):
        return "Legal"
    if any(x in name for x in ("resume", "cv")):
        return "HR"

    return "General"