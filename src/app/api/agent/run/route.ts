// Agen Studio: orkestrator 5 agen (perencana → penjaga → generator →
// penilai → timesheet). POST memulai job di latar belakang, GET polling
// status. Key OpenAI hanya dibaca server-side (lihat src/lib/openai.ts).
import { NextRequest } from "next/server";
import { getAgentJob, listAgentJobs, startAgentRun } from "@/lib/agents/orchestrator";

export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id");
  if (id) {
    const job = getAgentJob(id);
    if (!job) return Response.json({ error: "job tidak ditemukan" }, { status: 404 });
    return Response.json(job);
  }
  return Response.json({ jobs: listAgentJobs().slice(0, 10) });
}

export async function POST(req: NextRequest) {
  let body: { script?: string; dryRun?: boolean };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "body harus JSON" }, { status: 400 });
  }
  const script = (body.script ?? "").trim();
  if (script.length < 10) {
    return Response.json({ error: "naskah terlalu pendek (minimal 10 karakter)" }, { status: 400 });
  }
  const job = startAgentRun(script, body.dryRun === true);
  return Response.json({ job_id: job.job_id, status: job.status });
}
