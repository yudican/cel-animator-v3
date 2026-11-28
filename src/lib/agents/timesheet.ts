// Agen Timesheet — langkah kelima orkestrator.
// Tugas: susun hasil (pose + in-between + on-twos + mulut dari suara)
// ke timesheet. TIDAK menulis ulang logika: memakai buildTimesheetFrames
// yang sudah ada (deterministik — pose per segmen, in-between 4 frame,
// on-twos via heldFrame). Hanya orkestrasi + ringkasan.
import { buildTimesheetFrames } from "@/lib/openai";
import type { DialogueSegment, TimesheetFrame } from "@/lib/scene";

export interface TimesheetSummary {
  frames: number;
  duration: number;
  /** Jumlah pergantian pose antar segmen dialog. */
  poseChanges: number;
  /** Jumlah frame yang berada di jendela in-between. */
  ibWindows: number;
}

/** Timesheet LENGKAP hasil agen (frame + subtitle) — dipakai endpoint
 *  /api/agent/apply ("Buka di Studio") untuk membangun scene baru.
 *  Dibangun ulang secara deterministik dari dialogue yang tersimpan di
 *  job, jadi tidak perlu disimpan per frame di riwayat job. */
export interface JobTimesheet {
  frames: TimesheetFrame[];
  subtitles: { start: number; end: number; text: string }[];
  duration: number;
  summary: TimesheetSummary;
}

/** Pecah satu segmen dialog jadi subtitle <=55 karakter (aturan yang
 *  sama dengan prompt timesheet LLM), timing dibagi proporsional jumlah
 *  karakter antar potongan. */
export function splitSubtitles(
  dialogue: DialogueSegment[],
  maxLen = 55,
): { start: number; end: number; text: string }[] {
  const out: { start: number; end: number; text: string }[] = [];
  for (const d of dialogue) {
    const words = d.text.split(/\s+/).filter(Boolean);
    const chunks: string[] = [];
    let cur = "";
    for (const w of words) {
      const next = cur ? `${cur} ${w}` : w;
      if (next.length > maxLen && cur) {
        chunks.push(cur);
        cur = w;
      } else {
        cur = next;
      }
    }
    if (cur) chunks.push(cur);
    const total = chunks.reduce((s, c) => s + c.length, 0) || 1;
    let t = d.start;
    for (const c of chunks) {
      const span = ((d.end - d.start) * c.length) / total;
      out.push({
        start: Math.round(t * 1000) / 1000,
        end: Math.round((t + span) * 1000) / 1000,
        text: c,
      });
      t += span;
    }
  }
  return out;
}

export function buildJobTimesheet(dialogue: DialogueSegment[]): JobTimesheet {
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
    frames,
    subtitles: splitSubtitles(dialogue),
    duration,
    summary: { frames: frames.length, duration, poseChanges, ibWindows },
  };
}

export function buildAgentTimesheet(dialogue: DialogueSegment[]): {
  frames: number;
  duration: number;
  summary: TimesheetSummary;
} {
  const full = buildJobTimesheet(dialogue);
  return {
    frames: full.frames.length,
    duration: full.duration,
    summary: full.summary,
  };
}
