import csv
import io
import json
import os

import aiofiles
import redis.asyncio as aioredis
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import JSONResponse, StreamingResponse
from sqlalchemy import asc, desc, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from typing import Optional

from app.core.config import settings
from app.core.database import get_db
from app.models.document import Document, JobStatus
from app.schemas.document import DocumentOut, DocumentUpdate
from app.workers.tasks import process_document

router = APIRouter(prefix="/api/documents", tags=["documents"])


# ── Upload ──────────────────────────────────────────────────────────────────

@router.post("/upload", response_model=list[DocumentOut])
async def upload_documents(
    files: list[UploadFile] = File(...),
    db: AsyncSession = Depends(get_db),
):
    os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
    results = []

    for file in files:
        dest = os.path.join(settings.UPLOAD_DIR, file.filename)
        async with aiofiles.open(dest, "wb") as f:
            await f.write(await file.read())

        doc = Document(
            filename=file.filename,
            file_path=dest,
            file_type=file.content_type or "application/octet-stream",
            file_size=os.path.getsize(dest),
        )
        db.add(doc)
        await db.flush()  # populate id before committing

        task = process_document.delay(doc.id)
        doc.celery_task_id = task.id

        await db.commit()
        await db.refresh(doc)
        results.append(doc)

    return results


# ── List ─────────────────────────────────────────────────────────────────────

@router.get("", response_model=dict)
async def list_documents(
    search: Optional[str] = Query(None),
    status: Optional[JobStatus] = Query(None),
    sort_by: str = Query("created_at"),
    sort_dir: str = Query("desc"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
):
    q = select(Document)

    if search:
        q = q.where(or_(Document.filename.ilike(f"%{search}%")))
    if status:
        q = q.where(Document.status == status)

    sort_col = getattr(Document, sort_by, Document.created_at)
    q = q.order_by(desc(sort_col) if sort_dir == "desc" else asc(sort_col))
    q = q.offset((page - 1) * page_size).limit(page_size)

    rows = (await db.execute(q)).scalars().all()
    return {"items": [DocumentOut.model_validate(d) for d in rows], "page": page}


# ── Detail ───────────────────────────────────────────────────────────────────

@router.get("/{doc_id}", response_model=DocumentOut)
async def get_document(doc_id: str, db: AsyncSession = Depends(get_db)):
    doc = await db.get(Document, doc_id)
    if not doc:
        raise HTTPException(404, "Document not found")
    return doc


# ── SSE progress stream ───────────────────────────────────────────────────────

@router.get("/{doc_id}/progress")
async def stream_progress(doc_id: str):
    """Server-Sent Events backed by Redis Pub/Sub."""

    async def generator():
        r = aioredis.from_url(settings.REDIS_URL)
        pubsub = r.pubsub()
        await pubsub.subscribe(f"doc_progress:{doc_id}")
        try:
            async for message in pubsub.listen():
                if message["type"] != "message":
                    continue
                raw = message["data"]
                text = raw.decode() if isinstance(raw, bytes) else raw
                yield f"data: {text}\n\n"
                data = json.loads(text)
                if data["event"] in ("job_completed", "job_failed"):
                    break
        finally:
            await pubsub.unsubscribe(f"doc_progress:{doc_id}")
            await r.aclose()

    return StreamingResponse(
        generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


# ── Update extracted data ─────────────────────────────────────────────────────

@router.patch("/{doc_id}", response_model=DocumentOut)
async def update_document(
    doc_id: str,
    body: DocumentUpdate,
    db: AsyncSession = Depends(get_db),
):
    doc = await db.get(Document, doc_id)
    if not doc:
        raise HTTPException(404)
    doc.extracted_data = body.extracted_data
    await db.commit()
    await db.refresh(doc)
    return doc


# ── Finalize ──────────────────────────────────────────────────────────────────

@router.post("/{doc_id}/finalize", response_model=DocumentOut)
async def finalize_document(doc_id: str, db: AsyncSession = Depends(get_db)):
    from datetime import datetime

    doc = await db.get(Document, doc_id)
    if not doc:
        raise HTTPException(404)
    if doc.status != JobStatus.completed:
        raise HTTPException(400, "Only completed documents can be finalized")
    doc.status = JobStatus.finalized
    doc.finalized_at = datetime.utcnow()
    await db.commit()
    await db.refresh(doc)
    return doc


# ── Retry ─────────────────────────────────────────────────────────────────────

@router.post("/{doc_id}/retry", response_model=DocumentOut)
async def retry_document(doc_id: str, db: AsyncSession = Depends(get_db)):
    doc = await db.get(Document, doc_id)
    if not doc:
        raise HTTPException(404)
    if doc.status != JobStatus.failed:
        raise HTTPException(400, "Only failed jobs can be retried")
    doc.status = JobStatus.queued
    doc.progress = 0
    doc.error_message = None
    doc.retry_count += 1
    task = process_document.delay(doc.id)
    doc.celery_task_id = task.id
    await db.commit()
    await db.refresh(doc)
    return doc


# ── Export ────────────────────────────────────────────────────────────────────

@router.get("/{doc_id}/export/{fmt}")
async def export_document(doc_id: str, fmt: str, db: AsyncSession = Depends(get_db)):
    doc = await db.get(Document, doc_id)
    if not doc or not doc.extracted_data:
        raise HTTPException(404, "No extracted data available")

    if fmt == "json":
        return JSONResponse(
            doc.extracted_data,
            headers={
                "Content-Disposition": f'attachment; filename="{doc.filename}.json"'
            },
        )

    if fmt == "csv":
        flat = _flatten(doc.extracted_data)
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(flat.keys())
        writer.writerow(flat.values())
        return StreamingResponse(
            iter([buf.getvalue()]),
            media_type="text/csv",
            headers={
                "Content-Disposition": f'attachment; filename="{doc.filename}.csv"'
            },
        )

    raise HTTPException(400, "Format must be 'json' or 'csv'")


def _flatten(d: dict, prefix: str = "") -> dict:
    out: dict = {}
    for k, v in d.items():
        key = f"{prefix}.{k}" if prefix else k
        if isinstance(v, dict):
            out.update(_flatten(v, key))
        elif isinstance(v, list):
            out[key] = ", ".join(str(x) for x in v)
        else:
            out[key] = v
    return out
