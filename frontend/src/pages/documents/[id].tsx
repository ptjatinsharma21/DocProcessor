import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/router";
import Link from "next/link";
import { Document } from "@/types";
import {
  getDocument,
  updateDocument,
  finalizeDocument,
  retryDocument,
  exportDocument,
} from "@/api/client";
import { ProgressBar } from "@/components/ProgressBar";
import { StatusBadge } from "@/components/StatusBadge";
import { useProgressStream } from "@/hooks/useProgressStream";

export default function DocumentDetail() {
  const { query } = useRouter();
  const id = query.id as string;

  const [doc, setDoc] = useState<Document | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [draftError, setDraftError] = useState("");
  const [saving, setSaving] = useState(false);

  const refresh = useCallback(async () => {
    if (!id) return;
    const res = await getDocument(id);
    setDoc(res.data);
    setDraft(JSON.stringify(res.data.extracted_data, null, 2));
  }, [id]);

  useEffect(() => { refresh(); }, [refresh]);

  // Live progress via SSE while the job is in-flight
  useProgressStream(
    doc?.status === "queued" || doc?.status === "processing" ? id : null,
    (event) => {
      setDoc((prev) =>
        prev
          ? {
              ...prev,
              progress: event.progress,
              current_stage: event.message,
              status:
                event.event === "job_completed"
                  ? "completed"
                  : event.event === "job_failed"
                  ? "failed"
                  : prev.status,
            }
          : prev
      );
      // Full refresh once job finishes to load extracted data
      if (event.event === "job_completed" || event.event === "job_failed") {
        refresh();
      }
    }
  );

  async function save() {
    setDraftError("");
    let parsed: object;
    try {
      parsed = JSON.parse(draft);
    } catch {
      setDraftError("Invalid JSON — please fix before saving.");
      return;
    }
    setSaving(true);
    try {
      const res = await updateDocument(id, parsed);
      setDoc(res.data);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  }

  async function finalize() {
    const res = await finalizeDocument(id);
    setDoc(res.data);
  }

  async function retry() {
    const res = await retryDocument(id);
    setDoc(res.data);
  }

  if (!doc) {
    return (
      <div className="max-w-3xl mx-auto px-6 py-8 text-gray-400">Loading…</div>
    );
  }

  const canEdit = doc.status === "completed" || doc.status === "finalized";
  const canFinalize = doc.status === "completed";
  const canExport = doc.status === "completed" || doc.status === "finalized";

  return (
    <div className="max-w-3xl mx-auto px-6 py-8">
      {/* Breadcrumb */}
      <Link href="/" className="text-sm text-blue-600 hover:underline">
        ← Back to dashboard
      </Link>

      {/* Header */}
      <div className="mt-4 mb-6">
        <div className="flex items-start justify-between gap-4">
          <h1 className="text-xl font-bold text-gray-900 break-all">{doc.filename}</h1>
          <StatusBadge status={doc.status} />
        </div>
        <p className="text-gray-400 text-sm mt-1">
          {doc.file_type} · {(doc.file_size / 1024).toFixed(1)} KB ·{" "}
          Uploaded {new Date(doc.created_at).toLocaleString()}
          {doc.finalized_at && (
            <> · Finalized {new Date(doc.finalized_at).toLocaleString()}</>
          )}
          {doc.retry_count > 0 && (
            <> · {doc.retry_count} retry attempt{doc.retry_count > 1 ? "s" : ""}</>
          )}
        </p>
      </div>

      {/* Progress */}
      <div className="bg-white border border-gray-200 rounded-xl p-4 mb-6">
        <div className="flex justify-between text-sm mb-2">
          <span className="text-gray-600 font-medium">
            {doc.current_stage ?? "Waiting…"}
          </span>
          <span className="text-gray-400">{doc.progress}%</span>
        </div>
        <ProgressBar status={doc.status} progress={doc.progress} />

        {/* Stage timeline */}
        <div className="mt-4 grid grid-cols-4 gap-1 text-center text-xs text-gray-400">
          {[
            ["Queued", 0],
            ["Parsing", 20],
            ["Extracting", 60],
            ["Complete", 100],
          ].map(([label, threshold]) => (
            <div
              key={label}
              className={doc.progress >= (threshold as number) ? "text-blue-600 font-medium" : ""}
            >
              {label}
            </div>
          ))}
        </div>
      </div>

      {/* Error */}
      {doc.error_message && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 mb-6 text-sm text-red-700 flex justify-between items-start gap-4">
          <div>
            <p className="font-medium mb-1">Processing failed</p>
            <p className="font-mono text-xs">{doc.error_message}</p>
          </div>
          <button
            onClick={retry}
            className="shrink-0 bg-red-600 text-white text-xs px-3 py-1.5 rounded-lg hover:bg-red-700"
          >
            Retry
          </button>
        </div>
      )}

      {/* Extracted data */}
      {doc.extracted_data && (
        <div className="bg-white border border-gray-200 rounded-xl p-5 mb-6">
          <div className="flex justify-between items-center mb-4">
            <h2 className="font-semibold text-gray-900">Extracted data</h2>
            <div className="flex gap-2">
              {canEdit && !editing && (
                <button
                  onClick={() => setEditing(true)}
                  className="text-sm text-blue-600 hover:underline"
                >
                  Edit
                </button>
              )}
              {editing && (
                <>
                  <button
                    onClick={save}
                    disabled={saving}
                    className="text-sm text-green-600 hover:underline disabled:opacity-50"
                  >
                    {saving ? "Saving…" : "Save"}
                  </button>
                  <button
                    onClick={() => { setEditing(false); setDraftError(""); }}
                    className="text-sm text-gray-500 hover:underline"
                  >
                    Cancel
                  </button>
                </>
              )}
            </div>
          </div>

          {editing ? (
            <>
              <textarea
                className="w-full font-mono text-xs border border-gray-300 rounded-lg p-3 h-72 focus:outline-none focus:ring-2 focus:ring-blue-300 resize-y"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
              {draftError && (
                <p className="text-red-500 text-xs mt-1">{draftError}</p>
              )}
            </>
          ) : (
            <div className="space-y-2">
              {/* Pretty field display */}
              {Object.entries(doc.extracted_data).map(([key, value]) => (
                <div key={key} className="flex gap-3 text-sm">
                  <span className="text-gray-400 w-32 shrink-0 font-mono text-xs pt-0.5">
                    {key}
                  </span>
                  <span className="text-gray-800 break-all">
                    {Array.isArray(value)
                      ? (value as string[]).join(", ")
                      : typeof value === "object" && value !== null
                      ? <pre className="text-xs text-gray-600">{JSON.stringify(value, null, 2)}</pre>
                      : String(value)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Action bar */}
      <div className="flex gap-3 flex-wrap">
        {canFinalize && (
          <button
            onClick={finalize}
            className="bg-purple-600 text-white px-5 py-2 rounded-lg text-sm font-medium hover:bg-purple-700 transition-colors"
          >
            Finalize
          </button>
        )}
        {canExport && (
          <>
            <button
              onClick={() => exportDocument(id, "json")}
              className="border border-gray-300 px-4 py-2 rounded-lg text-sm hover:bg-gray-50 transition-colors"
            >
              Export JSON
            </button>
            <button
              onClick={() => exportDocument(id, "csv")}
              className="border border-gray-300 px-4 py-2 rounded-lg text-sm hover:bg-gray-50 transition-colors"
            >
              Export CSV
            </button>
          </>
        )}
        {doc.status === "failed" && (
          <button
            onClick={retry}
            className="bg-orange-500 text-white px-5 py-2 rounded-lg text-sm font-medium hover:bg-orange-600 transition-colors"
          >
            Retry job
          </button>
        )}
      </div>
    </div>
  );
}
