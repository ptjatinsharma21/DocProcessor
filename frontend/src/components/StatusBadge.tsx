import { JobStatus } from "@/types";

const BADGE: Record<JobStatus, string> = {
  queued: "bg-gray-100 text-gray-600",
  processing: "bg-blue-100 text-blue-700",
  completed: "bg-green-100 text-green-700",
  failed: "bg-red-100 text-red-700",
  finalized: "bg-purple-100 text-purple-700",
};

export function StatusBadge({ status }: { status: JobStatus }) {
  return (
    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${BADGE[status]}`}>
      {status}
    </span>
  );
}
