import type { CatFacts, QcReason } from "@/lib/sliverspoon/types";

export const CAT_QC = {
  minConfidence: 80,
  minBoxArea: 0.15,
  minSharpness: 12,
  minBrightness: 30,
  maxBytes: 5_000_000,
};

export function judgeCat(
  facts: CatFacts,
): { ok: true } | { ok: false; reason: QcReason } {
  const t = CAT_QC;
  if (facts.catCount <= 0) return { ok: false, reason: "no_cat" };
  if (facts.catCount > 1) return { ok: false, reason: "multi_cat" };
  if (facts.faceCount > 0) return { ok: false, reason: "human_face" };
  if (facts.nsfw) return { ok: false, reason: "nsfw" };
  if (facts.catConfidence < t.minConfidence) return { ok: false, reason: "no_cat" };
  if (facts.boxArea < t.minBoxArea) return { ok: false, reason: "cat_too_small" };
  if (facts.sharpness < t.minSharpness) return { ok: false, reason: "blurry" };
  if (facts.brightness < t.minBrightness) return { ok: false, reason: "too_dark" };
  return { ok: true };
}