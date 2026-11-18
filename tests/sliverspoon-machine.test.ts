import { describe, expect, it } from "vitest";
import { applyTurn, freshSession, type MachineDeps } from "@/lib/sliverspoon/machine";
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