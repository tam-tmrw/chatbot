import { describe, expect, it, vi } from "vitest";
import {
  applyTurn,
  freshSession,
  settle,
  type MachineDeps,
} from "@/lib/huggies/machine";
import { FORTUNE_IDS } from "@/lib/huggies/fortunes";
import { promptFor } from "@/lib/huggies/copy";
import type { Session } from "@/lib/huggies/types";

function deps(over: Partial<MachineDeps> = {}): MachineDeps {
  return {
    now: () => 1_700_000_000_000,
    delayMs: 3000,
    newJobId: () => "job_1",
    videoUrls: ["https://s3.example/a.mp4"],
    pickVideo: (urls) => urls[0],
    previewUrl: "https://s3.example/preview.jpg",
    learnMoreUrl: "https://huggies.example",
    termsUrl: "https://terms.example",
    pickFortune: (ids) => ids[0] ?? FORTUNE_IDS[0],
    shopUrl: "https://shop.example",
    voucherCode: "HUGGIES-TET-DEMO",
    voucherUrl: null,
    ...over,
  };
}

async function say(session: Session, text: string, d = deps()) {
  return applyTurn(session, { type: "text", text }, d);
}

async function toConfirm() {
  let s = freshSession({
    id: "s1",
    scenario: "success",
    mode: "flow",
    termsVersion: "huggies-video-2026-11",
  });
  const rigid = deps({ extract: undefined });
  for (const text of ["1", "1", "Bin", "0901234567", "1"]) {
    s = (await say(s, text, rigid)).session;
  }
  const photo = await applyTurn(
    s,
    { type: "image", qc: { ok: true } },
    rigid,
  );
  expect(photo.session.step).toBe("confirm");
  return photo.session;
}

