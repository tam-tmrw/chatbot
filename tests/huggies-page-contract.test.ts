import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

describe("huggies page contract", () => {
  it("gates on the huggies cookie and posts to the huggies API", () => {
    const page = readFileSync("app/huggies/page.tsx", "utf8");
    const chat = readFileSync("app/huggies/HuggiesChat.tsx", "utf8");
    expect(page).toContain('demo="huggies"');
    expect(page).toContain('cookieName("huggies")');
    expect(chat).toContain("/api/huggies/session");
    expect(chat).toContain("/api/huggies/message");
    expect(chat).toContain("/api/huggies/job");
    expect(chat).toMatch(/JSON\.stringify\(\{\s*channel:/);
  });

  it("locks composer photo until photo step", () => {
    const chat = readFileSync("app/huggies/HuggiesChat.tsx", "utf8");
    expect(chat).toContain("photoLocked");
    expect(chat).toMatch(/photoLocked = step !== "photo"/);
    expect(chat).toMatch(/disabled=\{busy \|\| photoLocked\}/);
  });

  it("camera on all channels; dropzone messenger-only; result embeds video", () => {
    const chat = readFileSync("app/huggies/HuggiesChat.tsx", "utf8");
    expect(chat).toMatch(/showDropzone = step === "photo" && channel === "messenger"/);
    expect(chat).toContain("hg-result-video");
    expect(chat).toMatch(/bubble\.videoUrl/);
    expect(chat).toContain("<video");
  });

  it("pitch is flow-only with chips not messenger-gated", () => {
    const chat = readFileSync("app/huggies/HuggiesChat.tsx", "utf8");
    expect(chat).not.toMatch(/MODE_LABELS|draftMode|AI guide/);
    expect(chat).toMatch(/showChips = buttons\.length > 0/);
    expect(chat).toContain("hg-result-video");
  });
});