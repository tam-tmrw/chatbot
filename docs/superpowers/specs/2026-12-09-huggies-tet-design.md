# Huggies Tết pitch demo — Design

**Status:** Design validated (brainstorming lock)  
**Date:** 2026-12-09  
**Approach:** Flow-only chat machine; minimal baby intake + phone; server-random Tết fortune; gender video pool; conversion CTAs  
**Supersedes (partial):** Field checklist and Guide mode from `2026-11-10-huggies-dual-mode-design.md` and guide hard-info specs for the `/huggies` pitch surface. Consent hard gate, Rekognition soft-pass, gender video pools, Vietnamese-only copy, and in-memory sessions remain unless noted.

---

## 1. Understanding summary

- **What:** Retarget `/huggies` as a **Tết fortune** pitch demo. Mom submits baby name, phone, gender, and a face photo; the bot randomly assigns one of five Tết fortune cards (“quẻ”), plays a canned video from the gender pool, then pushes trial voucher + shop + share/download.
- **Why:** Match the campaign journey (submit info → fortune reveal → trial/conversion) instead of the older dance-video checklist (display name, age, hobby, Guide mode).
- **Who:** Pitch presenter and client in-room — not production traffic.
- **Constraints:** Web mock only (no live Zalo OA / Messenger Send API). Images never enter an LLM. Phone stays in the in-memory session only (no MySQL). Vietnamese assistant copy. Happy-path `success` scenario only in the UI.
- **Non-goals:** AI Guide mode; user-picked fortune step; `displayName` / `ageRange` / `hobby`; live channel wiring; real voucher issuance / SMS; persisting leads; Hyundai changes; SliverSpoon changes.

---

## 2. Assumptions

| ID | Assumption |
|----|------------|
| A1 | **Flow only.** Config panel drops Mode (Guide). Changing Channel still starts a **new** session. |
| A2 | Field order: consent → babyName → phone → gender → photo → confirm → processing → result → conversion. |
| A3 | Gender UI options are **bé trai** and **bé gái** only (no “không nêu”). Type may still allow legacy `unspecified` for old sessions; new turns never set it. |
| A4 | Phone is validated as VN-style (`0xxxxxxxxx` or `+84…`); invalid input re-asks. Not written to MySQL. |
| A5 | Image-use consent stays a hard gate before photo. Decline → polite `end`. Phone contact purpose is covered by the same terms pitch copy (no separate voucher-consent tick). |
| A6 | Fortune is **server-random** among 5 fixed quẻ at job start — user does not pick. |
| A7 | Video is **random within gender pool** (`HUGGIES_VIDEO_URLS_BOY` / `_GIRL`); fallback `HUGGIES_VIDEO_URLS` if the matching pool is empty. `genderSnap` frozen on the job at confirm. |
| A8 | Result embeds video in-thread (Zalo/Messenger mock both allow video). Fortune label + blessing copy shown with the result. |
| A9 | Conversion shows fake trial voucher, shop CTA, share (fake OK), download; “Làm lại” is secondary (restart session). |
| A10 | **Both channels show choice boxes/chips** for consent, gender, confirm, and conversion actions. Zalo no longer forces “gõ số” for those steps (chip/box UI on the web mock). Free-text still accepted where parsers exist (name, phone). |
| A11 | Light LLM extract on Flow may remain for name/gender natural phrases; it must never be on the critical path (timeout → parser / re-ask). Optional later: disable extract entirely for this pitch. |
| A12 | AWS Rekognition soft-pass when `HUGGIES_REKOGNITION_SOFT≠0` (unchanged). |
| A13 | Default channel on load: **Zalo**. Scenario stays hidden; always `success`. |

---

## 3. Decision log

| # | Decision | Alternatives considered | Why |
|---|----------|-------------------------|-----|
| 1 | Drop Guide from pitch UI / routing | Keep dual Flow+Guide | Faster Tết story; one surface |
| 2 | Drop `displayName`, `ageRange`, `hobby` | Keep as optional | Brief: name + phone + gender + photo only |
| 3 | Add `phone` (session-only) | Skip phone; persist lead | Brief requires SĐT; pitch must not grow MySQL |
| 4 | Random quẻ (no pick step) | User picks 1 of 5 | Product: “bỏ step chọn, random quẻ” |
| 5 | Five fixed quẻ labels (see §4.3) | Env-only freeform cards | Locked copy from stakeholder |
| 6 | Gender = trai \| gái only | Restore “không nêu” | Prior UX lock; media pools are binary |
| 7 | Zalo uses box/chip choices | Keep numbered-only Zalo | Stakeholder: “flow zalo show option dạng box” |
| 8 | Phone consent folded into image terms pitch | Extra voucher tick | Stakeholder OK; fewer steps |
| 9 | Conversion after result (voucher + shop + share/download) | Only learn-more link | Matches trial & conversion beat |
| 10 | Evolve existing `lib/huggies/*` | New `/huggies-tet` module | Same route/demo gate; less surface area |

---

## 4. Final design

### 4.1 Architecture

