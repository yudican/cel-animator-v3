import { NextRequest } from "next/server";
import { getJob, publicJob } from "@/lib/jobs";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const job = getJob(decodeURIComponent(id));
  if (!job) return Response.json({ error: "job tidak ditemukan" }, { status: 404 });
  return Response.json(publicJob(job));
}
