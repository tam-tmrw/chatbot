import { hasDemoCookie } from "@/lib/demo-access";
import { promptFor } from "@/lib/sliverspoon/copy";
import { frameStats } from "@/lib/sliverspoon/frame";
import { applyTurn, freshSession } from "@/lib/sliverspoon/machine";
import { rekognitionSoft, sliverSpoonDeps } from "@/lib/sliverspoon/env";
import { CAT_QC, judgeCat } from "@/lib/sliverspoon/qc";
import { detectCatFacts } from "@/lib/sliverspoon/rekognition";
import {
  createSliverSpoonSession,
  getSliverSpoonSession,
  saveSliverSpoonSession,
} from "@/lib/sliverspoon/store";
import type { QcOutcome, TurnInput, TurnResult } from "@/lib/sliverspoon/types";

function payload(result: TurnResult, sessionId: string) {
  return {
    sessionId,
    step: result.session.step,
    messages: result.messages,
    buttons: result.buttons,
    photoUrl: result.photoUrl,
    packshotUrl: result.packshotUrl,
    videoUrl: result.videoUrl,
    restart: result.restart,
  };
}

export async function POST(req: Request) {
  if (!hasDemoCookie(req, "sliverspoon")) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = (await req.json()) as {
    sessionId?: string;
    type?: TurnInput["type"];
    text?: string;
    buttonId?: string;
    imageBase64?: string;
    mime?: string;
    sampleBase64?: string;
    sampleWidth?: number;
    sampleHeight?: number;
  };
  const current = body.sessionId ? getSliverSpoonSession(body.sessionId) : undefined;
  if (!current) return Response.json({ error: "Not found" }, { status: 404 });

  let qc: QcOutcome | undefined;
  if (body.type === "image" && current.step === "photo") {
    const mime = body.mime ?? "";
    if (mime !== "image/jpeg" && mime !== "image/png") {
      qc = { ok: false, reason: "bad_type" };
    } else {
      const bytes = Buffer.from(body.imageBase64 ?? "", "base64");
      if (bytes.byteLength > CAT_QC.maxBytes) {
        qc = { ok: false, reason: "too_large" };
      } else {
        try {
          const facts = await detectCatFacts(bytes);
          const sample = Buffer.from(body.sampleBase64 ?? "", "base64");
          const stats = frameStats(sample, body.sampleWidth ?? 0, body.sampleHeight ?? 0);
          facts.sharpness = stats?.sharpness ?? 0;
          facts.brightness = stats?.brightness ?? 0;
          qc = judgeCat(facts);
        } catch (err) {
          console.error("[sliverspoon] rekognition failed", err);
          qc = rekognitionSoft() ? { ok: true } : { awsError: true };
        }
      }
    }
  }

  const result = applyTurn(
    current,
    {
      type: body.type ?? "text",
      text: body.text,
      buttonId: body.buttonId,
      qc,
      imageBase64: body.imageBase64,
      mime: body.mime,
    },
    sliverSpoonDeps(),
  );

  if (result.restart) {
    const next = freshSession(crypto.randomUUID());
    createSliverSpoonSession(next);
    const prompt = promptFor(next);
    return Response.json({
      sessionId: next.id,
      step: next.step,
      messages: [prompt.text],
      buttons: prompt.buttons,
      photoUrl: null,
      packshotUrl: null,
      videoUrl: null,
      restart: true,
    });
  }

  saveSliverSpoonSession(result.session);
  return Response.json(payload(result, result.session.id));
}