import {
  DetectFacesCommand,
  DetectLabelsCommand,
  DetectModerationLabelsCommand,
} from "@aws-sdk/client-rekognition";
import { describe, expect, it } from "vitest";
import { frameStats } from "@/lib/sliverspoon/frame";
import { detectCatFacts } from "@/lib/sliverspoon/rekognition";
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

describe("detectCatFacts", () => {
  it("maps one cat box, zero faces, and a moderation hit", async () => {
    const send = async (cmd: unknown) => {
      if (cmd instanceof DetectLabelsCommand) {
        return {
          Labels: [
            {
              Name: "Cat",
              Confidence: 96,
              Instances: [{ BoundingBox: { Width: 0.5, Height: 0.4 } }],
            },
          ],
        };
      }
      if (cmd instanceof DetectFacesCommand) return { FaceDetails: [] };
      if (cmd instanceof DetectModerationLabelsCommand) {
        return { ModerationLabels: [{ Name: "Explicit", Confidence: 80 }] };
      }
      return {};
    };
    const facts = await detectCatFacts(new Uint8Array([1]), { send });
    expect(facts.catCount).toBe(1);
    expect(facts.catConfidence).toBe(96);
    expect(facts.boxArea).toBeCloseTo(0.2);
    expect(facts.faceCount).toBe(0);
    expect(facts.nsfw).toBe(true);
    expect(facts.sharpness).toBe(0);
    expect(facts.brightness).toBe(0);
  });

  it("counts a cat label with no box as one full-frame cat, and two boxes as two cats", async () => {
    const bare = await detectCatFacts(new Uint8Array([1]), {
      send: async (cmd: unknown) => {
        if (cmd instanceof DetectLabelsCommand) {
          return { Labels: [{ Name: "Cat", Confidence: 90, Instances: [] }] };
        }
        return {};
      },
    });
    expect(bare.catCount).toBe(1);
    expect(bare.boxArea).toBe(1);
    const multi = await detectCatFacts(new Uint8Array([1]), {
      send: async (cmd: unknown) => {
        if (cmd instanceof DetectLabelsCommand) {
          return {
            Labels: [
              {
                Name: "Cat",
                Confidence: 90,
                Instances: [
                  { BoundingBox: { Width: 0.2, Height: 0.2 } },
                  { BoundingBox: { Width: 0.3, Height: 0.3 } },
                ],
              },
            ],
          };
        }
        return {};
      },
    });
    expect(multi.catCount).toBe(2);
  });
});