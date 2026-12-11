import { foldVn } from "@/lib/conversation/flow";
import { ackFor, gentleHint, promptFor, qcUserCopy } from "@/lib/huggies/copy";
import type { FortuneId } from "@/lib/huggies/fortunes";
import { FORTUNE_IDS, fortuneById } from "@/lib/huggies/fortunes";
import { parseGenderInput } from "@/lib/huggies/gender";
import { pairById } from "@/lib/huggies/pairs";
import type {
  DemoChannel,
  DemoMode,
  Extracted,
  Gender,
  QcReason,
  Scenario,
  Session,
  StepId,
  TurnInput,
  TurnResult,
} from "@/lib/huggies/types";
import {
  isAffirmative,
  parseBabyName,
  parsePhoneVn,
} from "@/lib/huggies/validate";

export const FAKE_REASONS: QcReason[] = [
  "no_face",
  "blurry",
  "too_dark",
  "covered",
  "low_res",
  "multi_face",
];

export type MachineDeps = {
  now: () => number;
  delayMs: number;
  newJobId: () => string;
  /** Fallback pool (unspecified gender, or when boy/girl pools empty). */
  videoUrls: string[];
  videoUrlsBoy?: string[];
  videoUrlsGirl?: string[];
  pickVideo: (urls: string[]) => string;
  previewUrl: string | null;
  learnMoreUrl: string;
  termsUrl: string;
  pickFortune: (ids: FortuneId[]) => FortuneId;
  voucherCode: string;
  voucherUrl: string | null;
  shopUrl: string;
  extract?: (step: StepId, text: string, session: Session) => Promise<Extracted>;
};

/** Pick the demo video pool from gender; never cross into the other gender's list. */
export function videoPoolForGender(
  gender: Session["fields"]["gender"],
  deps: Pick<MachineDeps, "videoUrls" | "videoUrlsBoy" | "videoUrlsGirl">,
): string[] {
  if (gender === "boy") {
    if ((deps.videoUrlsBoy?.length ?? 0) > 0) return deps.videoUrlsBoy!;
    return deps.videoUrls;
  }
  if (gender === "girl") {
    if ((deps.videoUrlsGirl?.length ?? 0) > 0) return deps.videoUrlsGirl!;
    return deps.videoUrls;
  }
  // unspecified / null — shared fallback, else merge both
  if (deps.videoUrls.length > 0) return deps.videoUrls;
  return [...(deps.videoUrlsBoy ?? []), ...(deps.videoUrlsGirl ?? [])];
}

const COLLECT: StepId[] = ["baby_name", "phone", "gender", "confirm"];

export function freshSession(input: {
  id: string;
  scenario?: Scenario;
  channel?: DemoChannel;
  mode?: DemoMode;
  termsVersion: string;
}): Session {
  const mode = input.mode ?? "flow";
  return {
    id: input.id,
    scenario: input.scenario ?? "success",
    channel: input.channel ?? "zalo",
    mode,
    ai: mode === "flow",
    guideHistory: [],
    step: "welcome",
    fields: {
      consent: false,
      consentAt: null,
      termsVersion: input.termsVersion,
      babyName: null,
      phone: null,
      gender: null,
      photoOk: false,
    },
    photoFails: 0,
    fakeReasonIndex: 0,
    editMenu: false,
    returnTo: null,
    job: null,
  };
}

function nextIncomplete(session: Session): StepId {
  const f = session.fields;
  if (!f.consent) return "consent";
  if (!f.babyName) return "baby_name";
  if (!f.phone) return "phone";
  if (!f.gender) return "gender";
  if (!f.photoOk) return "photo";
  return "confirm";
}

function view(
  session: Session,
  extra: Partial<TurnResult> = {},
  termsUrl?: string,
): TurnResult {
  const prompt = promptFor(session, termsUrl ? { termsUrl } : undefined);
  return {
    session,
    messages: extra.messages ?? [prompt.text],
    buttons: extra.buttons ?? prompt.buttons,
    jobId: session.job?.id ?? null,
    restart: extra.restart ?? false,
  };
}

function advanceView(session: Session, fromStep: StepId, termsUrl?: string): TurnResult {
  const prompt = promptFor(session, termsUrl ? { termsUrl } : undefined);
  const ack = ackFor(fromStep, session);
  return view(
    session,
    {
      messages: ack ? [`${ack}\n\n${prompt.text}`] : [prompt.text],
      buttons: prompt.buttons,
    },
    termsUrl,
  );
}

function norm(text?: string): string {
  return foldVn(text ?? "").trim();
}

function go(session: Session, linear: StepId) {
  if (session.returnTo) {
    session.step = session.returnTo;
    session.returnTo = null;
    session.editMenu = false;
    return;
  }
  session.step = linear;
}

