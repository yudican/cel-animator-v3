// Penyimpanan job render: in-memory (server `next start` jalan terus) +
// ringkasan tertulis ke renders/jobs.json supaya riwayat tidak hilang
// saat server restart. Satu render dalam satu waktu (lock sederhana).
import fs from "node:fs";
import path from "node:path";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { REPO_ROOT, safeJoin } from "./fsx";

export type JobStatus = "running" | "done" | "failed";

export interface RenderJob {
  job_id: string;
  status: JobStatus;
  scene: string;
  variant: string | null;
  output: string | null;
  created_at: string;
  log_lines: string[];
}

const jobs = new Map<string, RenderJob>();
let current: ChildProcessWithoutNullStreams | null = null;
let jobsLoaded = false;

function jobsFile(): string {
  return path.join(REPO_ROOT, "renders", "jobs.json");
}

function loadJobsFromDisk(): void {
  if (jobsLoaded) return;
  jobsLoaded = true;
  try {
    const f = jobsFile();
    if (!fs.existsSync(f)) return;
    const arr = JSON.parse(fs.readFileSync(f, "utf-8")) as RenderJob[];
    for (const j of arr) jobs.set(j.job_id, { ...j, log_lines: j.log_lines ?? [] });
  } catch {
    // abaikan: mulai dari kosong
  }
}

function persistJobs(): void {
  try {
    const dir = path.join(REPO_ROOT, "renders");
    fs.mkdirSync(dir, { recursive: true });
    const arr = [...jobs.values()].slice(-20).map((j) => ({ ...j, log_lines: j.log_lines.slice(-40) }));
    fs.writeFileSync(jobsFile(), JSON.stringify(arr, null, 2));
  } catch {
    // abaikan: riwayat di disk bersifat best-effort
  }
}

export function listJobs(): RenderJob[] {
  loadJobsFromDisk();
  return [...jobs.values()].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
}

export function getJob(id: string): RenderJob | undefined {
  loadJobsFromDisk();
  return jobs.get(id);
}

export function isRenderBusy(): boolean {
  return current !== null;
}

export function startRender(opts: {
  job_id: string;
  sceneRel: string;
  sceneAbs: string;
  audioAbs: string | null;
  variant: string | null;
  outRel: string;
}): RenderJob {
  loadJobsFromDisk();
  const job: RenderJob = {
    job_id: opts.job_id,
    status: "running",
    scene: opts.sceneRel,
    variant: opts.variant,
    output: null,
    created_at: new Date().toISOString(),
    log_lines: [],
  };
  jobs.set(job.job_id, job);
  persistJobs();

  const framesDir = path.join(REPO_ROOT, "renders", `frames-${opts.job_id}`);
  const outPath = safeJoin(opts.outRel) ?? path.join(REPO_ROOT, opts.outRel);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  const args = [
    path.join(REPO_ROOT, "compose.py"),
    "--scene",
    opts.sceneAbs,
    "--frames",
    framesDir,
    "--out",
    outPath,
  ];
  if (opts.audioAbs) args.push("--audio", opts.audioAbs);
  if (opts.variant) args.push("--variant", opts.variant);

  const child = spawn("python3", args, {
    cwd: REPO_ROOT,
    env: { ...process.env, OMP_NUM_THREADS: "2" },
  });
  current = child;
  const push = (line: string) => {
    job.log_lines.push(line);
    if (job.log_lines.length > 200) job.log_lines = job.log_lines.slice(-200);
    persistJobs();
  };
  child.stdout.on("data", (d: Buffer) => {
    for (const line of d.toString().split("\n")) if (line.trim()) push(line.trim());
  });
  child.stderr.on("data", (d: Buffer) => {
    for (const line of d.toString().split("\n")) if (line.trim()) push(line.trim());
  });
  child.on("error", (e) => {
    push(`ERROR: ${e.message}`);
    job.status = "failed";
    current = null;
    persistJobs();
  });
  child.on("close", (code) => {
    const ok = code === 0 && fs.existsSync(outPath);
    job.status = ok ? "done" : "failed";
    if (ok) job.output = `/${opts.outRel}`;
    if (!ok && code !== 0) push(`compose.py keluar dengan kode ${code}`);
    current = null;
    persistJobs();
  });
  return job;
}

export function publicJob(j: RenderJob): Omit<RenderJob, "log_lines"> & { log: string } {
  const { log_lines, ...rest } = j;
  return { ...rest, log: log_lines.slice(-40).join("\n") };
}
