import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";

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
    expect(chat).toContain("hg-photo-btn");
    expect(chat).toMatch(/disabled=\{busy \|\| photoLocked\}/);
  });

  it("camera sends the bundled demo photo for the chosen gender", () => {
    const chat = readFileSync("app/huggies/HuggiesChat.tsx", "utf8");
    const route = readFileSync("app/api/huggies/message/route.ts", "utf8");
    expect(chat).toMatch(/onClick=\{\(\) => void sendDemoPhoto\(\)\}/);
    expect(chat).toMatch(/pickDemoPair\(gender === "girl" \? "girl" : "boy"\)/);
    expect(chat).toContain("pairId");
    expect(route).toMatch(/pairId: body\.pairId/);
    expect(route).toMatch(/gender: result\.session\.fields\.gender/);
    expect(existsSync("public/huggies/demo-baby-boy.jpg")).toBe(true);
    expect(existsSync("public/huggies/demo-baby-girl.jpg")).toBe(true);
  });

  it("thread children never collapse under flex-shrink", () => {
    const css = readFileSync("app/globals.css", "utf8");
    // .hg-zalo-menu has overflow:hidden, so without this it shrinks to height 0
    // and the options vanish behind the composer.
    expect(css).toMatch(/\.chat-thread > \*\s*\{[^}]*flex-shrink:\s*0/);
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
    expect(chat).toMatch(/zaloMenu = channel === "zalo" && showChips/);
    expect(chat).toContain("hg-zalo-menu");
    expect(chat).toContain("hg-result-video");
  });
});