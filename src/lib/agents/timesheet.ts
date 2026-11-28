// Agen Timesheet — langkah kelima orkestrator.
// Tugas: susun hasil (pose + in-between + on-twos + mulut dari suara)
// ke timesheet. TIDAK menulis ulang logika: memakai buildTimesheetFrames
// yang sudah ada (deterministik — pose per segmen, in-between 4 frame,
// on-twos via heldFrame). Hanya orkestrasi + ringkasan.
import { buildTimesheetFrames } from "@/lib/openai";
import type { DialogueSegment } from "@/lib/scene";

export interface TimesheetSummary {
  frames: number;
  duration: number;
  /** Jumlah pergantian pose antar segmen dialog. */
  poseChanges: number;
  /** Jumlah frame yang berada di jendela in-between. */
  ibWindows: number;
}

export function buildAgentTimesheet(dialogue: DialogueSegment[]): {
  frames: number;
  duration: number;
  summary: TimesheetSummary;
} {
  const lastEnd = dialogue.length > 0 ? Math.max(...dialogue.map((d) => d.end)) : 0;
  const duration = Math.round((lastEnd + 0.3) * 1000) / 1000;
  const frames = buildTimesheetFrames(dialogue, duration);
  let poseChanges = 0;
  const lastPose: Record<string, string> = {};
  for (const d of dialogue) {
    const s = d.speaker.toLowerCase();
    if (s === "narator") continue;
    const pose = d.pose ?? "key";
    if (lastPose[s] !== undefined && lastPose[s] !== pose) poseChanges++;
    lastPose[s] = pose;
  }
  let ibWindows = 0;
  for (const f of frames) {
    if (f.ib && Object.keys(f.ib).length > 0) ibWindows++;
  }
  return {
    frames: frames.length,
    duration,
    summary: { frames: frames.length, duration, poseChanges, ibWindows },
  };
}
