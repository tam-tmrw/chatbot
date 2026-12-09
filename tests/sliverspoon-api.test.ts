import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/sliverspoon/rekognition", () => ({
  detectCatFacts: vi.fn(async () => ({
    catCount: 1,
    catConfidence: 99,
    boxArea: 0.5,
    faceCount: 0,
    nsfw: false,
    sharpness: 0,
    brightness: 0,
  })),
}));

import { GET as getJob } from "@/app/api/sliverspoon/job/route";
import { POST as postMessage } from "@/app/api/sliverspoon/message/route";
import { POST as createSession } from "@/app/api/sliverspoon/session/route";
import { resetSliverSpoonStore } from "@/lib/sliverspoon/store";

function authed(url: string, body?: unknown) {
  return new Request(url, {
    method: body ? "POST" : "GET",
    headers: {
      "content-type": "application/json",
      cookie: "vi_demo_sliverspoon=1",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}

const png = Buffer.alloc(24);
png.set([137, 80, 78, 71, 13, 10, 26, 10], 0);

async function toPhoto(sessionId: string) {
  await postMessage(authed("http://localhost/api/sliverspoon/message", { sessionId, type: "button", buttonId: "start" }));
  await postMessage(authed("http://localhost/api/sliverspoon/message", { sessionId, type: "text", text: "Mochi" }));
  await postMessage(authed("http://localhost/api/sliverspoon/message", { sessionId, type: "button", buttonId: "consent_yes" }));
}

describe("sliverspoon API", () => {
  beforeEach(async () => {
    const { detectCatFacts } = await import("@/lib/sliverspoon/rekognition");
    vi.mocked(detectCatFacts).mockClear();
    vi.mocked(detectCatFacts).mockResolvedValue({
      catCount: 1,
      catConfidence: 99,
      boxArea: 0.5,
      faceCount: 0,
      nsfw: false,
      sharpness: 0,
      brightness: 0,
    });
    resetSliverSpoonStore();
    delete process.env.SLIVERSPOON_REKOGNITION_SOFT;
    process.env.SLIVERSPOON_DELAY_MS = "0";
    process.env.SLIVERSPOON_VIDEO_URLS = "https://example.com/a.mp4";
  });

  it("rejects a session create without the cookie", async () => {
    const res = await createSession(
      new Request("http://localhost/api/sliverspoon/session", { method: "POST", body: "{}" }),
    );
    expect(res.status).toBe(401);
  });

  it("does not call Rekognition for a photo sent before the photo step", async () => {
    const created = await createSession(authed("http://localhost/api/sliverspoon/session", {}));
    const { sessionId } = await created.json();
    const photo = await postMessage(
      authed("http://localhost/api/sliverspoon/message", {
        sessionId,
        type: "image",
        mime: "image/png",
        imageBase64: png.toString("base64"),
      }),
    );
    const { detectCatFacts } = await import("@/lib/sliverspoon/rekognition");
    expect(detectCatFacts).not.toHaveBeenCalled();
    const body = await photo.json();
    expect(body.step).toBe("welcome");
  });

  it("stays on photo when the cat check fails", async () => {
    const { detectCatFacts } = await import("@/lib/sliverspoon/rekognition");
    vi.mocked(detectCatFacts).mockResolvedValueOnce({
      catCount: 0,
      catConfidence: 0,
      boxArea: 0,
      faceCount: 0,
      nsfw: false,
      sharpness: 0,
      brightness: 0,
    });
    const created = await createSession(authed("http://localhost/api/sliverspoon/session", {}));
    const { sessionId } = await created.json();
    await toPhoto(sessionId);
    const photo = await postMessage(
      authed("http://localhost/api/sliverspoon/message", {
        sessionId,
        type: "image",
        mime: "image/png",
        imageBase64: png.toString("base64"),
      }),
    );
    const body = await photo.json();
    expect(body.step).toBe("photo");
    expect(body.messages.join(" ")).toMatch(/one cat/i);
  });

  it("soft-accepts an AWS throw into the quiz", async () => {
    const { detectCatFacts } = await import("@/lib/sliverspoon/rekognition");
    vi.mocked(detectCatFacts).mockRejectedValueOnce(new Error("security token"));
    const created = await createSession(authed("http://localhost/api/sliverspoon/session", {}));
    const { sessionId } = await created.json();
    await toPhoto(sessionId);
    const photo = await postMessage(
      authed("http://localhost/api/sliverspoon/message", {
        sessionId,
        type: "image",
        mime: "image/jpeg",
        imageBase64: png.toString("base64"),
      }),
    );
    const body = await photo.json();
    expect(body.step).toBe("q1");
  });

  it("stays on photo when soft mode is off", async () => {
    process.env.SLIVERSPOON_REKOGNITION_SOFT = "0";
    const { detectCatFacts } = await import("@/lib/sliverspoon/rekognition");
    vi.mocked(detectCatFacts).mockRejectedValueOnce(new Error("timeout"));
    const created = await createSession(authed("http://localhost/api/sliverspoon/session", {}));
    const { sessionId } = await created.json();
    await toPhoto(sessionId);
    const photo = await postMessage(
      authed("http://localhost/api/sliverspoon/message", {
        sessionId,
        type: "image",
        mime: "image/jpeg",
        imageBase64: png.toString("base64"),
      }),
    );
    const body = await photo.json();
    expect(body.step).toBe("photo");
    expect(body.messages.join(" ")).toMatch(/couldn't check/i);
  });

  it("returns 404 for an unknown job and no messages before rendering", async () => {
    const missing = await getJob(authed("http://localhost/api/sliverspoon/job?sessionId=nope"));
    expect(missing.status).toBe(404);
    const created = await createSession(authed("http://localhost/api/sliverspoon/session", {}));
    const { sessionId } = await created.json();
    const early = await getJob(authed(`http://localhost/api/sliverspoon/job?sessionId=${sessionId}`));
    const body = await early.json();
    expect(early.status).toBe(200);
    expect(body.step).toBe("welcome");
    expect(body.messages).toEqual([]);
  });
});