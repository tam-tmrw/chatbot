# SliverSpoon AI Chef's Table Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship an English pitch chat at `/sliverspoon` that collects a cat name, a consented photo, and three quiz answers, then shows a composed menu card and a random pre-rendered video.

**Architecture:** A new `lib/sliverspoon/` module with a pure `applyTurn` and `judgeCat`. The message route is the only place that calls Rekognition. Sessions sit in their own in-memory Map. No LLM, no MySQL, no worker.

**Tech Stack:** Next.js 15 App Router, TypeScript, Vitest, existing `@aws-sdk/client-rekognition`, existing `DemoGate`.

**Spec:** `docs/superpowers/specs/2026-11-18-sliverspoon-pitch-design.md`

## Global Constraints

- Route is `/sliverspoon`. Opening line is `AI Chef's Table`.
- Assistant copy is English.
- Card is the lookup table in spec §4.3. Do not write 18 paragraphs.
- Only Q2 selects the product. The Q1 setting is text on the card. The mp4 does not change with Q1.
- Video is a random pick from `SLIVERSPOON_VIDEO_URLS` (one or two URLs).
- Photo bytes stay on the in-memory session for the card. They never go to an LLM, disk, or MySQL.
- Image-use consent is a hard step. Declining ends the chat. Consent is not stored.
- Voucher needs a phone or an email, plus a tick. The reply is the fake code `DEMO-CHEF`. No lead field and no database write.
- Cat name is trimmed and truncated to 12 characters.
- `SLIVERSPOON_REKOGNITION_SOFT` unset, or any value other than `0`, turns an AWS throw into `{ ok: true }`. `0` stays on the photo step.
- Env keys are read as `process.env[name]`, not as dotted properties.
- Do not edit `lib/huggies/*`, Hyundai chat, or the MySQL schema.
- Do not edit `.worktrees/`.
- After code changes: `graphify update .`

## File map

| File | Responsibility |
|------|----------------|
| `lib/sliverspoon/types.ts` | `Session`, steps, quiz ids, `QcOutcome`, `TurnInput`, `TurnResult`, `CatFacts` |
| `lib/sliverspoon/qc.ts` | `CAT_QC` and pure `judgeCat` |
| `lib/sliverspoon/frame.ts` | Pure `frameStats` on RGBA pixels |
| `lib/sliverspoon/copy.ts` | English prompts, QC lines, card text |
| `lib/sliverspoon/machine.ts` | `freshSession`, `applyTurn`, `settle` |
| `lib/sliverspoon/rekognition.ts` | `detectCatFacts` (labels, faces, moderation) |
| `lib/sliverspoon/store.ts` | In-memory session Map |
| `lib/sliverspoon/env.ts` | Dynamic `SLIVERSPOON_*` readers and `sliverSpoonDeps` |
| `app/api/sliverspoon/session/route.ts` | Create a session |
| `app/api/sliverspoon/message/route.ts` | Turns, file checks, Rekognition, frame stats |
| `app/api/sliverspoon/job/route.ts` | `settle` poll |
| `app/sliverspoon/page.tsx` | Gate plus chat |
| `app/sliverspoon/SliverSpoonChat.tsx` | Bubbles, quiz buttons, photo upload, poll |
| `lib/demo-access.ts` | Add `sliverspoon` to `DemoId` |
| `app/api/demo-access/route.ts` | Accept that demo id |
| `app/components/DemoGate.tsx` | Label `AI Chef's Table` |
| `.env.example` | Empty placeholders |
| `tests/sliverspoon-qc.test.ts` | `judgeCat`, `frameStats`, `detectCatFacts` |
| `tests/sliverspoon-machine.test.ts` | Step machine |
| `tests/sliverspoon-api.test.ts` | Cookie, photo gate, soft AWS, job poll |
| `tests/demo-access.test.ts` | Cookie name for the new demo |

---

### Task 1: Cat facts, frame stats, and judgeCat

**Files:**
- Create: `lib/sliverspoon/types.ts`
- Create: `lib/sliverspoon/qc.ts`
- Create: `lib/sliverspoon/frame.ts`
- Test: `tests/sliverspoon-qc.test.ts`

**Interfaces:**
- Consumes: nothing
- Produces:
  - `CatFacts`, `QcReason`, `QcOutcome` from `lib/sliverspoon/types.ts`
  - `CAT_QC` and `judgeCat(facts: CatFacts): { ok: true } | { ok: false; reason: QcReason }`
  - `frameStats(rgba: Uint8Array, width: number, height: number): { brightness: number; sharpness: number } | null`
  - Luma is `0.2126*r + 0.7152*g + 0.0722*b`. Brightness is `mean(luma) / 255 * 100`. Sharpness is `stdev(luma) / 255 * 100` using the population stdev (divide by pixel count, not count-1).

- [ ] **Step 1: Write the failing test**

Create `tests/sliverspoon-qc.test.ts`:

```ts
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run tests/sliverspoon-qc.test.ts`

Expected: FAIL, cannot find module `@/lib/sliverspoon/qc`.

- [ ] **Step 3: Write the minimal implementation**

Create `lib/sliverspoon/types.ts`:

```ts
export type StepId =
  | "welcome"
  | "name"
  | "consent"
  | "photo"
  | "q1"
  | "q2"
  | "q3"
  | "rendering"
  | "video"
  | "voucher"
  | "done"
  | "end";

export type Q1 = "easy" | "selective" | "picky";
export type Q2 = "chicken" | "salmon";
export type Q3 = "hungry" | "grazer" | "slow";

export type Fields = {
  catName: string | null;
  photoBase64: string | null;
  photoMime: string | null;
  q1: Q1 | null;
  q2: Q2 | null;
  q3: Q3 | null;
  contact: string | null;
  videoUrl: string | null;
};

export type Session = {
  id: string;
  step: StepId;
  readyAt: number | null;
  fields: Fields;
};

export type Button = { id: string; label: string; href?: string };

export type QcReason =
  | "bad_type"
  | "too_large"
  | "no_cat"
  | "multi_cat"
  | "human_face"
  | "nsfw"
  | "cat_too_small"
  | "blurry"
  | "too_dark"
  | "aws_error";

export type QcOutcome =
  | { ok: true }
  | { ok: false; reason: QcReason }
  | { awsError: true };

export type TurnInput = {
  type: "text" | "button" | "image";
  text?: string;
  buttonId?: string;
  qc?: QcOutcome;
  imageBase64?: string;
  mime?: string;
};

export type TurnResult = {
  session: Session;
  messages: string[];
  buttons: Button[];
  photoUrl: string | null;
  packshotUrl: string | null;
  videoUrl: string | null;
  restart: boolean;
};

export type CatFacts = {
  catCount: number;
  catConfidence: number;
  boxArea: number;
  faceCount: number;
  nsfw: boolean;
  sharpness: number;
  brightness: number;
};
```

