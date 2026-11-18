import { hasDemoCookie } from "@/lib/demo-access";
import { promptFor } from "@/lib/sliverspoon/copy";
import { freshSession } from "@/lib/sliverspoon/machine";
import { createSliverSpoonSession } from "@/lib/sliverspoon/store";

export async function POST(req: Request) {
  if (!hasDemoCookie(req, "sliverspoon")) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const session = freshSession(crypto.randomUUID());
  createSliverSpoonSession(session);
  const prompt = promptFor(session);
  return Response.json({
    sessionId: session.id,
    step: session.step,
    messages: [prompt.text],
    buttons: prompt.buttons,
    photoUrl: null,
    packshotUrl: null,
    videoUrl: null,
    restart: false,
  });
}