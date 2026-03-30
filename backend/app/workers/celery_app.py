from celery import Celery
from app.core.config import settings

celery_app = Celery(
    "docprocessor",
    broker=settings.REDIS_URL,
    backend=settings.REDIS_URL,
    include=["app.workers.tasks"],
)

celery_app.conf.update(
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    timezone="UTC",
    enable_utc=True,
    task_acks_late=True,            # only ack after success → safe retry
    task_reject_on_worker_lost=True,
    task_track_started=True,
)