```
Config panel: Channel (zalo | messenger)   // Mode removed
        │
        ▼
POST /api/huggies/session  → Session { channel, mode: "flow", scenario: success, fields, job }
        │
POST /api/huggies/message
        └─ applyTurn (machine + optional light extract)
              ├─ text / button
              └─ image only on step photo → Rekognition/QC → applyTurn
        │
GET /api/huggies/job  → settle when readyAt passed → result messages + job (video + fortune)
```

- Single engine: `lib/huggies/machine.ts`. Guide route branch and Mode toggle removed from pitch UI (code may remain behind a dead path until deleted in the same implementation slice — prefer delete/unwire to avoid drift).
- Shared: `validate` / phone parser, `copy`, `store`, `env`, gender video pools, fortune catalog.

### 4.2 Steps

```
welcome → consent → baby_name → phone → gender → photo → confirm
       → processing → result → conversion → end
```

Also: `error`, `cs` (photo fail ×3) kept as today; `end` on consent decline.

| Step | Input | Result |
|------|--------|--------|
| welcome | Start / ok | Move to consent (or show welcome then await start). |
| consent | Đồng ý / Không đồng ý (+ terms URL in copy) | Agree → `baby_name`. Decline → `end`. |
| baby_name | Text | Valid name → `phone`. Else re-ask. |
| phone | Text | Valid VN phone → `gender`. Else re-ask. |
| gender | Chip `boy` / `girl` (or text trai/gái) | Set gender → `photo`. |
| photo | JPG/PNG via camera or dropzone | QC pass → `confirm`. Fail → stay + VN reason. |
| confirm | Xác nhận / Sửa… | Confirm → `startVideoJob`. Edit returns to field then back to confirm. |
| processing | Poll job | After `delayMs`, settle assigns **random fortune** + **random gender video**. |
| result | — | Assistant copy + **embedded video** + fortune reveal (label + blessing). Primary CTA → conversion actions. |
| conversion | voucher / shop / share / download / replay | Voucher: show fake code (or URL). Shop: open/show `HUGGIES_SHOP_URL`. Share: fake success line. Download: link to `videoUrl`. Replay: new session. |
| end | — | Polite close. |

**Confirm summary fields:** tên, SĐT, giới tính, ảnh đã nhận — no display name / age / hobby.

### 4.3 Fortune catalog (random)

Fixed five quẻ (ids stable for env/tests):

| id | Label |
|----|--------|
| `hau_an` | Quẻ BÉ HÁU ĂN |
| `ngu_ngoan` | Quẻ BÉ NGỦ NGOAN |
| `nang_dong` | Quẻ BÉ NĂNG ĐỘNG |
| `may_man` | Quẻ BÉ MAY MẮN |
| `dang_yeu` | Quẻ BÉ ĐÁNG YÊU |

- Blessing/body copy and optional card image URL live in config (`lib/huggies/fortunes.ts` and/or env). Missing image → text-only reveal.
- `pickFortune(ids)` injected via `MachineDeps` (like `pickVideo`) for tests.
- Job stores `fortuneId` (and optional resolved label/blessing snapshot) alongside `genderSnap`, `videoUrl`.

### 4.4 Fields & types

```ts
// Fields (new checklist)
{
  consent: boolean;
  consentAt: string | null;
  termsVersion: string;
  babyName: string | null;
  phone: string | null;       // NEW
  gender: "boy" | "girl" | null;
  photoOk: boolean;
  // REMOVED from checklist: displayName, ageRange, hobby
}

// Job additions
{
  genderSnap?: "boy" | "girl" | null;
  fortuneId?: FortuneId | null;
  videoUrl: string | null;
  // …
}
```

- `StepId`: remove or stop using `display_name`, `age_range`, `hobby` in `nextIncomplete` / `COLLECT` / `promptFor`. Prefer deleting dead steps in this slice.
- `DemoMode`: session may hardcode `mode: "flow"`; UI does not expose Guide.
- `parsePhoneVn(raw): string | null` — accept `0\d{9}` and `+84\d{9}` (normalize to a single stored form, e.g. leading `0…`).

### 4.5 Channel surfaces

| Step | UI |
|------|-----|
| consent / gender / confirm / conversion | **Chips/boxes on both Zalo and Messenger** |
| baby_name / phone | Text composer |
| photo | Camera control; Messenger may keep dropzone; Guide-only photo lock removed with Guide |
| result | In-bubble `<video controls>` + fortune text (± card image) |

Zalo numbered-only `surface()` behavior for choice steps is **retired** for this pitch (or limited to steps that truly have no chips). Free text fallbacks remain for accessibility in demos.

### 4.6 Video & settle

On `settle` when `now >= readyAt`:

1. Resolve pool via `videoPoolForGender(job.genderSnap ?? fields.gender, deps)`.
2. Empty pool → `error` / `errorCode: "config"` (same as today) **or** still reveal fortune with “chưa có video” line — prefer **fortune + soft no-video** so the Tết beat still lands (implementation: if pool empty, `videoUrl = null`, step `result`, copy explains; conversion still available). Pin in tests.
3. `fortuneId = deps.pickFortune(FORTUNE_IDS)`.
4. `videoUrl = deps.pickVideo(pool)` when pool non-empty.
5. Step → `result`; announce once (`announced`).

