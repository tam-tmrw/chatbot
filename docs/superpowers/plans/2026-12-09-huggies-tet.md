# Huggies Tết Pitch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Retarget `/huggies` to a Flow-only Tết pitch: consent → name → phone → gender → photo → confirm → random quẻ + gender video → conversion (voucher/shop/share/download).

**Architecture:** Evolve existing `lib/huggies/machine.ts` only (unwire Guide). Add `phone` + `FortuneId` catalog; `settle` picks fortune + gender video; `surface()` always returns chips so Zalo shows box choices; result/conversion steps replace share/learn-only CTAs. Phone stays in-memory; no MySQL.

**Tech Stack:** Next.js 15 App Router, TypeScript (`strict`), Vitest 4, existing Rekognition soft-pass, dynamic `process.env[name]` for `HUGGIES_*`.

**Spec:** `docs/superpowers/specs/2026-12-09-huggies-tet-design.md`

## Global Constraints

- Flow only; Guide UI/routing removed (prefer delete `applyGuideTurn` path from message route).
- Checklist: `consent` → `babyName` → `phone` → `gender` (boy|girl) → `photo` → `confirm`.
- Drop checklist use of `displayName`, `ageRange`, `hobby` (delete steps from machine/copy).
- Fortune: server-random among `hau_an` | `ngu_ngoan` | `nang_dong` | `may_man` | `dang_yeu`.
- Video: `videoPoolForGender` + `pickVideo`; empty pool → still `result` with fortune, `videoUrl=null`.
- Chips/boxes on **both** Zalo and Messenger for choice steps.
- Vietnamese-only user copy; terms URL still shown on consent.
- `npm run check` before done; `graphify update .` after structural edits.
- Do not touch Hyundai, SliverSpoon, or MySQL schema.

## File map

| File | Responsibility |
|------|----------------|
| `lib/huggies/types.ts` | `phone` step/field; `FortuneId`; job `fortuneId`; trim Fields; add `conversion` step |
| `lib/huggies/fortunes.ts` | Catalog of 5 quẻ + `fortuneById` + blessing placeholders |
| `lib/huggies/validate.ts` | `parsePhoneVn`; keep name/gender parsers; hobby/age can stay unused or delete if unused |
| `lib/huggies/checklist.ts` | Missing keys order with `phone`; confirm summary Tết fields |
| `lib/huggies/copy.ts` | `surface` always chips; prompts for phone/result/conversion; drop display/age/hobby |
| `lib/huggies/machine.ts` | `nextIncomplete`, rigid steps, edit menu, settle+fortune, conversion handlers |
| `lib/huggies/env.ts` | `pickFortune`, voucher/shop URLs; drop guide deps export usage |
| `app/api/huggies/session/route.ts` | Force `mode: "flow"`; ignore guide |
| `app/api/huggies/message/route.ts` | Always `applyTurn`; no `applyGuideTurn` |
| `app/huggies/HuggiesChat.tsx` | Channel-only config; chips on Zalo; conversion actions; fortune on result bubble |
| `app/globals.css` | Ensure Zalo chips visible (reuse `.hg-chips`) |
| `.env.example` | Voucher/shop placeholders |
| `tests/huggies-*.test.ts` | Rewrite machine/checklist/api/page-contract; delete or gut agent tests |

---

### Task 1: Types, phone parser, fortune catalog

**Files:**
- Create: `lib/huggies/fortunes.ts`
- Modify: `lib/huggies/types.ts`
- Modify: `lib/huggies/validate.ts`
- Create: `tests/huggies-fortunes.test.ts` (or extend `tests/huggies-rules.test.ts`)
- Modify: `tests/huggies-rules.test.ts` (phone parser)