const STEP_FIELD: Partial<Record<StepId, keyof Session["fields"]>> = {
  baby_name: "babyName",
  phone: "phone",
  gender: "gender",
};

function mayOverwriteField(
  session: Session,
  field: "babyName" | "phone" | "gender",
): boolean {
  if (STEP_FIELD[session.step] === field) return true;
  const current = session.fields[field];
  return current == null;
}

function applyExtracted(session: Session, extracted: Extracted): boolean {
  let applied = false;
  if (extracted.babyName && mayOverwriteField(session, "babyName")) {
    const name = parseBabyName(extracted.babyName);
    if (name) {
      session.fields.babyName = name;
      applied = true;
    }
  }
  if (extracted.phone && mayOverwriteField(session, "phone")) {
    const phone = parsePhoneVn(extracted.phone);
    if (phone) {
      session.fields.phone = phone;
      applied = true;
    }
  }
  if (
    (extracted.gender === "boy" || extracted.gender === "girl") &&
    mayOverwriteField(session, "gender")
  ) {
    session.fields.gender = extracted.gender;
    applied = true;
  }
  return applied;
}

export function startVideoJob(session: Session, deps: MachineDeps): TurnResult {
  const missing = nextIncomplete(session);
  if (missing !== "confirm") {
    session.step = missing;
    session.editMenu = false;
    return view(session, {}, deps.termsUrl);
  }
  if (!session.job) {
    session.job = {
      id: deps.newJobId(),
      status: "processing",
      templateId: "tpl_tet_v1",
      videoUrl: null,
      previewUrl: null,
      errorCode: null,
      retries: 0,
      readyAt: deps.now() + deps.delayMs,
      announced: false,
      genderSnap: session.fields.gender,
      pairId: session.fields.pairId ?? null,
    };
  } else {
    session.job.genderSnap = session.fields.gender;
    session.job.pairId = session.fields.pairId ?? null;
  }
  session.step = "processing";
  session.editMenu = false;
  return view(session, {}, deps.termsUrl);
}

function confirmJob(session: Session, deps: MachineDeps): TurnResult {
  return startVideoJob(session, deps);
}

function failPhoto(session: Session, reason: QcReason): TurnResult {
  session.photoFails += 1;
  if (session.photoFails >= 3) {
    session.step = "cs";
    return view(session, {
      messages: [
        "Mình đã nhận 3 ảnh chưa đạt. Ba mẹ nhắn tư vấn viên để được hỗ trợ thêm nhé.",
      ],
    });
  }
  return view(session, {
    messages: [
      `Ảnh chưa đạt (${qcUserCopy(reason)}). Ba mẹ gửi lại ảnh khác giúp mình nhé.`,
    ],
  });
}

function genderOf(input: TurnInput): Gender | null {
  return parseGenderInput(input.buttonId) ?? parseGenderInput(input.text);
}

