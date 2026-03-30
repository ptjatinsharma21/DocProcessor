import { useEffect } from "react";
import { ProgressEvent } from "@/types";

export function useProgressStream(
  docId: string | null,
  onEvent: (data: ProgressEvent) => void
) {
  useEffect(() => {
    if (!docId) return;

    const es = new EventSource(
      `http://localhost:8000/api/documents/${docId}/progress`
    );

    es.onmessage = (e: MessageEvent) => {
      const data: ProgressEvent = JSON.parse(e.data);
      onEvent(data);
      if (data.event === "job_completed" || data.event === "job_failed") {
        es.close();
      }
    };

    es.onerror = () => es.close();

    return () => es.close();
  }, [docId]);
}