**Interfaces:**
- Consumes: none new
- Produces:
  - `export type FortuneId = "hau_an" | "ngu_ngoan" | "nang_dong" | "may_man" | "dang_yeu"`
  - `export type FortuneCard = { id: FortuneId; label: string; blessing: string; imageUrl?: string | null }`
  - `export const FORTUNES: FortuneCard[]`
  - `export const FORTUNE_IDS: FortuneId[]`
  - `export function fortuneById(id: FortuneId): FortuneCard`
  - `export function parsePhoneVn(raw: string): string | null` — normalize to `0xxxxxxxxx`
  - `Fields.phone: string | null`; remove required checklist fields `displayName`/`ageRange`/`hobby` from `Fields` **or** keep optional null forever but unused — **prefer delete** from `Fields` and `Extracted` in this task
  - `StepId` adds `"phone" | "conversion"`; remove `"display_name" | "age_range" | "hobby"`
  - `Job.fortuneId?: FortuneId | null`

- [ ] **Step 1: Write failing phone + fortune tests**

```ts
// tests/huggies-rules.test.ts (add describe) or tests/huggies-phone.test.ts
import { describe, expect, it } from "vitest";
import { parsePhoneVn } from "@/lib/huggies/validate";
import { FORTUNE_IDS, FORTUNES, fortuneById } from "@/lib/huggies/fortunes";

describe("parsePhoneVn", () => {
  it("accepts 0xxxxxxxxx and +84", () => {
    expect(parsePhoneVn("0901234567")).toBe("0901234567");
    expect(parsePhoneVn("+84901234567")).toBe("0901234567");
    expect(parsePhoneVn("84901234567")).toBe("0901234567");
    expect(parsePhoneVn("0901 234 567")).toBe("0901234567");
  });
  it("rejects short or junk", () => {
    expect(parsePhoneVn("123")).toBeNull();
    expect(parsePhoneVn("abcdefghij")).toBeNull();
    expect(parsePhoneVn("")).toBeNull();
  });
});

describe("fortunes catalog", () => {
  it("has exactly five locked labels", () => {
    expect(FORTUNE_IDS).toHaveLength(5);
    expect(FORTUNES.map((f) => f.label)).toEqual([
      "Quẻ BÉ HÁU ĂN",
      "Quẻ BÉ NGỦ NGOAN",
      "Quẻ BÉ NĂNG ĐỘNG",
      "Quẻ BÉ MAY MẮN",
      "Quẻ BÉ ĐÁNG YÊU",
    ]);
    expect(fortuneById("may_man").id).toBe("may_man");
  });
});
```

- [ ] **Step 2: Run tests — expect FAIL**

Run: `npx vitest run tests/huggies-rules.test.ts tests/huggies-phone.test.ts tests/huggies-fortunes.test.ts 2>&1 | tail -30`  
Expected: FAIL — `parsePhoneVn` / `fortunes` missing (adjust paths to the files you created).

- [ ] **Step 3: Implement types + validate + fortunes**

`lib/huggies/fortunes.ts`:

```ts
export type FortuneId =
  | "hau_an"
  | "ngu_ngoan"
  | "nang_dong"
  | "may_man"
  | "dang_yeu";

export type FortuneCard = {
  id: FortuneId;
  label: string;
  blessing: string;
  imageUrl?: string | null;
};

export const FORTUNES: FortuneCard[] = [
  { id: "hau_an", label: "Quẻ BÉ HÁU ĂN", blessing: "Bé năm mới ăn ngoan, chóng lớn ạ!" },
  { id: "ngu_ngoan", label: "Quẻ BÉ NGỦ NGOAN", blessing: "Bé ngủ sâu giấc, ba mẹ cũng được nghỉ ngơi." },
  { id: "nang_dong", label: "Quẻ BÉ NĂNG ĐỘNG", blessing: "Bé chân cứng đá mềm, khám phá mọi nơi!" },
  { id: "may_man", label: "Quẻ BÉ MAY MẮN", blessing: "Quẻ may mắn theo bé suốt năm mới." },
  { id: "dang_yeu", label: "Quẻ BÉ ĐÁNG YÊU", blessing: "Nụ cười bé làm ấm cả nhà." },
];

export const FORTUNE_IDS: FortuneId[] = FORTUNES.map((f) => f.id);

export function fortuneById(id: FortuneId): FortuneCard {
  return FORTUNES.find((f) => f.id === id) ?? FORTUNES[0];
}
```

