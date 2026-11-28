// Orkestrator Agen Studio — menjalankan 5 agen berurutan:
//   Perencana Pose → Penjaga Karakter → Generator → Penilai → Timesheet.
// Status tiap langkah disimpan supaya UI bisa menampilkan progres live.
// Satu job dalam satu waktu tidak dipaksakan (job agen ringan —
// generate gambar yang lama, bukan orkestrasinya); riwayat job disimpan
// di memori + renders/agent-jobs.json (pola yang sama seperti jobs.ts).
// Aturan retry (SapaCode): gagal → feedback penilai ditambahkan ke prompt
// → generate ulang, MAKS 2 retry; setelah itu tandai gagal dan lanjutkan
// pose lain — pipeline tidak boleh macet di satu pose.
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { openaiKeyConfigured } from "@/lib/openai";
import { REPO_ROOT } from "@/lib/fsx";
import { buildCompletionQueue, charactersOf, parseScript, planPoses } from "@/lib/agents/planner";
import { buildPosePrompt, characterBase } from "@/lib/agents/keeper";
import { generatePoseItem } from "@/lib/agents/generator";
import { reviewPoseImage } from "@/lib/agents/reviewer";
import { buildAgentTimesheet } from "@/lib/agents/timesheet";
import {
  newAgentJob,
  type AgentId,
  type AgentJob,
  type PoseJobItem,
  type StepStatus,
} from "@/lib/agents/types";

const MAX_RETRY = 2;

const jobs = new Map<string, AgentJob>();
let jobsLoaded = false;

function jobsFile(): string {
  return path.join(REPO_ROOT, "renders", "agent-jobs.json");
}

function loadJobsFromDisk(): void {
  if (jobsLoaded) return;
  jobsLoaded = true;
  try {
    const f = jobsFile();
    if (!fs.existsSync(f)) return;
    const arr = JSON.parse(fs.readFileSync(f, "utf-8")) as AgentJob[];
    for (const j of arr) jobs.set(j.job_id, j);
  } catch {
    // abaikan: mulai dari kosong
  }
}

function persistJobs(): void {
  try {
    const dir = path.join(REPO_ROOT, "renders");
    fs.mkdirSync(dir, { recursive: true });
    const arr = [...jobs.values()].slice(-10);
    fs.writeFileSync(jobsFile(), JSON.stringify(arr, null, 2));
  } catch {
    // riwayat di disk bersifat best-effort
  }
}

export function listAgentJobs(): AgentJob[] {
  loadJobsFromDisk();
  return [...jobs.values()].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
}

export function getAgentJob(id: string): AgentJob | undefined {
  loadJobsFromDisk();
  return jobs.get(id);
}

function setStep(job: AgentJob, agent: AgentId, status: StepStatus, detail: string): void {
  const s = job.steps.find((x) => x.agent === agent);
  if (!s) return;
  s.status = status;
  s.detail = detail;
  if (status === "running" && !s.started_at) s.started_at = new Date().toISOString();
  if (status === "done" || status === "failed" || status === "skipped") s.finished_at = new Date().toISOString();
  persistJobs();
}

/** Buat job baru dan jalankan pipeline di latar belakang. */
export function startAgentRun(script: string, dryRun: boolean, title = "", prompt = ""): AgentJob {
  const job = newAgentJob(randomUUID(), script, dryRun, title, prompt);
  jobs.set(job.job_id, job);
  persistJobs();
  void runAgentPipeline(job.job_id).catch((e) => {
    const j = jobs.get(job.job_id);
    if (j) {
      j.status = "failed";
      j.error = e instanceof Error ? e.message : String(e);
      j.finished_at = new Date().toISOString();
      persistJobs();
    }
  });
  return job;
}

