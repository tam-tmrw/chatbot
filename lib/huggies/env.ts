import { getLlmProvider } from "@/lib/llm";
import type { GuideDeps } from "@/lib/huggies/agent";
import { extractContextFrom, extractFields } from "@/lib/huggies/ai";
import type { FortuneId } from "@/lib/huggies/fortunes";
import { FORTUNE_IDS } from "@/lib/huggies/fortunes";
import type { MachineDeps } from "@/lib/huggies/machine";
import type { Session, StepId } from "@/lib/huggies/types";

function csvUrls(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((url) => url.trim())
    .filter(Boolean);
}

/** Dynamic key — avoids Next.js build-time inlining of process.env.HUGGIES_*. */
function envCsv(name: string): string[] {
  return csvUrls(process.env[name]);
}

function envStr(name: string): string | undefined {
  return process.env[name];
}

/** Shared / unspecified-gender fallback. */
export function videoUrlsFromEnv(): string[] {
  return envCsv("HUGGIES_VIDEO_URLS");
}

export function videoUrlsBoyFromEnv(): string[] {
  return envCsv("HUGGIES_VIDEO_URLS_BOY");
}

export function videoUrlsGirlFromEnv(): string[] {
  return envCsv("HUGGIES_VIDEO_URLS_GIRL");
}

export function huggiesDeps(ai: boolean): MachineDeps {
  return {
    now: () => Date.now(),
    delayMs: Number(process.env.HUGGIES_DELAY_MS ?? 3000),
    newJobId: () => "job_" + crypto.randomUUID(),
    videoUrls: videoUrlsFromEnv(),
    videoUrlsBoy: videoUrlsBoyFromEnv(),
    videoUrlsGirl: videoUrlsGirlFromEnv(),
    pickVideo: (urls) => urls[Math.floor(Math.random() * urls.length)] ?? "",
    previewUrl: process.env.HUGGIES_PREVIEW_URL || null,
    learnMoreUrl: process.env.HUGGIES_LEARN_MORE_URL || "#",
    termsUrl: process.env.HUGGIES_TERMS_URL || "#",
    pickFortune: (ids: FortuneId[]) =>
      ids[Math.floor(Math.random() * ids.length)] ?? FORTUNE_IDS[0],
    voucherCode: envStr("HUGGIES_VOUCHER_CODE") || "HUGGIES-TET-DEMO",
    voucherUrl: envStr("HUGGIES_VOUCHER_URL") || null,
    shopUrl:
      envStr("HUGGIES_SHOP_URL") ||
      process.env.HUGGIES_LEARN_MORE_URL ||
      "#",
    extract: ai
      ? (step: StepId, text: string, session: Session) => {
          return extractFields(
            getLlmProvider(),
            step,
            text,
            undefined,
            extractContextFrom(session),
          );
        }
      : undefined,
  };
}

export function huggiesGuideDeps(): GuideDeps {
  const base = huggiesDeps(false);
  return {
    ...base,
    guideTimeoutMs: Number(process.env.HUGGIES_GUIDE_TIMEOUT_MS ?? 5000),
    guideChat: (messages) => getLlmProvider().chat(messages),
  };
}