`parsePhoneVn` in `validate.ts`:

```ts
export function parsePhoneVn(raw: string): string | null {
  const digits = raw.replace(/[^\d+]/g, "");
  let n = digits;
  if (n.startsWith("+84")) n = "0" + n.slice(3);
  else if (n.startsWith("84") && n.length === 11) n = "0" + n.slice(2);
  if (!/^0\d{9}$/.test(n)) return null;
  return n;
}
```

Update `types.ts` StepId / Fields / Job / Extracted per Interfaces (delete display/age/hobby from Fields and steps).

- [ ] **Step 4: Run tests — expect PASS**

Run: `npx vitest run tests/huggies-rules.test.ts tests/huggies-fortunes.test.ts` (and phone file if separate)  
Expected: PASS for new cases. Fix any compile breaks in other tests in Task 2–3 — for now if whole suite fails on Fields shape, proceed to Task 2 immediately in same PR.

- [ ] **Step 5: Commit**

```bash
git add lib/huggies/types.ts lib/huggies/validate.ts lib/huggies/fortunes.ts tests/
git commit -m "$(cat <<'EOF'
feat(huggies): add phone parser and Tết fortune catalog

EOF
)"
```

---

### Task 2: Checklist + copy (chips on Zalo, Tết prompts)

**Files:**
- Modify: `lib/huggies/checklist.ts`
- Modify: `lib/huggies/copy.ts`
- Modify: `tests/huggies-checklist.test.ts`
- Modify: `tests/huggies-page-contract.test.ts` if it asserts old copy

**Interfaces:**
- Consumes: `Fields` with `phone`; `fortuneById` for result text helpers if needed
- Produces:
  - `missingTextKeys`: `"consent" | "babyName" | "phone" | "gender"`
  - `confirmSummary(fields)` lines: Tên, SĐT, Giới tính, Ảnh
  - `surface(channel, lead, options)` **always** returns `buttons: options` (both channels)
  - `promptFor` cases: `phone`, updated `confirm` edit menu (name/gender/phone/photo only), `result` with fortune placeholders filled by machine messages, `conversion` buttons

- [ ] **Step 1: Write failing checklist tests**

```ts
const empty = (): Fields => ({
  consent: false,
  consentAt: null,
  termsVersion: "t",
  babyName: null,
  phone: null,
  gender: null,
  photoOk: false,
});

it("orders consent → babyName → phone → gender", () => {
  const f = empty();
  expect(missingTextKeys(f)).toEqual(["consent", "babyName", "phone", "gender"]);
  f.consent = true;
  f.babyName = "Bin";
  expect(missingTextKeys(f)[0]).toBe("phone");
  f.phone = "0901234567";
  expect(missingTextKeys(f)[0]).toBe("gender");
});

it("confirm summary includes SĐT not hobby", () => {
  const f = empty();
  Object.assign(f, {
    consent: true,
    babyName: "Bin",
    phone: "0901234567",
    gender: "girl",
    photoOk: true,
  });
  const s = confirmSummary(f);
  expect(s).toMatch(/SĐT|0901234567/);
  expect(s).not.toMatch(/Sở thích|Tên trên video|Độ tuổi/);
});
```

- [ ] **Step 2: Run — expect FAIL** on order / SĐT

Run: `npx vitest run tests/huggies-checklist.test.ts`

- [ ] **Step 3: Implement checklist + copy**

`surface` — remove Zalo numbered branch:

```ts
function surface(
  _channel: DemoChannel,
  lead: string,
  options: Button[],
): { text: string; buttons: Button[] } {
  return { text: lead, buttons: options };
}
```

Consent copy: mention ảnh (+ dữ liệu liên hệ pitch) still shows `HUGGIES_TERMS_URL` via existing `consentPrompt` / flow consent text.