Create `lib/sliverspoon/qc.ts`:

```ts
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
```

Create `lib/sliverspoon/frame.ts`:

```ts
function luma(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** ponytail: population stdev of luma, not a Laplacian. Upgrade path is a real sharpness metric once a server-side decoder exists. */
export function frameStats(
  rgba: Uint8Array,
  width: number,
  height: number,
): { brightness: number; sharpness: number } | null {
  const count = width * height;
  if (width < 1 || height < 1 || rgba.length !== count * 4) return null;
  const values: number[] = [];
  let sum = 0;
  for (let i = 0; i < count; i++) {
    const y = luma(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
    values.push(y);
    sum += y;
  }
  const mean = sum / count;
  let sq = 0;
  for (const y of values) sq += (y - mean) ** 2;
  const stdev = Math.sqrt(sq / count);
  return { brightness: (mean / 255) * 100, sharpness: (stdev / 255) * 100 };
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run tests/sliverspoon-qc.test.ts`

Expected: PASS, 4 tests.

- [ ] **Step 5: Commit**

```bash
git add lib/sliverspoon/types.ts lib/sliverspoon/qc.ts lib/sliverspoon/frame.ts tests/sliverspoon-qc.test.ts
git commit -m "$(cat <<'EOF'
feat: add pure cat photo checks for the SliverSpoon pitch

EOF
)"
```

---

### Task 2: Copy and the machine through the photo step

**Files:**
- Create: `lib/sliverspoon/copy.ts`
- Create: `lib/sliverspoon/machine.ts`
- Test: `tests/sliverspoon-machine.test.ts`

**Interfaces:**
- Consumes: `Session`, `TurnInput`, `TurnResult`, `QcReason`, `Button`, `Fields`, `Q1`, `Q2`, `Q3` from Task 1
- Produces:
  - `qcLine(reason: QcReason): string`
  - `cardText(fields: Fields): string`
  - `promptFor(session: Session): { text: string; buttons: Button[] }`
  - `freshSession(id: string): Session`
  - `MachineDeps` with `now`, `delayMs`, `videoUrls`, `pickVideo`, `packshotChicken`, `packshotSalmon`
  - `applyTurn(session: Session, input: TurnInput, deps: MachineDeps): TurnResult` (clones the session)
  - `photoDataUrl(session: Session): string | null`

- [ ] **Step 1: Write the failing test**

Create `tests/sliverspoon-machine.test.ts`:

```ts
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
    let s = turn(freshSession("s1"), { type: "button", buttonId: "start" }).session;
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run tests/sliverspoon-machine.test.ts`

Expected: FAIL, cannot find module `@/lib/sliverspoon/machine`.

- [ ] **Step 3: Write the minimal implementation**

Create `lib/sliverspoon/copy.ts`:

```ts
import type { Button, Fields, QcReason, Q1, Q2, Q3, Session } from "@/lib/sliverspoon/types";

const PERSONALITY: Record<Q1, string> = {
  easy: "Easygoing Diner",
  selective: "Selective Foodie",
  picky: "Ultimate Food Critic",
};

const DISH: Record<Q2, string> = {
  chicken: "Freeze-Dried Chicken",
  salmon: "Freeze-Dried Salmon",
};

const DESCRIPTION: Record<Q3, string> = {
  hungry: "Finishes in seconds",
  grazer: "Little bites all day",
  slow: "Takes time with every bite",
};

const SETTING: Record<Q1, string> = {
  easy: "Cozy countryside",
  selective: "Chic French bistro",
  picky: "Luxury fine dining",
};

const QC_LINE: Record<QcReason, string> = {
  bad_type: "Please send a JPG or PNG.",
  too_large: "That photo is too large. Please send one under 5 MB.",
  no_cat: "I need a clear photo of one cat.",
  multi_cat: "Please send a photo with just one cat.",
  human_face: "Please send a photo with no person's face.",
  nsfw: "Please send a different photo.",
  cat_too_small: "The cat needs to be larger in the frame.",
  blurry: "That photo is too blurry for a video frame.",
  too_dark: "That photo is too dark. Try a brighter one.",
  aws_error: "I couldn't check that photo. Please try another.",
};

export function qcLine(reason: QcReason): string {
  return QC_LINE[reason];
}

export function dishLabel(q2: Q2): string {
  return DISH[q2];
}

export function cardText(fields: Fields): string {
  if (!fields.catName || !fields.q1 || !fields.q2 || !fields.q3) return "";
  return [
    `Tonight's guest: ${fields.catName}`,
    `Personality: ${PERSONALITY[fields.q1]}`,
    `Signature dish: ${DISH[fields.q2]}`,
    DESCRIPTION[fields.q3],
    `Setting: ${SETTING[fields.q1]}`,
  ].join("\n");
}

const BACK: Button = { id: "back", label: "Back" };

export function promptFor(session: Session): { text: string; buttons: Button[] } {
  switch (session.step) {
    case "welcome":
      return {
        text: "AI Chef's Table\nA personal menu for your cat.",
        buttons: [{ id: "start", label: "Start" }],
      };
    case "name":
      return { text: "What is your cat's name?", buttons: [] };
    case "consent":
      return {
        text: "May we use this photo on the menu card?",
        buttons: [
          { id: "consent_yes", label: "I agree" },
          { id: "consent_no", label: "No thanks" },
        ],
      };
    case "photo":
      return { text: "Upload a clear photo of one cat. JPG or PNG.", buttons: [] };
    case "q1":
      return {
        text: "How picky is your cat?",
        buttons: [
          { id: "q1_easy", label: "Easy to please" },
          { id: "q1_selective", label: "A little selective" },
          { id: "q1_picky", label: "Very picky" },
          BACK,
        ],
      };
    case "q2":
      return {
        text: "Favourite protein?",
        buttons: [
          { id: "q2_chicken", label: "Chicken" },
          { id: "q2_salmon", label: "Salmon" },
          BACK,
        ],
      };
    case "q3":
      return {
        text: "How does your cat eat?",
        buttons: [
          { id: "q3_hungry", label: "The Hungry One" },
          { id: "q3_grazer", label: "Casual Grazer" },
          { id: "q3_slow", label: "Slow Diner" },
          BACK,
        ],
      };
    case "voucher":
      return {
        text: "Leave a phone number or email, then tap I agree, to see a trial-pack code. We do not save it.",
        buttons: [
          { id: "voucher_yes", label: "I agree" },
          { id: "restart", label: "Try another cat" },
        ],
      };
    case "end":
      return { text: "No problem. We won't use a photo.", buttons: [] };
    case "done":
      return { text: "Here's a demo trial code: DEMO-CHEF", buttons: [{ id: "restart", label: "Try another cat" }] };
    default:
      return { text: cardText(session.fields), buttons: [] };
  }
}
```

Create `lib/sliverspoon/machine.ts`:

```ts
import { promptFor, qcLine } from "@/lib/sliverspoon/copy";
import type { QcReason, Session, TurnInput, TurnResult } from "@/lib/sliverspoon/types";

