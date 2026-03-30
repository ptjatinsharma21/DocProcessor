export type JobStatus =
  | "queued"
  | "processing"
  | "completed"
  | "failed"
  | "finalized";

export interface Document {
  id: string;
  filename: string;
  file_type: string;
  file_size: number;
  status: JobStatus;
  progress: number;
  current_stage: string | null;
  extracted_data: Record<string, unknown> | null;
  error_message: string | null;
  retry_count: number;
  created_at: string;
  updated_at: string;
  finalized_at: string | null;
}

export interface ProgressEvent {
  event: string;
  progress: number;
  message: string;
  doc_id: string;
}