Phone prompt example:

```ts
case "phone":
  return {
    text: "Ba mẹ cho mình xin số điện thoại liên hệ nhận ưu đãi trial nhé (ví dụ: 0901234567).",
    buttons: [],
  };
```

Gender: only boy/girl chips (already). Confirm edit buttons: `edit_name`, `edit_phone`, `edit_gender`, `edit_photo` — drop display/age/hobby.

Result prompt lead (fortune injected by machine message override OK):

```ts
case "result":
  return surface(ch, `🎉 Xong rồi ạ! Quẻ và video của bé ${f.babyName ?? ""} đây.`, [
    { id: "to_conversion", label: withIcon("🎁", "Nhận ưu đãi") },
    { id: "replay", label: withIcon("🔄", "Làm lại") },
  ]);
case "conversion":
  return surface(ch, "Ba mẹ chọn bước tiếp theo nhé:", [
    { id: "voucher", label: withIcon("🎫", "Xem mã trial") },
    { id: "shop", label: withIcon("🛒", "Mua sắm Huggies") },
    { id: "share", label: withIcon("📤", "Chia sẻ") },
    { id: "download", label: withIcon("⬇️", "Tải video") },
    { id: "replay", label: withIcon("🔄", "Làm lại") },
  ]);
```

- [ ] **Step 4: Run checklist tests — PASS**

- [ ] **Step 5: Commit**

```bash
git add lib/huggies/checklist.ts lib/huggies/copy.ts tests/huggies-checklist.test.ts
git commit -m "$(cat <<'EOF'
feat(huggies): Tết checklist copy and chips on all channels

EOF
)"
```

---

### Task 3: Machine — new step order, settle fortune, conversion

**Files:**
- Modify: `lib/huggies/machine.ts`
- Modify: `lib/huggies/env.ts`
- Modify: `tests/huggies-machine.test.ts`
- Modify: `tests/huggies-gender-pool.test.ts` (Fields shape + fortune)

**Interfaces:**
- Consumes: `parsePhoneVn`, `FORTUNE_IDS`, `fortuneById`, `videoPoolForGender`
- Produces:
  - `MachineDeps.pickFortune: (ids: FortuneId[]) => FortuneId`
  - `MachineDeps.voucherCode: string`
  - `MachineDeps.voucherUrl: string | null`
  - `MachineDeps.shopUrl: string`
  - `nextIncomplete`: consent → baby_name → phone → gender → photo → confirm
  - `settle`: set `fortuneId`, `videoUrl` (or null), step `result`; include fortune lines in `view` messages
  - `result` → `to_conversion` sets step `conversion`; conversion button handlers
  - `freshSession` fields init with `phone: null` only (no display/age/hobby)

- [ ] **Step 1: Write failing machine walk + settle tests**

