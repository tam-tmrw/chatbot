import { describe, expect, it } from "vitest";
import { applyTurn, freshSession, settle, type MachineDeps } from "@/lib/sliverspoon/machine";
import type { Session, TurnInput } from "@/lib/sliverspoon/types";

function deps(over: Partial<MachineDeps> = {}): MachineDeps {
  return {
    now: () => 1_700_000_000_000,
    delayMs: 4000,
    videoUrls: ["https://example.com/a.mp4", "https://example.com/b.mp4"],
    pickVideo: (urls) => urls[0] ?? "",
    packshotChicken: "https://example.com/chicken.jpg",
    packshotSalmon: "https://example.com/salmon.jpg",
    ...over,
  };
}

function turn(session: Session, input: TurnInput, d = deps()) {
  return applyTurn(session, input, d);
}

function toPhoto(): Session {
  let s = freshSession("s1");
  s = turn(s, { type: "button", buttonId: "start" }).session;
  s = turn(s, { type: "text", text: "  MochiTheLongName " }).session;
  s = turn(s, { type: "button", buttonId: "consent_yes" }).session;
  return s;
}

describe("sliverspoon machine through photo", () => {
  it("opens on AI Chef's Table", () => {
    const out = turn(freshSession("s1"), { type: "text", text: "hi" });
    expect(out.session.step).toBe("welcome");
    expect(out.messages[0]).toContain("AI Chef's Table");
    expect(out.buttons.map((b) => b.id)).toEqual(["start"]);
  });

  it("asks again for an empty name and cuts a long name to 12 characters", () => {
    const s = turn(freshSession("s1"), { type: "button", buttonId: "start" }).session;
    const empty = turn(s, { type: "text", text: "   " });
    expect(empty.session.step).toBe("name");
    expect(empty.session.fields.catName).toBeNull();
    const named = turn(s, { type: "text", text: "  MochiTheLongName " });
    expect(named.session.fields.catName).toBe("MochiTheLong");
    expect(named.session.step).toBe("consent");
  });

  it("blocks the photo until consent, and decline ends the chat", () => {
    let s = turn(freshSession("s1"), { type: "button", buttonId: "start" }).session;
    s = turn(s, { type: "text", text: "Mochi" }).session;
    const early = turn(s, {
      type: "image",
      qc: { ok: true },
      imageBase64: "aaa",
      mime: "image/png",
    });
    expect(early.session.step).toBe("consent");
    expect(early.session.fields.photoBase64).toBeNull();
    const ended = turn(s, { type: "button", buttonId: "consent_no" });
    expect(ended.session.step).toBe("end");
    expect(ended.messages.join(" ")).toMatch(/won't use a photo/i);
  });

  it("stores a passing photo and stays on a rejected one", () => {
    const photo = toPhoto();
    const bad = turn(photo, { type: "image", qc: { ok: false, reason: "no_cat" } });
    expect(bad.session.step).toBe("photo");
    expect(bad.session.fields.photoBase64).toBeNull();
    expect(bad.messages[0]).toMatch(/one cat/i);
    const aws = turn(photo, { type: "image", qc: { awsError: true } });
    expect(aws.session.step).toBe("photo");
    expect(aws.messages[0]).toMatch(/couldn't check/i);
    const ok = turn(photo, {
      type: "image",
      qc: { ok: true },
      imageBase64: "abc",
      mime: "image/png",
    });
    expect(ok.session.step).toBe("q1");
    expect(ok.session.fields.photoBase64).toBe("abc");
    expect(ok.session.fields.photoMime).toBe("image/png");
  });
});

function toQuiz(): Session {
  return turn(toPhoto(), {
    type: "image",
    qc: { ok: true },
    imageBase64: "abc",
    mime: "image/png",
  }).session;
}

describe("sliverspoon quiz, card, video, voucher", () => {
  it("ignores typed quiz answers and keeps answers when going back", () => {
    const start = toQuiz();
    const typed = turn(start, { type: "text", text: "easy" });
    expect(typed.session.step).toBe("q1");
    expect(typed.messages[0]).toMatch(/Tap one of the cards/);
    const backPhoto = turn(start, { type: "button", buttonId: "back" });
    expect(backPhoto.session.step).toBe("photo");
    expect(backPhoto.session.fields.photoBase64).toBe("abc");
    const onQ3 = turn(turn(start, { type: "button", buttonId: "q1_easy" }).session, {
      type: "button",
      buttonId: "q2_salmon",
    }).session;
    const backQ2 = turn(onQ3, { type: "button", buttonId: "back" });
    expect(backQ2.session.step).toBe("q2");
    expect(backQ2.session.fields.q1).toBe("easy");
    expect(backQ2.session.fields.q2).toBe("salmon");
    const backQ1 = turn(backQ2.session, { type: "button", buttonId: "back" });
    expect(backQ1.session.step).toBe("q1");
    expect(backQ1.session.fields.q1).toBe("easy");
    expect(backQ1.session.fields.q2).toBe("salmon");
  });

  it("shows the salmon packshot when that URL is set", () => {
    let s = toQuiz();
    s = turn(s, { type: "button", buttonId: "q1_easy" }).session;
    const q2 = turn(s, { type: "button", buttonId: "q2_salmon" });
    expect(q2.packshotUrl).toBe("https://example.com/salmon.jpg");
    expect(q2.messages.join("\n")).toContain("Freeze-Dried Salmon");
    const noShot = turn(s, { type: "button", buttonId: "q2_chicken" }, deps({ packshotChicken: null }));
    expect(noShot.packshotUrl).toBeNull();
    expect(noShot.session.step).toBe("q3");
  });

  it("composes the card and picks the injected video", () => {
    let s = toQuiz();
    s = turn(s, { type: "button", buttonId: "q1_easy" }).session;
    s = turn(s, { type: "button", buttonId: "q2_salmon" }).session;
    const card = turn(
      s,
      { type: "button", buttonId: "q3_hungry" },
      deps({ pickVideo: (urls) => urls[1] ?? "" }),
    );
    expect(card.session.step).toBe("rendering");
    expect(card.session.fields.videoUrl).toBe("https://example.com/b.mp4");
    expect(card.session.readyAt).toBe(1_700_000_000_000 + 4000);
    const text = card.messages.join("\n");
    expect(text).toContain("Tonight's guest: MochiTheLong");
    expect(text).toContain("Personality: Easygoing Diner");
    expect(text).toContain("Signature dish: Freeze-Dried Salmon");
    expect(text).toContain("Finishes in seconds");
    expect(text).toContain("Setting: Cozy countryside");
    expect(card.photoUrl).toBe("data:image/png;base64,abc");
    const waiting = settle(card.session, deps());
    expect(waiting.messages).toEqual([]);
    expect(waiting.session.step).toBe("rendering");
    const ready = settle(card.session, deps({ now: () => 1_700_000_000_000 + 4000 }));
    expect(ready.session.step).toBe("video");
    expect(ready.photoUrl).toBeNull();
    expect(ready.videoUrl).toBe("https://example.com/b.mp4");
    expect(ready.buttons.map((b) => b.id)).toEqual([
      "download",
      "share",
      "buy",
      "to_voucher",
      "restart",
    ]);
  });

  it("still shows the card when the video pool is empty", () => {
    let s = toQuiz();
    s = turn(s, { type: "button", buttonId: "q1_selective" }).session;
    s = turn(s, { type: "button", buttonId: "q2_chicken" }).session;
    const card = turn(s, { type: "button", buttonId: "q3_grazer" }, deps({ videoUrls: [] }));
    expect(card.messages.join("\n")).toContain("Selective Foodie");
    expect(card.messages.join("\n")).toContain("Chic French bistro");
    expect(card.messages.join("\n")).toContain("Little bites all day");
    const ready = settle(card.session, deps({ videoUrls: [], now: () => 1_700_000_000_000 + 4000 }));
    expect(ready.session.step).toBe("video");
    expect(ready.photoUrl).toBeNull();
    expect(ready.messages.join(" ")).toMatch(/film isn't ready/i);
    expect(ready.buttons.map((b) => b.id)).toEqual(["restart"]);
  });

  it("re-asks for a voucher until contact and the tick both exist, and does not grow a lead", () => {
    let s = toQuiz();
    s = turn(s, { type: "button", buttonId: "q1_picky" }).session;
    s = turn(s, { type: "button", buttonId: "q2_chicken" }).session;
    s = turn(s, { type: "button", buttonId: "q3_slow" }).session;
    s = settle(s, deps({ now: () => 1_700_000_000_000 + 4000 })).session;
    const voucher = turn(s, { type: "button", buttonId: "to_voucher" }).session;
    expect(voucher.step).toBe("voucher");
    const junk = turn(voucher, { type: "text", text: "hello" });
    expect(junk.session.step).toBe("voucher");
    expect(junk.session.fields.contact).toBeNull();
    const ticked = turn(voucher, { type: "button", buttonId: "voucher_yes" });
    expect(ticked.session.step).toBe("voucher");
    expect(ticked.messages.join(" ")).toMatch(/phone number or email/i);
    const emailed = turn(voucher, { type: "text", text: "chef@example.com" }).session;
    expect(emailed.fields.contact).toBe("chef@example.com");
    expect(emailed.step).toBe("voucher");
    const done = turn(emailed, { type: "button", buttonId: "voucher_yes" });
    expect(done.session.step).toBe("done");
    expect(done.messages.join(" ")).toContain("DEMO-CHEF");
    expect(done.session).not.toHaveProperty("lead");
    const phoneSession = turn(voucher, { type: "text", text: "0901234567" }).session;
    expect(phoneSession.fields.contact).toBe("0901234567");
    expect(turn(phoneSession, { type: "button", buttonId: "voucher_yes" }).session.step).toBe("done");
  });

  it("asks to restart by returning restart true", () => {
    let s = toQuiz();
    s = turn(s, { type: "button", buttonId: "q1_picky" }).session;
    s = turn(s, { type: "button", buttonId: "q2_chicken" }).session;
    s = turn(s, { type: "button", buttonId: "q3_slow" }).session;
    s = settle(s, deps({ now: () => 1_700_000_000_000 + 4000 })).session;
    const out = turn(s, { type: "button", buttonId: "restart" });
    expect(out.restart).toBe(true);
  });
});