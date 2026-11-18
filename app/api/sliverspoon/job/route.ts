import { hasDemoCookie } from "@/lib/demo-access";
import { sliverSpoonDeps } from "@/lib/sliverspoon/env";
import { settle } from "@/lib/sliverspoon/machine";
import { getSliverSpoonSession, saveSliverSpoonSession } from "@/lib/sliverspoon/store";

export async function GET(req: Request) {
  if (!hasDemoCookie(req, "sliverspoon")) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const sessionId = new URL(req.url).searchParams.get("sessionId") ?? "";
  const current = getSliverSpoonSession(sessionId);
  if (!current) return Response.json({ error: "Not found" }, { status: 404 });
  const result = settle(current, sliverSpoonDeps());
  saveSliverSpoonSession(result.session);
  return Response.json({
    step: result.session.step,
    messages: result.messages,
    buttons: result.buttons,
    photoUrl: result.photoUrl,
    packshotUrl: result.packshotUrl,
    videoUrl: result.videoUrl,
    restart: false,
  });
}