async function runAgentPipeline(jobId: string): Promise<void> {
  const job = jobs.get(jobId);
  if (!job) return;
  const dryRun = job.dry_run;
  const allowLLM = !dryRun && openaiKeyConfigured();

  try {
    // -- 1. Perencana Pose ---------------------------------------------
    setStep(job, "perencana", "running", "Memecah naskah dan menentukan pose tiap kalimat…");
    const dialogue = parseScript(job.script);
    if (dialogue.length === 0) throw new Error("naskah tidak menghasilkan segmen dialog (format 'NAMA: kalimat')");
    const planned = await planPoses(dialogue, allowLLM, job.prompt || undefined);
    job.dialogue = planned.dialogue;
    job.needs = planned.needs;
    const characters = charactersOf(planned.dialogue);
    const reuseNeeds = planned.needs.filter((n) => n.status === "reuse").length;
    const missingNeeds = planned.needs.filter((n) => n.status === "missing").length;
    setStep(
      job,
      "perencana",
      "done",
      `${planned.dialogue.length} segmen, ${characters.length} tokoh (${characters.join(", ") || "-"}): ` +
        `${planned.needs.length} kebutuhan pose — ${reuseNeeds} reuse, ${missingNeeds} missing` +
        (allowLLM ? " (LLM dipakai sebagai penengah kalimat ragu)" : " (klasifikasi aturan saja — LLM dilewati)") +
        (job.prompt ? ` Arahan tambahan: “${job.prompt}”` : ""),
    );

    // -- 2. Penjaga Karakter -------------------------------------------
    setStep(job, "penjaga", "running", "Menyusun prompt dari gambar dasar tiap tokoh…");
    const queue = buildCompletionQueue(characters);
    for (const item of queue) {
      const base = characterBase(item.character);
      item.baseFile = base?.file ?? null;
      const stored = item.prompt;
      item.prompt = buildPosePrompt(item.character, item.pose, stored || undefined, job.prompt || undefined);
    }
    job.queue = queue;
    job.summary.reuse = queue.filter((q) => q.status === "reuse").length;
    setStep(
      job,
      "penjaga",
      "done",
      `${queue.length} pose masih missing di library — prompt disusun sebagai edit dari gambar dasar ` +
        `(mode edit; bila tidak ada gambar dasar, text-to-image). ` +
        (queue.length === 0 ? "Library cast sudah lengkap." : "") +
        (job.prompt ? ` Arahan tambahan diteruskan ke tiap prompt generate: “${job.prompt}”` : ""),
    );

    // -- 3. Generator ----------------------------------------------------
    setStep(job, "generator", "running", dryRun ? "Dry-run: generate dilewati." : `Meng-generate ${queue.length} pose…`);
    for (const item of job.queue) {
      item.status = "generating";
      persistJobs();
      const out = await generatePoseItem(item, { dryRun });
      Object.assign(item, out.item);
      persistJobs();
    }
    const genOk = job.queue.filter((q) => q.status === "generated").length;
    const genReuse = job.queue.filter((q) => q.status === "reuse").length;
    const genSkip = job.queue.filter((q) => q.status === "skipped").length;
    const genFail = job.queue.filter((q) => q.status === "failed").length;
    setStep(
      job,
      "generator",
      genFail > 0 && genOk === 0 && genSkip === 0 ? "failed" : "done",
      dryRun
        ? `${job.queue.length} pose dilewati (dry-run — tanpa key di VM, tidak ada panggilan OpenAI).`
        : `Selesai: ${genOk} digenerate, ${genReuse} reuse dari library, ${genFail} gagal, ${genSkip} dilewati.`,
    );

    // -- 4. Penilai (QA) — hanya untuk yang benar-benar di-generate -----
    const toReview = job.queue.filter((q) => q.status === "generated");
    setStep(job, "penilai", "running", toReview.length === 0 ? "Tidak ada hasil generate untuk direview." : `Mereview ${toReview.length} hasil generate…`);
    for (const item of job.queue) {
      if (item.status !== "generated") continue;
      item.status = "review";
      persistJobs();
      let review = await reviewPoseImage(item);
      // Retry dengan feedback penilai, maks 2x.
      while (!review.passed && item.retries < MAX_RETRY) {
        item.retries++;
        job.summary.retries++;
        const feedback = `Catatan penilai: ${review.reason}. Perbaiki dan generate ulang.`;
        item.prompt = `${item.prompt}\n\n${feedback}`;
        item.status = "generating";
        persistJobs();
        const out = await generatePoseItem({ ...item, status: "queued", retries: item.retries }, { dryRun: false });
        const genStatus = out.item.status;
        Object.assign(item, out.item);
        if (genStatus !== "generated") break;
        item.status = "review";
        persistJobs();
        review = await reviewPoseImage(item);
      }
      item.review = review;
      if (review.passed) {
        item.status = "generated";
      } else {
        item.status = "failed";
        item.error = review.reason;
      }
      persistJobs();
    }
    const reviewed = job.queue.filter((q) => q.review !== null).length;
    const passed = job.queue.filter((q) => q.review?.passed).length;
    setStep(
      job,
      "penilai",
      "done",
      reviewed === 0
        ? "Tidak ada hasil generate untuk direview (semua reuse / dilewati / gagal generate)."
        : `${reviewed} direview: ${passed} lolos, ${reviewed - passed} gagal` +
          (job.summary.retries > 0 ? `, ${job.summary.retries} retry dengan feedback.` : "."),
    );

    // -- 5. Timesheet -----------------------------------------------------
    setStep(job, "timesheet", "running", "Menyusun timesheet (pose + in-between + on-twos)…");
    const ts = buildAgentTimesheet(job.dialogue);
    job.timesheet = ts.summary;
    setStep(
      job,
      "timesheet",
      "done",
      `${ts.frames} frame, ${ts.duration} detik, ${ts.summary.poseChanges} pergantian pose, ${ts.summary.ibWindows} frame in-between.`,
    );

    job.summary.reuse = job.needs.filter((n) => n.status === "reuse").length;
    job.summary.generated = job.queue.filter((q) => q.status === "generated").length;
    job.summary.failed = job.queue.filter((q) => q.status === "failed").length;
    job.summary.skipped = job.queue.filter((q) => q.status === "skipped").length;
    job.status = "done";
    job.finished_at = new Date().toISOString();
    persistJobs();
  } catch (e) {
    job.status = "failed";
    job.error = e instanceof Error ? e.message : String(e);
    job.finished_at = new Date().toISOString();
    // Tandai langkah yang sedang berjalan sebagai gagal.
    const running = job.steps.find((s) => s.status === "running");
    if (running) {
      running.status = "failed";
      running.detail = job.error;
      running.finished_at = new Date().toISOString();
    }
    persistJobs();
  }
}

/** Daftar item antrean sebagai PoseJobItem kosong (dipakai UI bila perlu). */
export function emptyQueue(): PoseJobItem[] {
  return [];
}
