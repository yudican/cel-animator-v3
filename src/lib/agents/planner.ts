// Agen Perencana Pose — langkah pertama orkestrator.
// Input: naskah mentah ("NARATOR: ..." / "NAMA: ...").
// Tugas:
//   1. Pecah naskah jadi segmen dialog + timing (deterministik, ~2,5
//      kata/detik — estimasi yang sama dipakai prompt timesheet).
//   2. Tentukan pose tiap kalimat dari klasifikasi deterministik
//      (classifyPoseDetailed). Bila tidak yakin dan key tersedia, gpt-4.1
//      jadi penengah; bila key tidak ada, pose default "key" dicatat
//      sebagai "aturan-default" (bukan pura-pura yakin).
//   3. Cek library per kebutuhan pose (reuse vs missing).
//   4. Susun antrean pelengkap library: untuk tiap tokoh di naskah, semua
//      pose di kosakata yang masih missing di library — supaya cast
//      lengkap untuk scene berikutnya, bukan hanya naskah ini.
import { classifyPoseDetailed, POSE_LABELS, POSE_LIST, type PoseId } from "@/lib/poses";
import { classifyPoseLLM, openaiKeyConfigured } from "@/lib/openai";
import { libraryFileExists, lookupLibrary } from "@/lib/library";
import type { DialogueSegment } from "@/lib/scene";
import type { PoseJobItem, PoseNeed } from "@/lib/agents/types";

const WORDS_PER_SEC = 2.5;

/** Pecah naskah jadi segmen dialog + timing deterministik. Baris tanpa
 *  "SPEAKER:" dianggap lanjutan kalimat sebelumnya. */
export function parseScript(script: string): DialogueSegment[] {
  const out: DialogueSegment[] = [];
  let t = 0.3;
  for (const raw of script.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/^([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ '.-]{0,30}):\s*(.+)$/);
    if (m) {
      const speaker = m[1].trim().toLowerCase();
      const text = m[2].trim();
      const words = text.split(/\s+/).filter(Boolean).length;
      const dur = Math.max(0.6, words / WORDS_PER_SEC);
      out.push({ speaker, start: Math.round(t * 100) / 100, end: Math.round((t + dur) * 100) / 100, text });
      t += dur;
    } else if (out.length > 0) {
      const last = out[out.length - 1];
      const words = line.split(/\s+/).filter(Boolean).length;
      last.text = `${last.text} ${line}`;
      last.end = Math.round((last.end + Math.max(0.3, words / WORDS_PER_SEC)) * 100) / 100;
      t = last.end;
    }
  }
  return out;
}

/** Kunci library kanonis satu pose: c_<tokoh>_<pose>. */
export function poseLibraryKey(character: string, pose: PoseId): string {
  const c = character.toLowerCase().replace(/[^a-z0-9]+/g, "");
  return `c_${c}_${pose}`;
}

/** Status library satu pose: reuse bila entri ada, bukan missing, dan
 *  filenya masih ada; selain itu missing. */
export function poseLibraryStatus(
  character: string,
  pose: PoseId,
): { status: "reuse" | "missing"; file?: string } {
  const key = poseLibraryKey(character, pose);
  const hit = lookupLibrary(key);
  if (hit && !hit.missing && libraryFileExists(hit.file)) {
    return { status: "reuse", file: hit.file };
  }
  return { status: "missing" };
}

/** Rencanakan pose tiap segmen dialog. `allowLLM` = true hanya bila
 *  bukan dry-run dan key tersedia (diputuskan orkestrator). `extraPrompt`
 *  = arahan tambahan pengguna: bila LLM dipakai, disertakan dalam
 *  pesannya; bila hanya aturan, dicatat di detail langkah orkestrator. */
export async function planPoses(
  dialogue: DialogueSegment[],
  allowLLM: boolean,
  extraPrompt?: string,
): Promise<{ dialogue: DialogueSegment[]; needs: PoseNeed[] }> {
  const needs: PoseNeed[] = [];
  const planned: DialogueSegment[] = [];
  for (let i = 0; i < dialogue.length; i++) {
    const d = dialogue[i];
    if (d.speaker.toLowerCase() === "narator") {
      planned.push({ ...d });
      continue;
    }
    const detailed = classifyPoseDetailed(d.text);
    let pose = detailed.pose;
    let method: PoseNeed["method"] = detailed.confident ? "aturan" : "aturan-default";
    if (!detailed.confident && allowLLM) {
      try {
        pose = await classifyPoseLLM(d.text, extraPrompt);
        method = pose === "key" ? "aturan-default" : "llm";
      } catch {
        method = "aturan-default";
      }
    }
    const character = d.speaker.toLowerCase();
    const lib = poseLibraryStatus(character, pose);
    planned.push({ ...d, pose });
    needs.push({
      character,
      pose,
      poseLabel: POSE_LABELS[pose],
      segmentIndex: i,
      trigger: d.text,
      method,
      libraryKey: poseLibraryKey(character, pose),
      status: lib.status,
      file: lib.file,
    });
  }
  return { dialogue: planned, needs };
}

/** Antrean pelengkap library: semua pose kosakata yang masih missing
 *  untuk tiap tokoh di naskah. Prompt diisi Agen Penjaga Karakter. */
export function buildCompletionQueue(characters: string[]): PoseJobItem[] {
  const out: PoseJobItem[] = [];
  for (const character of characters) {
    const c = character.toLowerCase();
    for (const pose of POSE_LIST) {
      const key = poseLibraryKey(c, pose);
      const hit = lookupLibrary(key);
      if (hit && !hit.missing && libraryFileExists(hit.file)) continue;
      out.push({
        key,
        character: c,
        pose,
        poseLabel: POSE_LABELS[pose],
        prompt: hit?.prompt ?? "",
        baseFile: null,
        status: "queued",
        file: hit && libraryFileExists(hit.file) ? hit.file : null,
        reused: false,
        retries: 0,
        review: null,
      });
    }
  }
  return out;
}

/** Tokoh unik dari dialogue (huruf kecil, tanpa narator). */
export function charactersOf(dialogue: DialogueSegment[]): string[] {
  const out: string[] = [];
  for (const d of dialogue) {
    const s = d.speaker.toLowerCase();
    if (s !== "narator" && !out.includes(s)) out.push(s);
  }
  return out;
}

export function keyAvailableForLLM(): boolean {
  return openaiKeyConfigured();
}