export type MachineDeps = {
  now: () => number;
  delayMs: number;
  videoUrls: string[];
  pickVideo: (urls: string[]) => string;
  packshotChicken: string | null;
  packshotSalmon: string | null;
};

export function freshSession(id: string): Session {
  return {
    id,
    step: "welcome",
    readyAt: null,
    fields: {
      catName: null,
      photoBase64: null,
      photoMime: null,
      q1: null,
      q2: null,
      q3: null,
      contact: null,
      videoUrl: null,
    },
  };
}

export function photoDataUrl(session: Session): string | null {
  if (!session.fields.photoBase64) return null;
  const mime = session.fields.photoMime ?? "image/jpeg";
  return `data:${mime};base64,${session.fields.photoBase64}`;
}

function view(session: Session, extra: Partial<TurnResult> = {}): TurnResult {
  const prompt = promptFor(session);
  return {
    session,
    messages: extra.messages ?? [prompt.text],
    buttons: extra.buttons ?? prompt.buttons,
    photoUrl: extra.photoUrl ?? null,
    packshotUrl: extra.packshotUrl ?? null,
    videoUrl: extra.videoUrl ?? null,
    restart: extra.restart ?? false,
  };
}

function reasonOf(input: TurnInput): QcReason {
  if (input.qc && "awsError" in input.qc) return "aws_error";
  if (input.qc && "reason" in input.qc) return input.qc.reason;
  return "no_cat";
}

export function applyTurn(inputSession: Session, input: TurnInput, _deps: MachineDeps): TurnResult {
  const session = structuredClone(inputSession);
  switch (session.step) {
    case "welcome":
      if (input.buttonId === "start") {
        session.step = "name";
        return view(session);
      }
      return view(session);
    case "name": {
      const name = (input.text ?? "").trim().slice(0, 12);
      if (!name) return view(session, { messages: ["What is your cat's name?"] });
      session.fields.catName = name;
      session.step = "consent";
      return view(session);
    }
    case "consent":
      if (input.buttonId === "consent_no") {
        session.step = "end";
        return view(session);
      }
      if (input.buttonId === "consent_yes") {
        session.step = "photo";
        return view(session);
      }
      return view(session);
    case "photo":
      if (input.type !== "image") return view(session);
      if (!input.qc || input.qc.ok !== true || !input.imageBase64) {
        return view(session, { messages: [qcLine(reasonOf(input))] });
      }
      session.fields.photoBase64 = input.imageBase64;
      session.fields.photoMime = input.mime ?? "image/jpeg";
      session.step = "q1";
      return view(session);
    default:
      return view(session);
  }
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run tests/sliverspoon-machine.test.ts`

Expected: PASS, 4 tests.

- [ ] **Step 5: Commit**

```bash
git add lib/sliverspoon/copy.ts lib/sliverspoon/machine.ts tests/sliverspoon-machine.test.ts
git commit -m "$(cat <<'EOF'
feat: walk the SliverSpoon chat from welcome through a cat photo

EOF
)"
```

---

### Task 3: Quiz, menu card, canned video, and voucher

**Files:**
- Modify: `lib/sliverspoon/machine.ts`
- Test: `tests/sliverspoon-machine.test.ts`

**Interfaces:**
- Consumes: `applyTurn`, `freshSession`, `MachineDeps`, `cardText`, `dishLabel`, `photoDataUrl` from Task 2
- Produces: `settle(session: Session, deps: MachineDeps): TurnResult`. Quiz button ids are `q1_easy`, `q1_selective`, `q1_picky`, `q2_chicken`, `q2_salmon`, `q3_hungry`, `q3_grazer`, `q3_slow`, plus `back`. Video buttons are `download`, `share`, `buy`, `to_voucher`, `restart`. Voucher tick id is `voucher_yes`. Fake code text is `Here's a demo trial code: DEMO-CHEF`.

- [ ] **Step 1: Write the failing test**

Append this describe block to `tests/sliverspoon-machine.test.ts`. Add `settle` to the import from `@/lib/sliverspoon/machine`.

```ts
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
    const q2 = turn(turn(start, { type: "button", buttonId: "q1_easy" }).session, {
      type: "button",
      buttonId: "q2_salmon",
    }).session;
    const backQ1 = turn(q2, { type: "button", buttonId: "back" });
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run tests/sliverspoon-machine.test.ts`

Expected: FAIL. `settle` is not exported, and quiz buttons leave the step at `q1`.

- [ ] **Step 3: Write the minimal implementation**

Replace `lib/sliverspoon/machine.ts` with:

