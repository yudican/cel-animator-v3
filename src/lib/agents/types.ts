// Tipe bersama sistem Agen Studio (orkestrator + 5 agen).
// Agen: perencana pose → penjaga karakter → generator → penilai → timesheet.
// Prinsip (SapaCode): kualitas ditentukan orkestrator + verification gate
// + retry ber-feedback — bukan besarnya model.
import type { DialogueSegment } from "@/lib/scene";
import type { PoseId } from "@/lib/poses";

export type AgentId = "perencana" | "penjaga" | "generator" | "penilai" | "timesheet";

export type StepStatus = "waiting" | "running" | "done" | "failed" | "skipped";

export interface AgentStep {
  agent: AgentId;
  label: string;
  status: StepStatus;
  detail: string;
  started_at?: string;
  finished_at?: string;
}

/** Satu kebutuhan pose dari satu segmen dialog (hasil Perencana). */
export interface PoseNeed {
  character: string;
  pose: PoseId;
  poseLabel: string;
  segmentIndex: number;
  trigger: string;
  /** "aturan" = kata kunci cocok; "llm" = penengah gpt-4.1; "aturan-default" = jatuh ke key (LLM dilewati). */
  method: "aturan" | "llm" | "aturan-default";
  libraryKey: string;
  status: "reuse" | "missing";
  file?: string;
}

export type PoseItemStatus =
  | "reuse"
  | "queued"
  | "generating"
  | "review"
  | "generated"
  | "failed"
  | "skipped";

export interface PoseReview {
  passed: boolean | null;
  /** "lolos" | "gagal" | "dilewati" (visual dilewati = tanpa key). */
  visual: "lolos" | "gagal" | "dilewati";
  score: number | null;
  reason: string;
  warnings: string[];
}

/** Satu pose dalam antrean generate (hasil Perencana + Penjaga). */
export interface PoseJobItem {
  key: string;
  character: string;
  pose: PoseId;
  poseLabel: string;
  prompt: string;
  /** Gambar dasar tokoh untuk mode edit (null = tidak ada, pakai text-to-image). */
  baseFile: string | null;
  status: PoseItemStatus;
  file: string | null;
  reused: boolean;
  retries: number;
  review: PoseReview | null;
  error?: string;
}

export interface AgentJobSummary {
  reuse: number;
  generated: number;
  failed: number;
  skipped: number;
  retries: number;
}

export interface AgentJob {
  job_id: string;
  status: "running" | "done" | "failed";
  /** Judul episode/scene baru yang dibuat (label job saja — tidak menimpa scene yang sudah ada). */
  title: string;
  /** Arahan tambahan pengguna untuk agen (diteruskan ke Perencana + Penjaga Karakter). */
  prompt: string;
  script: string;
  dry_run: boolean;
  created_at: string;
  finished_at?: string;
  steps: AgentStep[];
  dialogue: DialogueSegment[];
  needs: PoseNeed[];
  queue: PoseJobItem[];
  timesheet: { frames: number; duration: number; poseChanges: number; ibWindows: number } | null;
  summary: AgentJobSummary;
  error?: string;
}

export const AGENT_LABELS: Record<AgentId, string> = {
  perencana: "Perencana Pose",
  penjaga: "Penjaga Karakter",
  generator: "Generator",
  penilai: "Penilai (QA)",
  timesheet: "Timesheet",
};

export function newAgentJob(job_id: string, script: string, dry_run: boolean, title = "", prompt = ""): AgentJob {
  const agents: AgentId[] = ["perencana", "penjaga", "generator", "penilai", "timesheet"];
  return {
    job_id,
    status: "running",
    title,
    prompt,
    script,
    dry_run,
    created_at: new Date().toISOString(),
    steps: agents.map((a) => ({ agent: a, label: AGENT_LABELS[a], status: "waiting" as StepStatus, detail: "" })),
    dialogue: [],
    needs: [],
    queue: [],
    timesheet: null,
    summary: { reuse: 0, generated: 0, failed: 0, skipped: 0, retries: 0 },
  };
}