```ts
function deps(over: Partial<MachineDeps> = {}): MachineDeps {
  return {
    now: () => 1_700_000_000_000,
    delayMs: 1000,
    newJobId: () => "job_1",
    videoUrls: ["https://s3.example/fallback.mp4"],
    videoUrlsBoy: ["https://s3.example/boy.mp4"],
    videoUrlsGirl: ["https://s3.example/girl.mp4"],
    pickVideo: (urls) => urls[0],
    pickFortune: (ids) => ids[0],
    previewUrl: null,
    learnMoreUrl: "https://learn.example",
    shopUrl: "https://shop.example",
    voucherCode: "HUGGIES-TET-DEMO",
    voucherUrl: null,
    termsUrl: "https://terms.example",
    ...over,
  };
}

async function toConfirm() {
  let s = freshSession({ id: "s1", mode: "flow", termsVersion: "t", channel: "messenger" });
  const d = deps({ extract: undefined });
  for (const text of ["1", "1"]) s = (await applyTurn(s, { type: "text", text }, d)).session; // welcome/consent if needed
  // Prefer buttons:
  s = (await applyTurn(s, { type: "button", buttonId: "start" }, d)).session;
  s = (await applyTurn(s, { type: "button", buttonId: "yes" }, d)).session;
  s = (await applyTurn(s, { type: "text", text: "Bin" }, d)).session;
  expect(s.step).toBe("phone");
  s = (await applyTurn(s, { type: "text", text: "0901234567" }, d)).session;
  expect(s.step).toBe("gender");
  s = (await applyTurn(s, { type: "button", buttonId: "girl" }, d)).session;
  expect(s.step).toBe("photo");
  s = (await applyTurn(s, { type: "image", qc: { ok: true } }, d)).session;
  expect(s.step).toBe("confirm");
  expect(s.fields.phone).toBe("0901234567");
  expect(s.fields.gender).toBe("girl");
  return s;
}

it("settles with fortune + girl video", async () => {
  const ready = await toConfirm();
  const started = await applyTurn(ready, { type: "button", buttonId: "confirm" }, deps());
  const done = settle(started.session, deps({ now: () => 1_700_000_000_000 + 1000 }));
  expect(done.session.step).toBe("result");
  expect(done.session.job?.fortuneId).toBe("hau_an");
  expect(done.session.job?.videoUrl).toBe("https://s3.example/girl.mp4");
  expect(done.messages.join("\n")).toMatch(/Quẻ BÉ HÁU ĂN/);
});

it("empty video pool still reveals fortune", async () => {
  const ready = await toConfirm();
  const d = deps({ videoUrls: [], videoUrlsBoy: [], videoUrlsGirl: [] });
  const started = await applyTurn(ready, { type: "button", buttonId: "confirm" }, d);
  const done = settle(started.session, { ...d, now: () => 1_700_000_000_000 + 1000 });
  expect(done.session.step).toBe("result");
  expect(done.session.job?.fortuneId).toBeTruthy();
  expect(done.session.job?.videoUrl).toBeNull();
});

it("conversion voucher returns demo code", async () => {
  const ready = await toConfirm();
  let s = (await applyTurn(ready, { type: "button", buttonId: "confirm" }, deps())).session;
  s = settle(s, deps({ now: () => 1_700_000_000_000 + 1000 })).session;
  s = (await applyTurn(s, { type: "button", buttonId: "to_conversion" }, deps())).session;
  expect(s.step).toBe("conversion");
  const v = await applyTurn(s, { type: "button", buttonId: "voucher" }, deps());
  expect(v.messages.join("\n")).toMatch(/HUGGIES-TET-DEMO/);
});
```

Adjust welcome/consent entry to match actual `applyRigid` (use the same sequence the current suite uses, minus display/age/hobby).

- [ ] **Step 2: Run machine tests — FAIL**

- [ ] **Step 3: Implement machine + env**

Key `settle` body:

```ts
const gender = session.job.genderSnap ?? session.fields.gender;
const pool = videoPoolForGender(gender === "boy" || gender === "girl" ? gender : null, deps);
session.job.fortuneId = deps.pickFortune(FORTUNE_IDS);
const card = fortuneById(session.job.fortuneId);
if (pool.length === 0) {
  session.job.videoUrl = null;
  session.job.status = "done";
  session.step = "result";
  return view(session, {
    messages: [
      `🎉 Quẻ của bé ${session.fields.babyName ?? ""}: ${card.label}\n${card.blessing}\n(Hiện chưa có video demo — ba mẹ xem quẻ và nhận ưu đãi nhé.)`,
    ],
  });
}
session.job.videoUrl = deps.pickVideo(pool);
session.job.previewUrl = deps.previewUrl;
session.job.status = "done";
session.step = "result";
return view(session, {
  messages: [
    `🎉 Xong rồi ạ! Quẻ của bé ${session.fields.babyName ?? ""}: ${card.label}\n${card.blessing}\nBa mẹ xem video bên dưới nhé.`,
  ],
});
```

`phone` case:

