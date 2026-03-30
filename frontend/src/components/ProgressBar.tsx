import { JobStatus } from "@/types";

const BAR_COLOR: Record<JobStatus, string> = {
  queued: "bg-gray-400",
  processing: "bg-blue-500",
  completed: "bg-green-500",
  failed: "bg-red-500",
  finalized: "bg-purple-500",
};

interface Props {
  status: JobStatus;
  progress: number;
}

export function ProgressBar({ status, progress }: Props) {
  return (
    <div className="w-full bg-gray-200 rounded-full h-1.5">
      <div
        className={`${BAR_COLOR[status]} h-1.5 rounded-full transition-all duration-500`}
        style={{ width: `${progress}%` }}
      />
    </div>
  );
}