describe("huggies machine", () => {
  it("walks flow rigid path from welcome to confirm with numbers", async () => {
    const session = await toConfirm();
    expect(session.fields.babyName).toBe("Bin");
    expect(session.fields.phone).toBe("0901234567");
    expect(session.fields.gender).toBe("boy");
    expect(session.fields.photoOk).toBe(true);
  });

  it("does not overwrite babyName on phone when extract mislabels", async () => {
    const extract = vi.fn(async () => ({
      babyName: "Wrong",
      phone: "0909999888",
    }));
    let s = freshSession({
      id: "s1",
      scenario: "success",
      mode: "flow",
      termsVersion: "huggies-video-2026-11",
    });
    s = (await say(s, "1")).session;
    s = (await say(s, "1")).session;
    s.fields.babyName = "Bé Bình";
    s.step = "phone";
    const out = await applyTurn(s, { type: "text", text: "sai số" }, deps({ extract }));
    expect(out.session.fields.babyName).toBe("Bé Bình");
    expect(out.session.fields.phone).toBe("0909999888");
  });

  it("jumps to the next missing field when extract fills several", async () => {
    const extract = vi.fn(async () => ({
      babyName: "Bin",
      gender: "boy" as const,
      reply: "dạ",
    }));
    let s = freshSession({
      id: "s1",
      scenario: "success",
      mode: "flow",
      termsVersion: "huggies-video-2026-11",
    });
    s = (await say(s, "1")).session;
    s = (await say(s, "1")).session;
    const out = await applyTurn(
      s,
      { type: "text", text: "bé tên Bin, con trai, thích xe" },
      deps({ extract }),
    );
    expect(out.session.step).toBe("phone");
    expect(out.session.fields.gender).toBe("boy");
    expect(out.messages.join(" ")).not.toContain("dạ");
  });

  it("re-asks the step when extract throws on a multi-field sentence", async () => {
    const extract = vi.fn(async () => {
      throw new Error("bad json");
    });
    let s = freshSession({
      id: "s1",
      scenario: "success",
      mode: "flow",
      termsVersion: "huggies-video-2026-11",
    });
    s = (await say(s, "1")).session;
    s = (await say(s, "1")).session;
    const out = await applyTurn(
      s,
      { type: "text", text: "bé nhà mình tên Bin, con trai" },
      deps({ extract }),
    );
    expect(extract).toHaveBeenCalled();
    expect(out.session.step).toBe("baby_name");
    expect(out.session.fields.babyName).toBeNull();
    expect(out.messages.join(" ")).not.toMatch(/chưa nghe rõ/i);
    expect(out.messages.join(" ")).toMatch(/tên/i);
  });

  it("skips LLM for a bare baby name like Téo", async () => {
    const extract = vi.fn(async () => {
      throw new Error("should not run");
    });
    let s = freshSession({
      id: "s1",
      scenario: "success",
      mode: "flow",
      termsVersion: "huggies-video-2026-11",
    });
    s = (await say(s, "1")).session;
    s = (await say(s, "1")).session;
    const out = await applyTurn(s, { type: "text", text: "Téo" }, deps({ extract }));
    expect(extract).not.toHaveBeenCalled();
    expect(out.session.fields.babyName).toBe("Téo");
    expect(out.session.step).toBe("phone");
  });

  it("accepts VN phone on phone step without LLM", async () => {
    const extract = vi.fn(async () => {
      throw new Error("should not run");
    });
    let s = freshSession({
      id: "s1",
      scenario: "success",
      mode: "flow",
      termsVersion: "huggies-video-2026-11",
    });
    s = (await say(s, "1")).session;
    s = (await say(s, "1")).session;
    s = (await say(s, "Tủn")).session;
    expect(s.step).toBe("phone");
    const out = await applyTurn(
      s,
      { type: "text", text: "+84 901 234 567" },
      deps({ extract }),
    );
    expect(extract).not.toHaveBeenCalled();
    expect(out.session.fields.phone).toBe("0901234567");
    expect(out.session.step).toBe("gender");
  });

  it("creates one job and one stable video url", async () => {
    const pickVideo = vi.fn((urls: string[]) => urls[0]);
    const d = deps({ pickVideo, videoUrls: ["https://s3.example/a.mp4", "https://s3.example/b.mp4"] });
    const ready = await toConfirm();
    const first = await applyTurn(ready, { type: "text", text: "1" }, d);
    const second = await applyTurn(first.session, { type: "text", text: "1" }, d);
    expect(first.jobId).toBe("job_1");
    expect(second.jobId).toBe("job_1");
    expect(second.session.job?.readyAt).toBe(first.session.job?.readyAt);
    const done = settle(
      first.session,
      deps({ ...d, now: () => 1_700_000_000_000 + 3000 }),
    );
    const again = settle(done.session, deps({ ...d, now: () => 1_700_000_000_000 + 9000 }));
    expect(done.session.step).toBe("result");
    expect(done.session.job?.videoUrl).toBe("https://s3.example/a.mp4");
    expect(again.session.job?.videoUrl).toBe(done.session.job?.videoUrl);
    expect(pickVideo).toHaveBeenCalledTimes(1);
  });

  it("picks result video from gender pool", async () => {
    const pickVideo = vi.fn((urls: string[]) => urls[0]);
    const d = deps({
      pickVideo,
      videoUrls: ["https://s3.example/fallback.mp4"],
      videoUrlsBoy: ["https://s3.example/boy.mp4"],
      videoUrlsGirl: ["https://s3.example/girl.mp4"],
    });
    const ready = await toConfirm(); // gender path uses "1" → boy
    expect(ready.fields.gender).toBe("boy");
    const started = await applyTurn(ready, { type: "text", text: "1" }, d);
    const done = settle(
      started.session,
      deps({ ...d, now: () => 1_700_000_000_000 + 3000 }),
    );
    expect(done.session.job?.videoUrl).toBe("https://s3.example/boy.mp4");
    expect(pickVideo).toHaveBeenCalledWith(["https://s3.example/boy.mp4"]);

    const girlReady = structuredClone(ready);
    girlReady.fields.gender = "girl";
    girlReady.job = null;
    const girlStarted = await applyTurn(girlReady, { type: "text", text: "1" }, d);
    const girlDone = settle(
      girlStarted.session,
      deps({ ...d, now: () => 1_700_000_000_000 + 3000 }),
    );
    expect(girlDone.session.job?.videoUrl).toBe("https://s3.example/girl.mp4");
  });

  it("force-fails a passing photo three times then hands off without a job", async () => {
    let s = freshSession({
      id: "s1",
      scenario: "error_photo_invalid",
      mode: "flow",
      termsVersion: "huggies-video-2026-11",
    });
    for (const text of ["1", "1", "Bin", "0901234567", "1"]) {
      s = (await say(s, text)).session;
    }
    expect(s.step).toBe("photo");
    for (let i = 0; i < 2; i += 1) {
      const out = await applyTurn(s, { type: "image", qc: { ok: true } }, deps());
      expect(out.session.step).toBe("photo");
      expect(out.session.job).toBeNull();
      s = out.session;
    }
    const last = await applyTurn(s, { type: "image", qc: { ok: true } }, deps());
    expect(last.session.step).toBe("cs");
    expect(last.session.job).toBeNull();
    expect(last.session.photoFails).toBe(3);
  });

  it("counts a real QC miss and ignores an AWS error", async () => {
    let s = freshSession({
      id: "s1",
      scenario: "success",
      mode: "flow",
      termsVersion: "huggies-video-2026-11",
    });
    for (const text of ["1", "1", "Bin", "0901234567", "1"]) {
      s = (await say(s, text)).session;
    }
    const aws = await applyTurn(s, { type: "image", qc: { awsError: true } }, deps());
    expect(aws.session.photoFails).toBe(0);
    const bad = await applyTurn(
      aws.session,
      { type: "image", qc: { ok: false, reason: "multi_face" } },
      deps(),
    );
    expect(bad.session.photoFails).toBe(1);
    expect(bad.messages.join(" ")).toContain("nhiều hơn 1 khuôn mặt");
    const typed = await applyTurn(bad.session, { type: "text", text: "hello" }, deps());
    expect(typed.session.photoFails).toBe(1);
  });

  it("fails render twice on retry and then removes retry", async () => {
    let s = await toConfirm();
    s.channel = "messenger";
    s.scenario = "error_render";
    s = (await applyTurn(s, { type: "text", text: "1" }, deps())).session;
    const clock = { t: 1_700_000_000_000 + 3000 };
    let out = settle(s, deps({ now: () => clock.t }));
    expect(out.session.step).toBe("error");
    expect(out.buttons.map((b) => b.id)).toContain("retry");
    out = await applyTurn(out.session, { type: "button", buttonId: "retry" }, deps());
    clock.t += 3000;
    out = settle(out.session, deps({ now: () => clock.t }));
    expect(out.buttons.map((b) => b.id)).toContain("retry");
    out = await applyTurn(out.session, { type: "button", buttonId: "retry" }, deps());
    clock.t += 3000;
    out = settle(out.session, deps({ now: () => clock.t }));
    expect(out.session.job?.retries).toBe(2);
    expect(out.session.job?.errorCode).toBe("render_fail");
    expect(out.buttons.map((b) => b.id)).not.toContain("retry");
    expect(out.buttons.map((b) => b.id)).toContain("cs");
  });

  it("guide welcome is free-text without numbered start", async () => {
    const { promptFor } = await import("@/lib/huggies/copy");
    const { freshSession } = await import("@/lib/huggies/machine");
    const s = freshSession({ id: "gw", mode: "guide", termsVersion: "t" });
    const p = promptFor(s);
    expect(p.text).not.toMatch(/gõ số|1\.\s/);
    expect(p.text).toMatch(/Huggies|chiến dịch|ba mẹ/i);
    expect(p.text).toMatch(/bắt đầu|điều khoản|ảnh/i);
    expect(p.buttons).toEqual([]);
  });

  it("consent prompt includes terms URL and phone purpose", async () => {
    const s = freshSession({
      id: "consent-url",
      scenario: "success",
      mode: "flow",
      termsVersion: "t",
    });
    const started = await applyTurn(s, { type: "button", buttonId: "start" }, deps());
    expect(started.session.step).toBe("consent");
    expect(started.messages.join("\n")).toContain("https://terms.example");
    expect(started.messages.join("\n")).toMatch(/SĐT|ưu đãi dùng thử/i);
  });

  it("edit menu edit_photo goes to photo with returnTo confirm", async () => {
    let s = await toConfirm();
    const rigid = deps({ extract: undefined });
    s = (await applyTurn(s, { type: "button", buttonId: "edit" }, rigid)).session;
    expect(s.editMenu).toBe(true);
    const out = await applyTurn(s, { type: "button", buttonId: "edit_photo" }, rigid);
    expect(out.session.step).toBe("photo");
    expect(out.session.fields.photoOk).toBe(false);
    expect(out.session.returnTo).toBe("confirm");
  });

  it("zalo surface returns chip buttons like other channels", async () => {
    const { promptFor } = await import("@/lib/huggies/copy");
    const s = freshSession({
      id: "z1",
      scenario: "success",
      channel: "zalo",
      mode: "flow",
      termsVersion: "huggies-video-2026-11",
    });
    const welcome = promptFor(s);
    expect(welcome.buttons.map((b) => b.id)).toContain("start");
    expect(welcome.text).not.toMatch(/gõ số tương ứng/i);
    const started = await applyTurn(s, { type: "button", buttonId: "start" }, deps());
    const consent = promptFor(started.session, { termsUrl: deps().termsUrl });
    expect(consent.buttons.map((b) => b.id)).toContain("yes");
    expect(consent.text).toContain(deps().termsUrl);
    expect(consent.text).not.toMatch(/1\.\s*.*Đồng ý/);
  });

  it("wires result to_conversion and voucher on conversion step", async () => {
    const ready = await toConfirm();
    let s = (await applyTurn(ready, { type: "text", text: "1" }, deps())).session;
    s = settle(s, deps({ now: () => 1_700_000_000_000 + 3000 })).session;
    expect(s.step).toBe("result");
    s = (await applyTurn(s, { type: "button", buttonId: "to_conversion" }, deps())).session;
    expect(s.step).toBe("conversion");
    expect(promptFor(s).buttons.map((b) => b.id)).toEqual(["voucher", "shop", "replay"]);
    const v = await applyTurn(s, { type: "button", buttonId: "voucher" }, deps());
    expect(v.messages.join("\n")).toMatch(/HUGGIES-TET-DEMO/);
    const shop = await applyTurn(s, { type: "button", buttonId: "shop" }, deps());
    expect(shop.messages.join("\n")).toMatch(/https:\/\/shop\.example/);
  });

  it("empty video pool still reveals fortune at result", async () => {
    const ready = await toConfirm();
    const d = deps({
      videoUrls: [],
      videoUrlsBoy: [],
      videoUrlsGirl: [],
    });
    const started = await applyTurn(ready, { type: "text", text: "1" }, d);
    const done = settle(started.session, {
      ...d,
      now: () => 1_700_000_000_000 + 3000,
    });
    expect(done.session.step).toBe("result");
    expect(done.session.job?.fortuneId).toBe("hau_an");
    expect(done.session.job?.videoUrl).toBeNull();
    expect(done.session.job?.errorCode).toBeNull();
    expect(done.messages.join("\n")).toMatch(/Quẻ BÉ HÁU ĂN/);
    expect(done.messages.join(" ")).not.toContain("Error:");
  });

  it("settles with fortune copy and girl pool video", async () => {
    const rigid = deps({ extract: undefined });
    let s = freshSession({
      id: "s-girl",
      scenario: "success",
      mode: "flow",
      termsVersion: "huggies-video-2026-11",
    });
    for (const text of ["1", "1", "Bin", "0901234567", "2"]) {
      s = (await say(s, text, rigid)).session;
    }
    s = (
      await applyTurn(s, { type: "image", qc: { ok: true } }, rigid)
    ).session;
    const d = deps({
      videoUrls: ["https://s3.example/fallback.mp4"],
      videoUrlsBoy: ["https://s3.example/boy.mp4"],
      videoUrlsGirl: ["https://s3.example/girl.mp4"],
    });
    const started = await applyTurn(s, { type: "button", buttonId: "confirm" }, d);
    const done = settle(started.session, {
      ...d,
      now: () => 1_700_000_000_000 + 3000,
    });
    expect(done.session.step).toBe("result");
    expect(done.session.job?.fortuneId).toBe("hau_an");
    expect(done.session.job?.videoUrl).toBe("https://s3.example/girl.mp4");
    expect(done.messages.join("\n")).toMatch(/Quẻ BÉ HÁU ĂN/);
  });
});