```ts
import { cardText, dishLabel, promptFor, qcLine } from "@/lib/sliverspoon/copy";
import type { Button, QcReason, Q1, Q2, Q3, Session, TurnInput, TurnResult } from "@/lib/sliverspoon/types";

export type MachineDeps = {
  now: () => number;
  delayMs: number;
  videoUrls: string[];
  pickVideo: (urls: string[]) => string;
  packshotChicken: string | null;
  packshotSalmon: string | null;
};

const Q1_ID: Record<string, Q1> = {
  q1_easy: "easy",
  q1_selective: "selective",
  q1_picky: "picky",
};
const Q2_ID: Record<string, Q2> = { q2_chicken: "chicken", q2_salmon: "salmon" };
const Q3_ID: Record<string, Q3> = {
  q3_hungry: "hungry",
  q3_grazer: "grazer",
  q3_slow: "slow",
};

export function freshSession(id: string): Session {
  return {
    id,
    step: "welcome",
    readyAt: null,
    fields: {
      catName: null,
      photoBase64: null,
      photoMime: null,
      q1: null,
      q2: null,
      q3: null,
      contact: null,
      videoUrl: null,
    },
  };
}

export function photoDataUrl(session: Session): string | null {
  if (!session.fields.photoBase64) return null;
  const mime = session.fields.photoMime ?? "image/jpeg";
  return `data:${mime};base64,${session.fields.photoBase64}`;
}

function view(session: Session, extra: Partial<TurnResult> = {}): TurnResult {
  const prompt = promptFor(session);
  return {
    session,
    messages: extra.messages ?? [prompt.text],
    buttons: extra.buttons ?? prompt.buttons,
    photoUrl: extra.photoUrl ?? null,
    packshotUrl: extra.packshotUrl ?? null,
    videoUrl: extra.videoUrl ?? null,
    restart: extra.restart ?? false,
  };
}

function reasonOf(input: TurnInput): QcReason {
  if (input.qc && "awsError" in input.qc) return "aws_error";
  if (input.qc && "reason" in input.qc) return input.qc.reason;
  return "no_cat";
}

function isContact(text: string): boolean {
  const t = text.trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) return true;
  const digits = t.replace(/\D/g, "");
  const extra = t.replace(/[\d\s()+-]/g, "");
  return extra.length === 0 && digits.length >= 8 && digits.length <= 15;
}

function videoButtons(session: Session): Button[] {
  const url = session.fields.videoUrl ?? "";
  return [
    { id: "download", label: "Download", href: url },
    { id: "share", label: "Share", href: "#" },
    { id: "buy", label: "Buy", href: "#" },
    { id: "to_voucher", label: "Get the trial pack" },
    { id: "restart", label: "Try another cat" },
  ];
}

export function settle(inputSession: Session, deps: MachineDeps): TurnResult {
  const session = structuredClone(inputSession);
  if (session.step !== "rendering") {
    return {
      session,
      messages: [],
      buttons: [],
      photoUrl: null,
      packshotUrl: null,
      videoUrl: null,
      restart: false,
    };
  }
  if (session.readyAt != null && deps.now() < session.readyAt) {
    return {
      session,
      messages: [],
      buttons: [],
      photoUrl: null,
      packshotUrl: null,
      videoUrl: null,
      restart: false,
    };
  }
  session.step = "video";
  if (!session.fields.videoUrl) {
    return view(session, {
      messages: ["The film isn't ready yet."],
      buttons: [{ id: "restart", label: "Try another cat" }],
      photoUrl: photoDataUrl(session),
    });
  }
  return view(session, {
    messages: ["Your 6-second table is ready."],
    buttons: videoButtons(session),
    photoUrl: photoDataUrl(session),
    videoUrl: session.fields.videoUrl,
  });
}

export function applyTurn(inputSession: Session, input: TurnInput, deps: MachineDeps): TurnResult {
  const session = structuredClone(inputSession);
  if (input.buttonId === "restart") {
    return view(session, { messages: [], buttons: [], restart: true });
  }
  switch (session.step) {
    case "welcome":
      if (input.buttonId === "start") {
        session.step = "name";
        return view(session);
      }
      return view(session);
    case "name": {
      const name = (input.text ?? "").trim().slice(0, 12);
      if (!name) return view(session, { messages: ["What is your cat's name?"] });
      session.fields.catName = name;
      session.step = "consent";
      return view(session);
    }
    case "consent":
      if (input.buttonId === "consent_no") {
        session.step = "end";
        return view(session);
      }
      if (input.buttonId === "consent_yes") {
        session.step = "photo";
        return view(session);
      }
      return view(session);
    case "photo":
      if (input.type !== "image") return view(session);
      if (!input.qc || input.qc.ok !== true || !input.imageBase64) {
        return view(session, { messages: [qcLine(reasonOf(input))] });
      }
      session.fields.photoBase64 = input.imageBase64;
      session.fields.photoMime = input.mime ?? "image/jpeg";
      session.step = "q1";
      return view(session);
    case "q1":
    case "q2":
    case "q3":
      return quiz(session, input, deps);
    case "video":
      if (input.buttonId === "to_voucher") {
        session.step = "voucher";
        return view(session);
      }
      return view(session, {
        messages: ["Tap a button."],
        buttons: videoButtons(session),
        videoUrl: session.fields.videoUrl,
      });
    case "voucher":
      return voucher(session, input);
    default:
      return view(session);
  }
}

function quiz(session: Session, input: TurnInput, deps: MachineDeps): TurnResult {
  if (input.buttonId === "back") {
    if (session.step === "q1") session.step = "photo";
    else if (session.step === "q2") session.step = "q1";
    else session.step = "q2";
    return view(session);
  }
  if (input.type !== "button") {
    return view(session, { messages: ["Tap one of the cards."] });
  }
  if (session.step === "q1" && input.buttonId && Q1_ID[input.buttonId]) {
    session.fields.q1 = Q1_ID[input.buttonId];
    session.step = "q2";
    return view(session);
  }
  if (session.step === "q2" && input.buttonId && Q2_ID[input.buttonId]) {
    session.fields.q2 = Q2_ID[input.buttonId];
    session.step = "q3";
    const pack =
      session.fields.q2 === "chicken" ? deps.packshotChicken : deps.packshotSalmon;
    return view(session, {
      messages: [`Signature dish: ${dishLabel(session.fields.q2)}`, promptFor(session).text],
      packshotUrl: pack,
    });
  }
  if (session.step === "q3" && input.buttonId && Q3_ID[input.buttonId]) {
    session.fields.q3 = Q3_ID[input.buttonId];
    session.fields.videoUrl = deps.videoUrls.length ? deps.pickVideo(deps.videoUrls) : "";
    session.readyAt = deps.now() + deps.delayMs;
    session.step = "rendering";
    const name = session.fields.catName ?? "your cat";
    return view(session, {
      messages: [cardText(session.fields), `Setting the table for ${name}…`],
      buttons: [],
      photoUrl: photoDataUrl(session),
    });
  }
  return view(session, { messages: ["Tap one of the cards."] });
}

function voucher(session: Session, input: TurnInput): TurnResult {
  if (input.type === "text") {
    const text = (input.text ?? "").trim();
    if (!isContact(text)) {
      return view(session, { messages: ["Leave a phone number or email."] });
    }
    session.fields.contact = text;
    return view(session);
  }
  if (input.buttonId === "voucher_yes") {
    if (!session.fields.contact) {
      return view(session, { messages: ["Leave a phone number or email, then tap I agree."] });
    }
    session.step = "done";
    return view(session, { messages: ["Here's a demo trial code: DEMO-CHEF"] });
  }
  return view(session);
}
```

