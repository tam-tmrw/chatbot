import { hasDemoCookie } from "@/lib/demo-access";
import { promptFor } from "@/lib/huggies/copy";
import { huggiesDeps } from "@/lib/huggies/env";
import { freshSession } from "@/lib/huggies/machine";
import { createHuggiesSession } from "@/lib/huggies/store";
import type { DemoChannel } from "@/lib/huggies/types";

export async function POST(req: Request) {
  if (!hasDemoCookie(req, "huggies")) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = (await req.json()) as {
    channel?: DemoChannel;
    mode?: string;
  };
  const channel = body.channel === "messenger" ? "messenger" : "zalo";
  const session = freshSession({
    id: crypto.randomUUID(),
    scenario: "success",
    channel,
    mode: "flow",
    termsVersion: process.env.HUGGIES_TERMS_VERSION ?? "huggies-video-2026-11",
  });
  createHuggiesSession(session);
  const prompt = promptFor(session, { termsUrl: huggiesDeps(false).termsUrl });
  return Response.json({
    sessionId: session.id,
    step: session.step,
    channel: session.channel,
    mode: session.mode,
    messages: [prompt.text],
    buttons: prompt.buttons,
  });
}
