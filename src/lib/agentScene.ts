// Terapkan hasil job Agen Studio ke scene baru — dipakai endpoint
// POST /api/agent/apply (tombol "Buka di Studio" di /baru).
// Scene sumber (panggung + layer aktor) diduplikasi, lalu dialogue +
// subtitle + timesheet hasil agen diterapkan — jalur yang sama seperti
// applyTimesheet/applyAgentPlan di studio, bukan jalur paralel baru.
// Audio sumber dibersihkan (milik naskah lama, bukan naskah agen).
import { buildPosesMap, type Scene } from "@/lib/scene";
import { buildJobTimesheet } from "@/lib/agents/timesheet";
import type { AgentJob } from "@/lib/agents/types";

export function sceneFromAgentJob(job: AgentJob, source: Scene, name: string): Scene {
  const full = buildJobTimesheet(job.dialogue);
  const scene: Scene = {
    ...structuredClone(source),
    name,
    audio: undefined,
    layers: structuredClone(source.layers),
    timesheet: full.frames,
    subtitles: full.subtitles,
    dialogue: job.dialogue,
    frames: full.frames.length,
    duration: full.duration,
  };
  const posesMap = buildPosesMap(scene.layers, job.dialogue);
  if (Object.keys(posesMap).length > 0) scene.poses = posesMap;
  return scene;
}
