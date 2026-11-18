import { describe, expect, it } from "vitest";
import { frameStats } from "@/lib/sliverspoon/frame";
import { CAT_QC, judgeCat } from "@/lib/sliverspoon/qc";
import type { CatFacts } from "@/lib/sliverspoon/types";

function facts(over: Partial<CatFacts> = {}): CatFacts {
  return {
    catCount: 1,
    catConfidence: 99,
    boxArea: 0.4,
    faceCount: 0,
    nsfw: false,
    sharpness: 40,
    brightness: 50,
    ...over,
  };
}

describe("judgeCat", () => {
  it("passes a clear single cat", () => {
    expect(judgeCat(facts())).toEqual({ ok: true });
  });

  it("rejects each spec reason", () => {
    expect(judgeCat(facts({ catCount: 0 }))).toEqual({ ok: false, reason: "no_cat" });
    expect(judgeCat(facts({ catCount: 2 }))).toEqual({ ok: false, reason: "multi_cat" });
    expect(judgeCat(facts({ faceCount: 1 }))).toEqual({ ok: false, reason: "human_face" });
    expect(judgeCat(facts({ nsfw: true }))).toEqual({ ok: false, reason: "nsfw" });
    expect(judgeCat(facts({ catConfidence: CAT_QC.minConfidence - 1 }))).toEqual({
      ok: false,
      reason: "no_cat",
    });
    expect(judgeCat(facts({ boxArea: CAT_QC.minBoxArea - 0.01 }))).toEqual({
      ok: false,
      reason: "cat_too_small",
    });
    expect(judgeCat(facts({ sharpness: CAT_QC.minSharpness - 1 }))).toEqual({
      ok: false,
      reason: "blurry",
    });
    expect(judgeCat(facts({ brightness: CAT_QC.minBrightness - 1 }))).toEqual({
      ok: false,
      reason: "too_dark",
    });
  });
});

describe("frameStats", () => {
  it("returns null when the buffer length does not match the grid", () => {
    expect(frameStats(new Uint8Array(3), 1, 1)).toBeNull();
  });

  it("scores a white pixel and a black pixel at brightness 50 and sharpness 50", () => {
    const rgba = new Uint8Array([255, 255, 255, 255, 0, 0, 0, 255]);
    const stats = frameStats(rgba, 2, 1);
    expect(stats?.brightness).toBeCloseTo(50, 5);
    expect(stats?.sharpness).toBeCloseTo(50, 5);
  });
});