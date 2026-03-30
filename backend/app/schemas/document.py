from pydantic import BaseModel
from typing import Optional
from datetime import datetime

from app.models.document import JobStatus


class DocumentOut(BaseModel):
    id: str
    filename: str
    file_type: str
    file_size: int
    status: JobStatus
    progress: int
    current_stage: Optional[str]
    extracted_data: Optional[dict]
    error_message: Optional[str]
    retry_count: int
    created_at: datetime
    updated_at: datetime
    finalized_at: Optional[datetime]

    model_config = {"from_attributes": True}


class DocumentUpdate(BaseModel):
    extracted_data: dict
