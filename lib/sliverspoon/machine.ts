import { cardText, dishLabel, promptFor, qcLine } from "@/lib/sliverspoon/copy";
import type { Button, QcReason, Q1, Q2, Q3, Session, TurnInput, TurnResult } from "@/lib/sliverspoon/types";

export type MachineDeps = {
  now: () => number;
  delayMs: number;
  videoUrls: string[];
  pickVideo: (urls: string[]) => string;
  packshotChicken: string | null;
  packshotSalmon: string | null;
};

const Q1_ID: Record<string, Q1> = {
  q1_easy: "easy",
  q1_selective: "selective",
  q1_picky: "picky",
};
const Q2_ID: Record<string, Q2> = { q2_chicken: "chicken", q2_salmon: "salmon" };
const Q3_ID: Record<string, Q3> = {
  q3_hungry: "hungry",
  q3_grazer: "grazer",
  q3_slow: "slow",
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

function isContact(text: string): boolean {
  const t = text.trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) return true;
  const digits = t.replace(/\D/g, "");
  const extra = t.replace(/[\d\s()+-]/g, "");
  return extra.length === 0 && digits.length >= 8 && digits.length <= 15;
}

function videoButtons(session: Session): Button[] {
  const url = session.fields.videoUrl ?? "";
  return [
    { id: "download", label: "Download", href: url },
    { id: "share", label: "Share", href: "#" },
    { id: "buy", label: "Buy", href: "#" },
    { id: "to_voucher", label: "Get the trial pack" },
    { id: "restart", label: "Try another cat" },
  ];
}

export function settle(inputSession: Session, deps: MachineDeps): TurnResult {
  const session = structuredClone(inputSession);
  if (session.step !== "rendering") {
    return {
      session,
      messages: [],
      buttons: [],
      photoUrl: null,
      packshotUrl: null,
      videoUrl: null,
      restart: false,
    };
  }
  if (session.readyAt != null && deps.now() < session.readyAt) {
    return {
      session,
      messages: [],
      buttons: [],
      photoUrl: null,
      packshotUrl: null,
      videoUrl: null,
      restart: false,
    };
  }
  session.step = "video";
  if (!session.fields.videoUrl) {
    return view(session, {
      messages: ["The film isn't ready yet."],
      buttons: [{ id: "restart", label: "Try another cat" }],
      photoUrl: photoDataUrl(session),
    });
  }
  return view(session, {
    messages: ["Your 6-second table is ready."],
    buttons: videoButtons(session),
    photoUrl: photoDataUrl(session),
    videoUrl: session.fields.videoUrl,
  });
}

export function applyTurn(inputSession: Session, input: TurnInput, deps: MachineDeps): TurnResult {
  const session = structuredClone(inputSession);
  if (input.buttonId === "restart") {
    return view(session, { messages: [], buttons: [], restart: true });
  }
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
    case "q1":
    case "q2":
    case "q3":
      return quiz(session, input, deps);
    case "video":
      if (input.buttonId === "to_voucher") {
        session.step = "voucher";
        return view(session);
      }
      return view(session, {
        messages: ["Tap a button."],
        buttons: videoButtons(session),
        videoUrl: session.fields.videoUrl,
      });
    case "voucher":
      return voucher(session, input);
    default:
      return view(session);
  }
}

function quiz(session: Session, input: TurnInput, deps: MachineDeps): TurnResult {
  if (input.buttonId === "back") {
    if (session.step === "q1") session.step = "photo";
    else if (session.step === "q2") session.step = "q1";
    else session.step = "q1";
    return view(session);
  }
  if (input.type !== "button") {
    return view(session, { messages: ["Tap one of the cards."] });
  }
  if (session.step === "q1" && input.buttonId && Q1_ID[input.buttonId]) {
    session.fields.q1 = Q1_ID[input.buttonId];
    session.step = "q2";
    return view(session);
  }
  if (session.step === "q2" && input.buttonId && Q2_ID[input.buttonId]) {
    session.fields.q2 = Q2_ID[input.buttonId];
    session.step = "q3";
    const pack =
      session.fields.q2 === "chicken" ? deps.packshotChicken : deps.packshotSalmon;
    return view(session, {
      messages: [`Signature dish: ${dishLabel(session.fields.q2)}`, promptFor(session).text],
      packshotUrl: pack,
    });
  }
  if (session.step === "q3" && input.buttonId && Q3_ID[input.buttonId]) {
    session.fields.q3 = Q3_ID[input.buttonId];
    session.fields.videoUrl = deps.videoUrls.length ? deps.pickVideo(deps.videoUrls) : "";
    session.readyAt = deps.now() + deps.delayMs;
    session.step = "rendering";
    const name = session.fields.catName ?? "your cat";
    return view(session, {
      messages: [cardText(session.fields), `Setting the table for ${name}…`],
      buttons: [],
      photoUrl: photoDataUrl(session),
    });
  }
  return view(session, { messages: ["Tap one of the cards."] });
}

function voucher(session: Session, input: TurnInput): TurnResult {
  if (input.type === "text") {
    const text = (input.text ?? "").trim();
    if (!isContact(text)) {
      return view(session, { messages: ["Leave a phone number or email."] });
    }
    session.fields.contact = text;
    return view(session);
  }
  if (input.buttonId === "voucher_yes") {
    if (!session.fields.contact) {
      return view(session, { messages: ["Leave a phone number or email, then tap I agree."] });
    }
    session.step = "done";
    return view(session, { messages: ["Here's a demo trial code: DEMO-CHEF"] });
  }
  return view(session);
}