### 4.7 Conversion copy (pitch)

- Voucher: e.g. show `HUGGIES_VOUCHER_CODE` (default `HUGGIES-TET-DEMO`) or `HUGGIES_VOUCHER_URL`.
- Shop: `HUGGIES_SHOP_URL` (fallback `HUGGIES_LEARN_MORE_URL`).
- Share: chat line “Đã tạo link chia sẻ demo ✓” (no real graph API).
- Download: anchor/`window.open` on `job.videoUrl` when present.
- Replay: `restart: true` → fresh session (existing pattern).

### 4.8 Env (dynamic `process.env[name]`)

| Key | Role |
|-----|------|
| `HUGGIES_ACCESS_CODE` | Demo gate (unchanged) |
| `HUGGIES_TERMS_URL` / `HUGGIES_TERMS_VERSION` | Consent |
| `HUGGIES_VIDEO_URLS_BOY` / `_GIRL` / `HUGGIES_VIDEO_URLS` | Gender pools + fallback |
| `HUGGIES_DELAY_MS` | Processing wait |
| `HUGGIES_VOUCHER_CODE` / `HUGGIES_VOUCHER_URL` | Trial display |
| `HUGGIES_SHOP_URL` | Shop CTA (fallback learn-more) |
| `HUGGIES_LEARN_MORE_URL` | Fallback shop / legacy |
| `HUGGIES_REKOGNITION_SOFT` | Soft-pass AWS |
| Optional `HUGGIES_FORTUNE_*` | Override blessing/image per id if not hardcoded |

Add placeholders to `.env.example`.

### 4.9 Copy rules

- Vietnamese only, warm “Ba mẹ…”.
- Consent must still show the terms URL.
- Fortune reveal uses the five labels exactly as locked.
- No “trả lời tự nhiên” filler; choice steps use chips.

### 4.10 Errors & edges

- Consent decline → `end`.
- Invalid phone / name / gender → gentle re-ask, stay on step.
- Photo QC fail → stay on photo; 3 fails → `cs` (keep).
- Session 404 → UI recreates session (keep).
- Empty fortune catalog (should not happen) → omit fortune line, still try video.
- Guide API path: return 400 or force Flow if `mode=guide` sent by old client.

### 4.11 Testing

No network. Inject `now`, `pickVideo`, `pickFortune`, extract mocks.

| File | Pins |
|------|------|
| `tests/huggies-machine.test.ts` | New step order; phone validate; gender 2-option; confirm without hobby; settle sets fortuneId + gender video; conversion restart |
| `tests/huggies-rules.test.ts` / checklist | Confirm summary = tên/SĐT/giới tính/ảnh; no hobby hint |
| `tests/huggies-api.test.ts` | Session Flow-only; message ignores guide |
| `tests/huggies-gender-pool.test.ts` | Still boy≠girl pools |
| Remove or gut | Guide-only agent tests that block the checklist change; keep parsers if still used |

Done means `npm run check` exits 0, `npm run build` passes, manual `/huggies`: consent → name → phone → gender chips (Zalo boxes) → photo → confirm → video embed + quẻ → voucher/shop/share/download → làm lại.

### 4.12 Files (implementation sketch)

**Touch:** `lib/huggies/{types,machine,copy,checklist,validate,env,gender}.ts`, new `lib/huggies/fortunes.ts`, `app/huggies/HuggiesChat.tsx`, `app/globals.css` (chip boxes on Zalo), `app/api/huggies/{session,message}/route.ts`, `.env.example`, tests above.

**Unwire/delete from pitch path:** Guide mode UI, `applyGuideTurn` routing (and ideally `agent.ts` if unused), steps/copy for display name / age / hobby.

**Not touched:** `lib/sliverspoon/*`, Hyundai engine, MySQL schema.

### 4.13 Migration from current Huggies

| Before | After |
|--------|--------|
| consent → name → display → gender → age → hobby → photo → confirm → video → share/replay/learn | consent → name → **phone** → gender → photo → confirm → video+**quẻ** → **conversion** |
| Flow + Guide | Flow only |
| Zalo = numbers | Zalo = **chips/boxes** for choices |
| Hobby-driven template id | Fortune id + gender video |
| Learn-more primary | Voucher + shop + share/download |

---

## 5. Explicit non-goals (this slice)

- Live Zalo / Messenger / ManyChat  
- AI Guide mode on `/huggies`  
- User-selected fortune step  
- Persisting phone/leads to MySQL  
- Real voucher codes / SMS / email send  
- Restoring displayName / age / hobby  
- Image-to-LLM  
- Editing SliverSpoon or Hyundai  

---

## 6. Open items (none blocking)

- Exact blessing sentences per quẻ (can ship with short placeholder VN lines in `fortunes.ts` until brand copy arrives).
- Card images optional until assets exist.
- Whether light LLM extract stays on Flow name step — default **keep with timeout fallback**; can strip later.

---

**Next:** Spec approved. Implementation plan: `docs/superpowers/plans/2026-12-09-huggies-tet.md`.