The name test in Task 2 expects `MochiTheLong` from `"  MochiTheLongName "`. That string trimmed and sliced to 12 is `MochiTheLong`. Keep that expectation.

The card test expects `Tonight's guest: MochiTheLong` because `toPhoto()` uses that same name. Keep that expectation.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run tests/sliverspoon-machine.test.ts`

Expected: PASS. The Task 2 tests still pass.

- [ ] **Step 5: Commit**

```bash
git add lib/sliverspoon/machine.ts tests/sliverspoon-machine.test.ts
git commit -m "$(cat <<'EOF'
feat: compose the SliverSpoon menu card and canned video

EOF
)"
```

---

### Task 4: Rekognition adapter, session store, and env

**Files:**
- Create: `lib/sliverspoon/rekognition.ts`
- Create: `lib/sliverspoon/store.ts`
- Create: `lib/sliverspoon/env.ts`
- Modify: `tests/sliverspoon-qc.test.ts`

**Interfaces:**
- Consumes: `CatFacts`, `MachineDeps`
- Produces:
  - `detectCatFacts(bytes: Uint8Array, client?: { send: (cmd: unknown) => Promise<unknown> }): Promise<CatFacts>`
  - A `Cat` label with no instances counts as one cat and `boxArea` 1. Two instances count as two. Box area is the max of `Width * Height`. `nsfw` is true when any moderation label has `Confidence >= 50`. `sharpness` and `brightness` returned here are `0` (the route fills them from `frameStats`).
  - `createSliverSpoonSession`, `getSliverSpoonSession`, `saveSliverSpoonSession`, `resetSliverSpoonStore`
  - `sliverSpoonDeps(): MachineDeps` and `rekognitionSoft(): boolean`

- [ ] **Step 1: Write the failing test**

Append to `tests/sliverspoon-qc.test.ts`:

```ts
import { DetectFacesCommand, DetectLabelsCommand, DetectModerationLabelsCommand } from "@aws-sdk/client-rekognition";
import { detectCatFacts } from "@/lib/sliverspoon/rekognition";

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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run tests/sliverspoon-qc.test.ts`

Expected: FAIL, cannot find module `@/lib/sliverspoon/rekognition`.

- [ ] **Step 3: Write the minimal implementation**

Create `lib/sliverspoon/rekognition.ts`:

```ts
import {
  DetectFacesCommand,
  DetectLabelsCommand,
  DetectModerationLabelsCommand,
  RekognitionClient,
} from "@aws-sdk/client-rekognition";
import type { CatFacts } from "@/lib/sliverspoon/types";

type Sender = { send: (cmd: unknown) => Promise<unknown> };

export function defaultRekognitionClient(): RekognitionClient {
  return new RekognitionClient({ region: process.env.AWS_REGION });
}

type Label = {
  Name?: string;
  Confidence?: number;
  Instances?: Array<{ BoundingBox?: { Width?: number; Height?: number } }>;
};

export async function detectCatFacts(
  bytes: Uint8Array,
  client: Sender = defaultRekognitionClient(),
): Promise<CatFacts> {
  const labels = (await client.send(
    new DetectLabelsCommand({ Image: { Bytes: bytes }, MaxLabels: 20 }),
  )) as { Labels?: Label[] };
  const faces = (await client.send(
    new DetectFacesCommand({ Image: { Bytes: bytes } }),
  )) as { FaceDetails?: unknown[] };
  const mod = (await client.send(
    new DetectModerationLabelsCommand({ Image: { Bytes: bytes } }),
  )) as { ModerationLabels?: Array<{ Confidence?: number }> };
  const cat = (labels.Labels ?? []).find((label) => label.Name === "Cat");
  const instances = cat?.Instances ?? [];
  // ponytail: a Cat label with no instance box counts as one cat filling the frame. Upgrade path is requiring a box.
  const catCount = cat ? (instances.length > 0 ? instances.length : 1) : 0;
  let boxArea = cat && instances.length === 0 ? 1 : 0;
  for (const inst of instances) {
    const w = inst.BoundingBox?.Width ?? 0;
    const h = inst.BoundingBox?.Height ?? 0;
    boxArea = Math.max(boxArea, w * h);
  }
  return {
    catCount,
    catConfidence: cat?.Confidence ?? 0,
    boxArea,
    faceCount: faces.FaceDetails?.length ?? 0,
    nsfw: (mod.ModerationLabels ?? []).some((label) => (label.Confidence ?? 0) >= 50),
    sharpness: 0,
    brightness: 0,
  };
}
```

Create `lib/sliverspoon/store.ts`:

```ts
import type { Session } from "@/lib/sliverspoon/types";

const g = globalThis as typeof globalThis & {
  __sliverSpoonSessions?: Map<string, Session>;
};
const sessions = g.__sliverSpoonSessions ?? new Map<string, Session>();
g.__sliverSpoonSessions = sessions;

export function resetSliverSpoonStore(): void {
  sessions.clear();
}

export function createSliverSpoonSession(session: Session): void {
  sessions.set(session.id, session);
}

export function getSliverSpoonSession(id: string): Session | undefined {
  return sessions.get(id);
}

export function saveSliverSpoonSession(session: Session): void {
  sessions.set(session.id, session);
}
```

Create `lib/sliverspoon/env.ts`:

```ts
import type { MachineDeps } from "@/lib/sliverspoon/machine";

function read(name: string): string {
  return process.env[name] ?? "";
}

export function rekognitionSoft(): boolean {
  return read("SLIVERSPOON_REKOGNITION_SOFT") !== "0";
}