function applyRigid(session: Session, input: TurnInput, deps: MachineDeps): TurnResult {
  const v = (s: Session, extra: Partial<TurnResult> = {}) => view(s, extra, deps.termsUrl);
  const av = (s: Session, fromStep: StepId) => advanceView(s, fromStep, deps.termsUrl);
  if (session.step === "processing") {
    return v(session, {
      messages: ["Video đang xử lý. Ba mẹ chờ mình một chút nhé."],
      buttons: [],
    });
  }
  if (input.type === "image" && session.step !== "photo") return v(session);

  const t = norm(input.text);
  switch (session.step) {
    case "welcome": {
      const start =
        input.buttonId === "start" || t === "1" || t === "bat dau" || t === "choi";
      if (!start) {
        return v(session, {
          messages: [
            session.channel === "messenger"
              ? "Ba mẹ bấm Bắt đầu hoặc gõ 1 giúp mình nhé."
              : "Ba mẹ gõ 1 để bắt đầu giúp mình nhé.",
          ],
        });
      }
      session.step = "consent";
      return v(session);
    }
    case "consent": {
      const choice =
        input.buttonId === "yes" || input.buttonId === "terms" || input.buttonId === "no"
          ? input.buttonId
          : t === "1" || t === "dong y"
            ? "yes"
            : t === "2" || t === "xem dieu khoan" || t === "xem"
              ? "terms"
              : t === "3" || t === "khong" || t === "khong dong y"
                ? "no"
                : null;
      if (choice === "yes") {
        session.fields.consent = true;
        session.fields.consentAt = new Date(deps.now()).toISOString();
        session.step = "baby_name";
        return v(session);
      }
      if (choice === "terms") {
        return v(session);
      }
      if (choice === "no") {
        session.step = "end";
        return v(session);
      }
      return v(session);
    }
    case "baby_name": {
      const name = parseBabyName(input.text ?? "");
      if (!name) {
        return v(session, { messages: [gentleHint("baby_name")] });
      }
      const from = session.step;
      session.fields.babyName = name;
      go(session, "phone");
      return av(session, from);
    }
    case "phone": {
      const phone = parsePhoneVn(input.text ?? "");
      if (!phone) {
        return v(session, { messages: [gentleHint("phone")] });
      }
      {
        const from = session.step;
        session.fields.phone = phone;
        go(session, "gender");
        return av(session, from);
      }
    }
    case "gender": {
      const gender = genderOf(input);
      if (!gender) {
        return v(session, { messages: [gentleHint("gender")] });
      }
      {
        const from = session.step;
        if (session.fields.gender !== gender) session.fields.pairId = null;
        session.fields.gender = gender;
        go(session, "photo");
        return av(session, from);
      }
    }
    case "photo": {
      if (input.type !== "image") {
        return v(session, {
          messages: ["Ba mẹ gửi 1 ảnh mặt bé rõ giúp mình nhé."],
        });
      }
      if (!input.qc || "awsError" in input.qc) {
        return v(session, {
          messages: [
            "Mình chưa kiểm tra được ảnh (lỗi dịch vụ nhận diện). Ba mẹ gửi lại hoặc thử ảnh JPG/PNG khác giúp mình nhé.",
          ],
        });
      }
      if (!input.qc.ok) return failPhoto(session, input.qc.reason);
      if (session.scenario === "error_photo_invalid") {
        const reason = FAKE_REASONS[session.fakeReasonIndex % FAKE_REASONS.length];
        session.fakeReasonIndex += 1;
        return failPhoto(session, reason);
      }
      session.fields.photoOk = true;
      const paired = input.pairId ? pairById(input.pairId) : null;
      session.fields.pairId =
        paired && paired.gender === session.fields.gender ? paired.id : null;
      go(session, "confirm");
      return v(session);
    }
    case "confirm": {
      const editTo: Record<string, StepId> = {
        edit_name: "baby_name",
        edit_phone: "phone",
        edit_gender: "gender",
      };
      if (session.editMenu) {
        const byNum: Record<string, string> = {
          "1": "edit_name",
          "2": "edit_phone",
          "3": "edit_gender",
          "4": "edit_photo",
        };
        const pick = input.buttonId ?? byNum[t];
        if (pick === "edit_photo" || t === "4") {
          session.fields.photoOk = false;
          session.photoFails = 0;
          session.returnTo = "confirm";
          session.editMenu = false;
          session.step = "photo";
          return v(session);
        }
        if (pick && editTo[pick]) {
          session.returnTo = "confirm";
          session.editMenu = false;
          session.step = editTo[pick];
          return v(session);
        }
        return v(session);
      }
      if (input.buttonId === "edit_photo" || t === "3") {
        session.fields.photoOk = false;
        session.photoFails = 0;
        session.returnTo = "confirm";
        session.editMenu = false;
        session.step = "photo";
        return v(session);
      }
      if (input.buttonId === "edit" || t === "2") {
        session.editMenu = true;
        return v(session);
      }
      if (input.buttonId === "confirm" || t === "1" || isAffirmative(input.text ?? "")) {
        return confirmJob(session, deps);
      }
      return v(session, { messages: [gentleHint("confirm")] });
    }
    case "error": {
      const canRetry =
        session.job?.errorCode === "render_fail" && (session.job?.retries ?? 0) < 2;
      if ((input.buttonId === "retry" || t === "1") && canRetry) {
        session.job!.retries += 1;
        session.job!.status = "processing";
        session.job!.errorCode = null;
        session.job!.readyAt = deps.now() + deps.delayMs;
        session.job!.announced = false;
        session.step = "processing";
        return v(session);
      }
      if (input.buttonId === "cs" || t === "2" || (!canRetry && t === "1")) {
        session.step = "cs";
        return v(session);
      }
      if (input.buttonId === "end" || t === "3" || (!canRetry && t === "2")) {
        session.step = "end";
        return v(session);
      }
      return v(session);
    }
    case "result": {
      if (
        input.buttonId === "to_conversion" ||
        t === "1" ||
        isAffirmative(input.text ?? "")
      ) {
        session.step = "conversion";
        return v(session);
      }
      if (input.buttonId === "replay" || t === "2") {
        return v(session, { restart: true });
      }
      return v(session);
    }
    case "conversion": {
      if (input.buttonId === "voucher") {
        const lines = [`Mã dùng thử demo: ${deps.voucherCode}`];
        if (deps.voucherUrl) lines.push(deps.voucherUrl);
        return v(session, { messages: lines });
      }
      if (input.buttonId === "shop") {
        const url = deps.shopUrl || deps.learnMoreUrl;
        return v(session, { messages: [`Ba mẹ mua sắm Huggies tại: ${url}`] });
      }
      if (input.buttonId === "replay") {
        return v(session, { restart: true });
      }
      return v(session);
    }
    default:
      return v(session);
  }
}

