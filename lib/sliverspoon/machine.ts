import { promptFor, qcLine } from "@/lib/sliverspoon/copy";
import type { QcReason, Session, TurnInput, TurnResult } from "@/lib/sliverspoon/types";

export type MachineDeps = {
  now: () => number;
  delayMs: number;
  videoUrls: string[];
  pickVideo: (urls: string[]) => string;
  packshotChicken: string | null;
  packshotSalmon: string | null;
};

export function freshSession(id: string): Session {
  return {
    id,
    step: "welcome",
    readyAt: null,
    fields: {
      catName: null,
      photoBase64: null,
      photoMime: null,
      q1: null,
      q2: null,
      q3: null,
      contact: null,
      videoUrl: null,
    },
  };
}

export function photoDataUrl(session: Session): string | null {
  if (!session.fields.photoBase64) return null;
  const mime = session.fields.photoMime ?? "image/jpeg";
  return `data:${mime};base64,${session.fields.photoBase64}`;
}

function view(session: Session, extra: Partial<TurnResult> = {}): TurnResult {
  const prompt = promptFor(session);
  return {
    session,
    messages: extra.messages ?? [prompt.text],
    buttons: extra.buttons ?? prompt.buttons,
    photoUrl: extra.photoUrl ?? null,
    packshotUrl: extra.packshotUrl ?? null,
    videoUrl: extra.videoUrl ?? null,
    restart: extra.restart ?? false,
  };
}

function reasonOf(input: TurnInput): QcReason {
  if (input.qc && "awsError" in input.qc) return "aws_error";
  if (input.qc && "reason" in input.qc) return input.qc.reason;
  return "no_cat";
}

export function applyTurn(inputSession: Session, input: TurnInput, _deps: MachineDeps): TurnResult {
  const session = structuredClone(inputSession);
  switch (session.step) {
    case "welcome":
      if (input.buttonId === "start") {
        session.step = "name";
        return view(session);
      }
      return view(session);
    case "name": {
      const name = (input.text ?? "").trim().slice(0, 12);
      if (!name) return view(session, { messages: ["What is your cat's name?"] });
      session.fields.catName = name;
      session.step = "consent";
      return view(session);
    }
    case "consent":
      if (input.buttonId === "consent_no") {
        session.step = "end";
        return view(session);
      }
      if (input.buttonId === "consent_yes") {
        session.step = "photo";
        return view(session);
      }
      return view(session);
    case "photo":
      if (input.type !== "image") return view(session);
      if (!input.qc || !("ok" in input.qc) || input.qc.ok !== true || !input.imageBase64) {
        return view(session, { messages: [qcLine(reasonOf(input))] });
      }
      session.fields.photoBase64 = input.imageBase64;
      session.fields.photoMime = input.mime ?? "image/jpeg";
      session.step = "q1";
      return view(session);
    default:
      return view(session);
  }
}