```ts
case "phone": {
  const phone = parsePhoneVn(input.text ?? "");
  if (!phone) return view(session, { messages: [gentleHint("phone")] });
  session.fields.phone = phone;
  go(session, "gender");
  return advanceView(session, "phone");
}
```

Delete `display_name` / `age_range` / `hobby` cases. Fix `COLLECT`, `STEP_FIELD`, `applyExtracted`, `skipAiFor`, edit menu maps.

`env.ts`:

```ts
pickFortune: (ids) => ids[Math.floor(Math.random() * ids.length)] ?? ids[0],
voucherCode: process.env["HUGGIES_VOUCHER_CODE"] || "HUGGIES-TET-DEMO",
voucherUrl: process.env["HUGGIES_VOUCHER_URL"] || null,
shopUrl: process.env["HUGGIES_SHOP_URL"] || process.env["HUGGIES_LEARN_MORE_URL"] || "#",
```

`templateId` on job: use `tpl_${fortuneId}_v1` after settle or `tpl_tet_v1` at start.

- [ ] **Step 4: Run machine + gender-pool tests — PASS**

Run: `npx vitest run tests/huggies-machine.test.ts tests/huggies-gender-pool.test.ts`

- [ ] **Step 5: Commit**

```bash
git add lib/huggies/machine.ts lib/huggies/env.ts tests/huggies-machine.test.ts tests/huggies-gender-pool.test.ts
git commit -m "$(cat <<'EOF'
feat(huggies): Tết flow machine with phone, fortune settle, conversion

EOF
)"
```

---

### Task 4: Unwire Guide — API + delete/gut agent path

**Files:**
- Modify: `app/api/huggies/session/route.ts`
- Modify: `app/api/huggies/message/route.ts`
- Modify: `tests/huggies-api.test.ts`
- Delete or gut: `lib/huggies/agent.ts`, `tests/huggies-agent.test.ts` (prefer **delete** agent tests; keep `agent.ts` only if something else imports — after unwire, delete file if unused)
- Modify: `lib/huggies/env.ts` — remove `huggiesGuideDeps` if unused

**Interfaces:**
- Consumes: `applyTurn`, `freshSession`, `huggiesDeps`
- Produces: session always `mode: "flow"`; message never calls `applyGuideTurn`

- [ ] **Step 1: Write/adjust API test**

```ts
it("session forces flow mode even if guide requested", async () => {
  // after auth cookie setup used in existing api tests
  const res = await POST_SESSION(new Request("http://x", {
    method: "POST",
    body: JSON.stringify({ channel: "zalo", mode: "guide" }),
  }));
  const body = await res.json();
  expect(body.mode).toBe("flow");
});
```

- [ ] **Step 2: Run — may FAIL if still honors guide**

- [ ] **Step 3: Implement**

Session:

```ts
const session = freshSession({
  id: crypto.randomUUID(),
  scenario: "success",
  channel,
  mode: "flow",
  termsVersion: process.env["HUGGIES_TERMS_VERSION"] ?? "huggies-video-2026-11",
});
```

Message:

```ts
const result = await applyTurn(current, turnInput, huggiesDeps(current.ai));
```

Remove guide import. Delete `agent.ts` + agent tests if nothing imports them (`rg applyGuideTurn`).

- [ ] **Step 4: `npx vitest run tests/huggies-api.test.ts` — PASS**

- [ ] **Step 5: Commit**

```bash
git commit -m "$(cat <<'EOF'
refactor(huggies): flow-only API, remove guide routing

EOF
)"
```

---

### Task 5: HuggiesChat UI — channel-only config, Zalo chips, fortune + conversion

**Files:**
- Modify: `app/huggies/HuggiesChat.tsx`
- Modify: `app/globals.css` (if Zalo hid chips)
- Modify: `tests/huggies-page-contract.test.ts`
- Modify: `.env.example`