/** Skip LLM when the typed answer already fits the current step (faster + no timeout flake). */
function skipAiFor(step: StepId, text: string): boolean {
  const t = text.trim();
  if (step === "confirm" && (isAffirmative(t) || /^\d{1,2}$/.test(t))) return true;
  if (step === "gender" || step === "confirm") {
    return /^\d{1,2}$/.test(t);
  }
  if (step === "phone") {
    return parsePhoneVn(t) != null;
  }
  if (step === "baby_name") {
    if (/,| và /i.test(t)) return false;
    const words = t.split(/\s+/).filter(Boolean);
    if (words.length > 2) return false;
    return parseBabyName(t) != null;
  }
  return false;
}

export async function applyTurn(
  inputSession: Session,
  input: TurnInput,
  deps: MachineDeps,
): Promise<TurnResult> {
  const session = structuredClone(inputSession);
  if (
    session.mode === "flow" &&
    session.ai &&
    deps.extract &&
    input.type === "text" &&
    input.text &&
    COLLECT.includes(session.step) &&
    !skipAiFor(session.step, input.text)
  ) {
    try {
      const from = session.step;
      const extracted = await deps.extract(session.step, input.text, session);
      const applied = applyExtracted(session, extracted);
      if (session.step === "confirm" && extracted.confirm) return confirmJob(session, deps);
      if (applied && session.step !== "confirm") {
        session.step = nextIncomplete(session);
        session.editMenu = false;
        return advanceView(session, from, deps.termsUrl);
      }
      if (!applied) {
        // one soft tip only — avoid stacking tip + full form prompt (feels like a wall)
        return view(session, {
          messages: [extracted.reply ?? gentleHint(session.step)],
        }, deps.termsUrl);
      }
    } catch {
      // LLM timeout / bad JSON → soft Vietnamese re-ask
      return view(session, {
        messages: [gentleHint(session.step)],
      }, deps.termsUrl);
    }
  }
  return applyRigid(session, input, deps);
}

export function settle(inputSession: Session, deps: MachineDeps): TurnResult {
  const session = structuredClone(inputSession);
  if (session.step !== "processing" || !session.job) {
    return {
      session,
      messages: [],
      buttons: [],
      jobId: session.job?.id ?? null,
      restart: false,
    };
  }
  if (deps.now() < session.job.readyAt) {
    return { session, messages: [], buttons: [], jobId: session.job.id, restart: false };
  }
  if (session.scenario === "error_render") {
    session.job.status = "error";
    session.job.errorCode = "render_fail";
    session.job.videoUrl = null;
    session.step = "error";
    return view(session, {}, deps.termsUrl);
  }
  const gender = session.job.genderSnap ?? session.fields.gender;
  const pool = videoPoolForGender(gender, deps);
  const paired = session.job.pairId ? pairById(session.job.pairId) : null;
  const pairedVideo =
    paired && (gender === "boy" || gender === "girl") && paired.gender === gender
      ? paired.video
      : null;
  session.job.fortuneId = deps.pickFortune(FORTUNE_IDS);
  const card = fortuneById(session.job.fortuneId);
  session.job.templateId = `tpl_${session.job.fortuneId}_v1`;
  const name = session.fields.babyName ?? "";
  if (!pairedVideo && pool.length === 0) {
    session.job.videoUrl = null;
    session.job.previewUrl = deps.previewUrl;
    session.job.status = "done";
    session.job.errorCode = null;
    session.step = "result";
    return view(session, {
      messages: [
        `🎉 Quẻ của bé ${name}: ${card.label}\n${card.blessing}\n(Hiện chưa có video demo — ba mẹ xem quẻ và nhận ưu đãi nhé.)`,
      ],
    }, deps.termsUrl);
  }
  session.job.videoUrl = pairedVideo ?? deps.pickVideo(pool);
  session.job.previewUrl = deps.previewUrl;
  session.job.status = "done";
  session.job.errorCode = null;
  session.step = "result";
  return view(session, {
    messages: [
      `🎉 Nhận quẻ nào! Quẻ của bé ${name}: ${card.label}\n${card.blessing}\nBa mẹ xem video khai quẻ bên dưới nhé.`,
    ],
  }, deps.termsUrl);
}