export function sliverSpoonDeps(): MachineDeps {
  const videoUrls = read("SLIVERSPOON_VIDEO_URLS")
    .split(",")
    .map((url) => url.trim())
    .filter(Boolean);
  return {
    now: () => Date.now(),
    delayMs: Number(read("SLIVERSPOON_DELAY_MS") || 4000),
    videoUrls,
    pickVideo: (urls) => urls[Math.floor(Math.random() * urls.length)] ?? "",
    packshotChicken: read("SLIVERSPOON_PACKSHOT_CHICKEN") || null,
    packshotSalmon: read("SLIVERSPOON_PACKSHOT_SALMON") || null,
  };
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run tests/sliverspoon-qc.test.ts`

Expected: PASS, including the two `detectCatFacts` tests.

- [ ] **Step 5: Commit**

```bash
git add lib/sliverspoon/rekognition.ts lib/sliverspoon/store.ts lib/sliverspoon/env.ts tests/sliverspoon-qc.test.ts
git commit -m "$(cat <<'EOF'
feat: read SliverSpoon cat facts from Rekognition

EOF
)"
```

---

### Task 5: HTTP routes and the demo gate

**Files:**
- Create: `app/api/sliverspoon/session/route.ts`
- Create: `app/api/sliverspoon/message/route.ts`
- Create: `app/api/sliverspoon/job/route.ts`
- Modify: `lib/demo-access.ts`
- Modify: `app/api/demo-access/route.ts`
- Modify: `app/components/DemoGate.tsx` (add the label only)
- Modify: `.env.example`
- Modify: `tests/demo-access.test.ts`
- Test: `tests/sliverspoon-api.test.ts`

**Interfaces:**
- Consumes: `applyTurn`, `settle`, `freshSession`, `detectCatFacts`, `frameStats`, `judgeCat`, `CAT_QC.maxBytes`, `sliverSpoonDeps`, `rekognitionSoft`, store functions, `hasDemoCookie`
- Produces: `POST` session, `POST` message, `GET` job. JSON bodies use `sessionId`, `step`, `messages`, `buttons`, `photoUrl`, `packshotUrl`, `videoUrl`, `restart`. Message body accepts `type`, `text`, `buttonId`, `imageBase64`, `mime`, `sampleBase64`, `sampleWidth`, `sampleHeight`.

- [ ] **Step 1: Write the failing test**

Add this case to `tests/demo-access.test.ts` inside the existing describe:

```ts
  it("sets the sliverspoon cookie", async () => {
    process.env.SLIVERSPOON_ACCESS_CODE = "sp1234";
    const ok = await POST(
      new Request("http://localhost/api/demo-access", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ demo: "sliverspoon", code: "sp1234" }),
      }),
    );
    expect(ok.status).toBe(204);
    expect(ok.headers.get("set-cookie") ?? "").toContain("vi_demo_sliverspoon=1");
  });
```

Create `tests/sliverspoon-api.test.ts`:

```ts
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run tests/sliverspoon-api.test.ts tests/demo-access.test.ts`

Expected: FAIL, cannot find the route modules, and the sliverspoon demo id is rejected.

- [ ] **Step 3: Write the minimal implementation**

In `lib/demo-access.ts`, change `DemoId` to `"hyundai" | "huggies" | "sliverspoon"` and add:

```ts
  sliverspoon: "SLIVERSPOON_ACCESS_CODE",
```

to `ENV`, and:

```ts
  sliverspoon: "vi_demo_sliverspoon",
```

to `NAMES`.

In `app/api/demo-access/route.ts`, change the demo check to:

```ts
  if (demo !== "hyundai" && demo !== "huggies" && demo !== "sliverspoon") {
    return Response.json({ error: "Bad demo" }, { status: 400 });
  }
```

In `app/components/DemoGate.tsx`, add `sliverspoon: "AI Chef's Table"` to `LABELS`.

Append to `.env.example`:

```
SLIVERSPOON_ACCESS_CODE=
SLIVERSPOON_VIDEO_URLS=
SLIVERSPOON_PACKSHOT_CHICKEN=
SLIVERSPOON_PACKSHOT_SALMON=
SLIVERSPOON_DELAY_MS=4000
# Pitch: any AWS throw still accepts the photo. Set 0 to hard-fail.
SLIVERSPOON_REKOGNITION_SOFT=1
```

Create `app/api/sliverspoon/session/route.ts`:

```ts
import { hasDemoCookie } from "@/lib/demo-access";
import { promptFor } from "@/lib/sliverspoon/copy";
import { freshSession } from "@/lib/sliverspoon/machine";
import { createSliverSpoonSession } from "@/lib/sliverspoon/store";

export async function POST(req: Request) {
  if (!hasDemoCookie(req, "sliverspoon")) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const session = freshSession(crypto.randomUUID());
  createSliverSpoonSession(session);
  const prompt = promptFor(session);
  return Response.json({
    sessionId: session.id,
    step: session.step,
    messages: [prompt.text],
    buttons: prompt.buttons,
    photoUrl: null,
    packshotUrl: null,
    videoUrl: null,
    restart: false,
  });
}
```

Create `app/api/sliverspoon/message/route.ts`:

```ts
import { hasDemoCookie } from "@/lib/demo-access";
import { promptFor } from "@/lib/sliverspoon/copy";
import { frameStats } from "@/lib/sliverspoon/frame";
import { applyTurn, freshSession } from "@/lib/sliverspoon/machine";
import { rekognitionSoft, sliverSpoonDeps } from "@/lib/sliverspoon/env";
import { CAT_QC, judgeCat } from "@/lib/sliverspoon/qc";
import { detectCatFacts } from "@/lib/sliverspoon/rekognition";
import {
  createSliverSpoonSession,
  getSliverSpoonSession,
  saveSliverSpoonSession,
} from "@/lib/sliverspoon/store";
import type { QcOutcome, TurnInput, TurnResult } from "@/lib/sliverspoon/types";

function payload(result: TurnResult, sessionId: string) {
  return {
    sessionId,
    step: result.session.step,
    messages: result.messages,
    buttons: result.buttons,
    photoUrl: result.photoUrl,
    packshotUrl: result.packshotUrl,
    videoUrl: result.videoUrl,
    restart: result.restart,
  };
}