**Interfaces:**
- Consumes: API `buttons` on Zalo; `job.fortuneId` optional on poll payload (already returns `job`)
- Produces: UI without Mode; `showChips = buttons.length > 0` (not messenger-only); result shows video + fortune text from bubbles; conversion button ids handled via existing `send({ buttonId })`

- [ ] **Step 1: Failing page-contract assertions**

```ts
it("pitch is flow-only with chips not messenger-gated", () => {
  const chat = readFileSync("app/huggies/HuggiesChat.tsx", "utf8");
  expect(chat).not.toMatch(/MODE_LABELS|draftMode|AI guide/);
  expect(chat).toMatch(/showChips = buttons\.length > 0/);
  expect(chat).toContain("hg-result-video");
});
```

- [ ] **Step 2: Run — FAIL**

- [ ] **Step 3: Implement UI**

- Remove mode state/draft/config UI; `start(channel)` only; always POST `{ channel }` (server forces flow).
- `const showChips = buttons.length > 0;`
- Keep `showDropzone = step === "photo" && channel === "messenger"` OR also allow camera for Zalo (camera already used — keep).
- Remove `guidePhotoLocked` / guide mode branches; photo lock = `step !== "photo"` for camera if desired.
- On result, existing `bubble.videoUrl` attach stays; fortune is in message text from settle.
- Conversion: no extra UI beyond chips + optional `window.open` for shop/download when messages contain URLs — button handlers server-side return messages/links.

`.env.example` add:

```
HUGGIES_VOUCHER_CODE=HUGGIES-TET-DEMO
HUGGIES_VOUCHER_URL=
HUGGIES_SHOP_URL=
```

- [ ] **Step 4: page-contract PASS; `npx tsc --noEmit`**

- [ ] **Step 5: Commit**

```bash
git commit -m "$(cat <<'EOF'
feat(huggies): Tết UI — channel chips, drop guide mode toggle

EOF
)"
```

---

### Task 6: Full regression + graphify + manual checklist

**Files:**
- Modify: any remaining broken tests (`huggies-ai.test.ts` Extracted shape, `huggies-rules.test.ts`)
- Touch: graphify via command only

- [ ] **Step 1: Run full gate**

Run: `npm run check`  
Expected: exit 0 (16 skipped MySQL suites OK if present elsewhere; Huggies should not skip).

- [ ] **Step 2: Fix failures** until green (no new features).

- [ ] **Step 3: `graphify update .`

- [ ] **Step 4: Manual `/huggies` checklist**

1. Gate with access code  
2. Zalo: consent chips visible (not “gõ số” only)  
3. Name → phone (reject `abc`, accept `0901234567`) → gender girl chip → photo → confirm shows SĐT  
4. Processing → result: quẻ label one of five + video embed (girl pool)  
5. Nhận ưu đãi → voucher code → shop message/URL → share line → download  
6. Làm lại → new session  
7. Switch channel to Messenger → new session, chips still work  

- [ ] **Step 5: Commit chore if test-only fixes remain**

```bash
git commit -m "$(cat <<'EOF'
test(huggies): finish Tết pitch regression

EOF
)"
```

---

## Self-review (author)

**Spec coverage:**  
§4.2 steps → Task 3; phone → T1+T3; fortunes → T1+T3; chips Zalo → T2+T5; conversion → T3+T5; Flow-only → T4+T5; env voucher/shop → T3+T5; empty video + fortune → T3; gender pools → T3; no MySQL → global; Guide removal → T4.

**Placeholder scan:** No TBD/TODO left in steps; blessing placeholders are explicit VN strings in Task 1.

**Type consistency:** `FortuneId`, `parsePhoneVn`, `pickFortune`, `Fields.phone`, steps `phone`/`conversion` named the same across tasks.

---

**Plan complete and saved to `docs/superpowers/plans/2026-12-09-huggies-tet.md`. Two execution options:**

**1. Subagent-Driven (recommended)** — fresh subagent per task, review between tasks  

**2. Inline Execution** — execute tasks in this session with checkpoints  

**Which approach?**
