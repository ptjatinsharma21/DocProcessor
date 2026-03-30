import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { Document, JobStatus } from "@/types";
import {
  listDocuments,
  uploadDocuments,
  retryDocument,
} from "@/api/client";
import { ProgressBar } from "@/components/ProgressBar";
import { StatusBadge } from "@/components/StatusBadge";

const STATUS_OPTIONS: Array<JobStatus | ""> = [
  "",
  "queued",
  "processing",
  "completed",
  "failed",
  "finalized",
];

export default function Dashboard() {
  const [docs, setDocs] = useState<Document[]>([]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<JobStatus | "">("");
  const [sortBy, setSortBy] = useState("created_at");
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const fetchDocs = useCallback(async () => {
    const params: Record<string, string> = { sort_by: sortBy };
    if (search) params.search = search;
    if (status) params.status = status;
    const res = await listDocuments(params);
    setDocs(res.data.items);
  }, [search, status, sortBy]);

  // Initial fetch + poll every 3 s while any job is active
  useEffect(() => {
    fetchDocs();
    const interval = setInterval(fetchDocs, 3000);
    return () => clearInterval(interval);
  }, [fetchDocs]);

  async function handleFiles(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    try {
      await uploadDocuments(Array.from(files));
      await fetchDocs();
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="max-w-5xl mx-auto px-6 py-8">
      {/* Header */}
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-900">Document Processor</h1>
        <p className="text-gray-500 text-sm mt-1">
          Upload documents for async processing, then review and export results.
        </p>
      </div>

      {/* Upload zone */}
      <div
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          handleFiles(e.dataTransfer.files);
        }}
        className={`border-2 border-dashed rounded-xl p-10 text-center cursor-pointer transition-colors mb-8
          ${dragOver ? "border-blue-400 bg-blue-50" : "border-gray-300 hover:border-gray-400 hover:bg-gray-50"}`}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => handleFiles(e.target.files)}
        />
        {uploading ? (
          <p className="text-blue-600 font-medium">Uploading…</p>
        ) : (
          <>
            <p className="text-gray-600 font-medium">Drop files here or click to upload</p>
            <p className="text-gray-400 text-sm mt-1">Any file type · multiple files supported</p>
          </>
        )}
      </div>

      {/* Filters */}
      <div className="flex gap-3 mb-4 flex-wrap">
        <input
          className="border border-gray-300 rounded-lg px-3 py-2 text-sm flex-1 min-w-[180px] focus:outline-none focus:ring-2 focus:ring-blue-300"
          placeholder="Search by filename…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none"
          value={status}
          onChange={(e) => setStatus(e.target.value as JobStatus | "")}
        >
          {STATUS_OPTIONS.map((s) => (
            <option key={s} value={s}>{s || "All statuses"}</option>
          ))}
        </select>
        <select
          className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
        >
          <option value="created_at">Newest first</option>
          <option value="filename">Name A–Z</option>
          <option value="status">By status</option>
          <option value="file_size">By size</option>
        </select>
      </div>

      {/* Table */}
      {docs.length === 0 ? (
        <div className="text-center py-16 text-gray-400">
          No documents yet — upload something above.
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="text-left px-4 py-3 text-gray-500 font-medium">File</th>
                <th className="text-left px-4 py-3 text-gray-500 font-medium">Status</th>
                <th className="text-left px-4 py-3 text-gray-500 font-medium w-44">Progress</th>
                <th className="text-left px-4 py-3 text-gray-500 font-medium">Uploaded</th>
                <th className="text-left px-4 py-3 text-gray-500 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {docs.map((doc) => (
                <tr key={doc.id} className="hover:bg-gray-50 transition-colors">
                  <td className="px-4 py-3">
                    <Link
                      href={`/documents/${doc.id}`}
                      className="font-medium text-blue-600 hover:underline"
                    >
                      {doc.filename}
                    </Link>
                    <div className="text-gray-400 text-xs mt-0.5">
                      {(doc.file_size / 1024).toFixed(1)} KB · {doc.file_type}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={doc.status} />
                  </td>
                  <td className="px-4 py-3">
                    <ProgressBar status={doc.status} progress={doc.progress} />
                    <div className="text-gray-400 text-xs mt-1 truncate max-w-[160px]">
                      {doc.current_stage ?? "—"}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-gray-500 text-xs">
                    {new Date(doc.created_at).toLocaleString()}
                  </td>
                  <td className="px-4 py-3 flex gap-2 items-center">
                    {doc.status === "failed" && (
                      <button
                        onClick={() => retryDocument(doc.id).then(fetchDocs)}
                        className="text-xs text-orange-600 hover:underline"
                      >
                        Retry
                      </button>
                    )}
                    <Link
                      href={`/documents/${doc.id}`}
                      className="text-xs text-blue-600 hover:underline"
                    >
                      View →
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