export async function POST(req: Request) {
  if (!hasDemoCookie(req, "sliverspoon")) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = (await req.json()) as {
    sessionId?: string;
    type?: TurnInput["type"];
    text?: string;
    buttonId?: string;
    imageBase64?: string;
    mime?: string;
    sampleBase64?: string;
    sampleWidth?: number;
    sampleHeight?: number;
  };
  const current = body.sessionId ? getSliverSpoonSession(body.sessionId) : undefined;
  if (!current) return Response.json({ error: "Not found" }, { status: 404 });

  let qc: QcOutcome | undefined;
  if (body.type === "image" && current.step === "photo") {
    const mime = body.mime ?? "";
    if (mime !== "image/jpeg" && mime !== "image/png") {
      qc = { ok: false, reason: "bad_type" };
    } else {
      const bytes = Buffer.from(body.imageBase64 ?? "", "base64");
      if (bytes.byteLength > CAT_QC.maxBytes) {
        qc = { ok: false, reason: "too_large" };
      } else {
        try {
          const facts = await detectCatFacts(bytes);
          const sample = Buffer.from(body.sampleBase64 ?? "", "base64");
          const stats = frameStats(sample, body.sampleWidth ?? 0, body.sampleHeight ?? 0);
          facts.sharpness = stats?.sharpness ?? 0;
          facts.brightness = stats?.brightness ?? 0;
          qc = judgeCat(facts);
        } catch (err) {
          console.error("[sliverspoon] rekognition failed", err);
          qc = rekognitionSoft() ? { ok: true } : { awsError: true };
        }
      }
    }
  }

  const result = applyTurn(
    current,
    {
      type: body.type ?? "text",
      text: body.text,
      buttonId: body.buttonId,
      qc,
      imageBase64: body.imageBase64,
      mime: body.mime,
    },
    sliverSpoonDeps(),
  );

  if (result.restart) {
    const next = freshSession(crypto.randomUUID());
    createSliverSpoonSession(next);
    const prompt = promptFor(next);
    return Response.json({
      sessionId: next.id,
      step: next.step,
      messages: [prompt.text],
      buttons: prompt.buttons,
      photoUrl: null,
      packshotUrl: null,
      videoUrl: null,
      restart: true,
    });
  }

  saveSliverSpoonSession(result.session);
  return Response.json(payload(result, result.session.id));
}
```

Create `app/api/sliverspoon/job/route.ts`:

```ts
import { hasDemoCookie } from "@/lib/demo-access";
import { sliverSpoonDeps } from "@/lib/sliverspoon/env";
import { settle } from "@/lib/sliverspoon/machine";
import { getSliverSpoonSession, saveSliverSpoonSession } from "@/lib/sliverspoon/store";

export async function GET(req: Request) {
  if (!hasDemoCookie(req, "sliverspoon")) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const sessionId = new URL(req.url).searchParams.get("sessionId") ?? "";
  const current = getSliverSpoonSession(sessionId);
  if (!current) return Response.json({ error: "Not found" }, { status: 404 });
  const result = settle(current, sliverSpoonDeps());
  saveSliverSpoonSession(result.session);
  return Response.json({
    step: result.session.step,
    messages: result.messages,
    buttons: result.buttons,
    photoUrl: result.photoUrl,
    packshotUrl: result.packshotUrl,
    videoUrl: result.videoUrl,
    restart: false,
  });
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run tests/sliverspoon-api.test.ts tests/demo-access.test.ts tests/sliverspoon-machine.test.ts tests/sliverspoon-qc.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/demo-access.ts app/api/demo-access/route.ts app/components/DemoGate.tsx .env.example app/api/sliverspoon tests/sliverspoon-api.test.ts tests/demo-access.test.ts
git commit -m "$(cat <<'EOF'
feat: add the SliverSpoon session API behind the demo gate

EOF
)"
```

---

### Task 6: Chat page

**Files:**
- Create: `app/sliverspoon/page.tsx`
- Create: `app/sliverspoon/SliverSpoonChat.tsx`

**Interfaces:**
- Consumes: the JSON from Task 5 and `DemoGate` with `demo="sliverspoon"`
- Produces: `/sliverspoon`. The video element is `muted`, `autoPlay`, and `playsInline`. A photo upload draws the file to a 32×32 canvas and sends `sampleBase64`, `sampleWidth`, and `sampleHeight` with the image.

- [ ] **Step 1: Write the page and the chat**

There is no unit test for this component. The check in Step 2 is `npx tsc --noEmit`. Task 7 clicks through the page.

Create `app/sliverspoon/page.tsx`:

```tsx
import { cookies } from "next/headers";
import { DemoGate } from "@/app/components/DemoGate";
import { SliverSpoonChat } from "@/app/sliverspoon/SliverSpoonChat";
import { cookieName } from "@/lib/demo-access";

export const dynamic = "force-dynamic";

export default async function SliverSpoonPage() {
  const jar = await cookies();
  if (jar.get(cookieName("sliverspoon"))?.value !== "1") {
    return (
      <main>
        <DemoGate demo="sliverspoon" />
      </main>
    );
  }
  return (
    <main>
      <SliverSpoonChat />
    </main>
  );
}
```

Create `app/sliverspoon/SliverSpoonChat.tsx`:

```tsx
"use client";

import { useEffect, useRef, useState } from "react";

type Button = { id: string; label: string; href?: string };
type Bubble = {
  role: "assistant" | "user";
  text?: string;
  imageUrl?: string;
  videoUrl?: string;
};
type TurnBody = {
  sessionId: string;
  step: string;
  messages: string[];
  buttons: Button[];
  photoUrl: string | null;
  packshotUrl: string | null;
  videoUrl: string | null;
  restart: boolean;
};

export function SliverSpoonChat() {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [step, setStep] = useState("welcome");
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [buttons, setButtons] = useState<Button[]>([]);
  const [text, setText] = useState("");
  const threadRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  function pushAssistant(body: TurnBody) {
    setStep(body.step);
    setButtons(body.buttons ?? []);
    setBubbles((prev) => [
      ...prev,
      ...body.messages.filter(Boolean).map((line) => ({ role: "assistant" as const, text: line })),
      ...(body.packshotUrl ? [{ role: "assistant" as const, imageUrl: body.packshotUrl }] : []),
      ...(body.photoUrl ? [{ role: "assistant" as const, imageUrl: body.photoUrl }] : []),
      ...(body.videoUrl ? [{ role: "assistant" as const, videoUrl: body.videoUrl }] : []),
    ]);
  }

  async function post(payload: Record<string, unknown>) {
    const res = await fetch("/api/sliverspoon/message", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId, ...payload }),
    });
    const body = (await res.json()) as TurnBody;
    if (body.restart) {
      setBubbles([]);
      setSessionId(body.sessionId);
    }
    pushAssistant(body);
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await fetch("/api/sliverspoon/session", { method: "POST", body: "{}" });
      const body = (await res.json()) as TurnBody;
      if (cancelled) return;
      setSessionId(body.sessionId);
      pushAssistant(body);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (step !== "rendering" || !sessionId) return;
    const timer = setInterval(async () => {
      const res = await fetch(`/api/sliverspoon/job?sessionId=${sessionId}`);
      if (!res.ok) return;
      const body = (await res.json()) as TurnBody;
      if (body.messages.length === 0 && !body.videoUrl) return;
      pushAssistant(body);
    }, 1000);
    return () => clearInterval(timer);
  }, [step, sessionId]);

  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight });
  }, [bubbles]);

  async function onFile(file: File) {
    const mime = file.type === "image/png" ? "image/png" : "image/jpeg";
    const dataUrl = await fileToDataUrl(file);
    const imageBase64 = dataUrl.split(",")[1] ?? "";
    const sample = await sampleGrid(file);
    setBubbles((prev) => [...prev, { role: "user", imageUrl: dataUrl }]);
    await post({
      type: "image",
      mime,
      imageBase64,
      sampleBase64: sample.sampleBase64,
      sampleWidth: sample.sampleWidth,
      sampleHeight: sample.sampleHeight,
    });
  }

  return (
    <div className="chat-shell">
      <header className="chat-header">
        <h1>AI Chef's Table</h1>
      </header>
      <div className="chat-thread" ref={threadRef}>
        {bubbles.map((bubble, i) => (
          <div key={i} className={`bubble ${bubble.role}`}>
            {bubble.text ? <p style={{ whiteSpace: "pre-wrap" }}>{bubble.text}</p> : null}
            {bubble.imageUrl ? <img className="hg-thumb" alt="" src={bubble.imageUrl} /> : null}
            {bubble.videoUrl ? (
              <video className="hg-result-video" src={bubble.videoUrl} muted autoPlay playsInline controls />
            ) : null}
          </div>
        ))}
      </div>
      <div className="chat-composer">
        {buttons.map((button) =>
          button.href ? (
            <a key={button.id} className="hg-chip" href={button.href}>
              {button.label}
            </a>
          ) : (
            <button
              key={button.id}
              type="button"
              className="hg-chip"
              onClick={() => {
                setBubbles((prev) => [...prev, { role: "user", text: button.label }]);
                void post({ type: "button", buttonId: button.id });
              }}
            >
              {button.label}
            </button>
          ),
        )}
        {step === "photo" ? (
          <>
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png"
              capture="environment"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void onFile(file);
                e.target.value = "";
              }}
            />
            <button type="button" className="hg-chip hg-chip-primary" onClick={() => fileRef.current?.click()}>
              Upload photo
            </button>
          </>
        ) : null}
        {step === "name" || step === "voucher" ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const value = text.trim();
              if (!value) return;
              setBubbles((prev) => [...prev, { role: "user", text: value }]);
              setText("");
              void post({ type: "text", text: value });
            }}
          >
            <input value={text} onChange={(e) => setText(e.target.value)} aria-label="Message" />
            <button type="submit">Send</button>
          </form>
        ) : null}
      </div>
    </div>
  );
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

async function sampleGrid(file: File): Promise<{
  sampleBase64: string;
  sampleWidth: number;
  sampleHeight: number;
}> {
  const bitmap = await createImageBitmap(file);
  const width = 32;
  const height = 32;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return { sampleBase64: "", sampleWidth: 0, sampleHeight: 0 };
  ctx.drawImage(bitmap, 0, 0, width, height);
  const data = ctx.getImageData(0, 0, width, height).data;
  let binary = "";
  for (let i = 0; i < data.length; i++) binary += String.fromCharCode(data[i]);
  return { sampleBase64: btoa(binary), sampleWidth: width, sampleHeight: height };
}
```

- [ ] **Step 2: Typecheck**

Run: `npx tsc --noEmit`

Expected: exit 0.

- [ ] **Step 3: Commit**

```bash
git add app/sliverspoon/page.tsx app/sliverspoon/SliverSpoonChat.tsx
git commit -m "$(cat <<'EOF'
feat: add the AI Chef's Table pitch chat

EOF
)"
```

---

### Task 7: Verify

**Files:** none

**Interfaces:**
- Consumes: the finished demo
- Produces: a green `npm run check` and a clicked-through `/sliverspoon`

- [ ] **Step 1: Run the project check**

Run: `npm run check`

Expected: exit 0. Skipped MySQL tests are normal. New SliverSpoon tests are not skipped.

- [ ] **Step 2: Update the graph**

Run: `graphify update .`

- [ ] **Step 3: Build**

Run: `npm run build`

Expected: exit 0.

- [ ] **Step 4: Click through `/sliverspoon`**

Set `SLIVERSPOON_ACCESS_CODE` to 6 characters and `SLIVERSPOON_VIDEO_URLS` to one mp4 URL. Open `/sliverspoon`.

Confirm, in order: the gate, the title `AI Chef's Table`, a rejected photo stays on the upload step with an English reason, an accepted photo reaches the quiz, Back on question 1 returns to the photo and keeps the name, the card shows guest name, personality, dish, description, and setting, the video starts muted, the voucher form shows `DEMO-CHEF` only after a phone or email and the agree button, and Try another cat starts a new chat.

No commit on this task unless a click-through bug forced a code change. If it did, fix that bug and commit it on its own.

---

## Self-review

Spec coverage:

| Spec item | Task |
|-----------|------|
| Own module, pure `applyTurn`, no Huggies edits | Tasks 1–3 |
| English lookup-table card, Q1 setting included | Task 3 |
| Random 1–2 videos, empty pool still shows the card | Task 3 |
| Consent gate and polite decline | Task 2 |
| Name trim and 12-character cut | Task 2 |
| Rekognition cat rules and whole-frame blur/brightness | Tasks 1 and 4, wired in Task 5 |
| Soft AWS accept, hard fail when soft is `0` | Task 5 |
| In-memory store, demo gate, env placeholders | Tasks 4 and 5 |
| Voucher shown, fake code, no lead | Task 3 |
| Job 404 and quiet poll before rendering | Task 5 |
| Chat UI, muted video, 32×32 sample | Task 6 |
| `npm run check`, build, manual pass | Task 7 |

Placeholder scan: no TBD, TODO, or "similar to task N". The voucher phone assertion is written out in Task 3 Step 1.

Type names used in later tasks match Task 1: `judgeCat`, `frameStats`, `detectCatFacts`, `applyTurn`, `settle`, `freshSession`, `sliverSpoonDeps`, `rekognitionSoft`, `CAT_QC`.
