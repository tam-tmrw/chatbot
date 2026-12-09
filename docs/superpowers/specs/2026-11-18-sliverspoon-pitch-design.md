# SliverSpoon AI Chef's Table — pitch demo design

**Status:** Design validated (brainstorming lock)
**Date:** 2026-11-18
**Approach:** Slim sibling of Huggies. Own module, pure `applyTurn`, no LLM, no lead store, canned video.
**Sources:** `spec-demo-v3.md`, `spec-demo-tech.md`, proposal deck JN26-0319 SilverSpoon Dry Food Launching R1 (3 slides).

---

## 1. Understanding summary

- **What:** Internal pitch demo at `/sliverspoon`. One chat session (bubbles and buttons). Collects a cat name, a photo, and three quiz answers, then shows a composed menu card and a pre-rendered 9:16 video chosen at random from a pool of one or two files.
- **Why:** Let the team review the AI Chef's Table idea before a real video pipeline exists.
- **Who:** Internal pitch audience. Not production traffic.
- **Constraints:** English assistant copy. On-screen title is "AI Chef's Table". Photo QC uses the existing AWS Rekognition SDK with cat rules, and AWS failures soft-accept so the pitch does not stall. Card copy is the proposal's lookup table, including the Q1 setting name. Image bytes stay in the in-memory session for the card only.
- **Non-goals:** Real i2v, ffmpeg, a worker, SQLite jobs, Messenger, a real voucher, SMS or email, persisted leads, analytics, load testing, Vietnamese UI, and 18 unique prose paragraphs.

---

## 2. Assumptions

| ID | Assumption |
|----|------------|
| A1 | Demo gate is the existing 6-digit `DemoGate`, with `DemoId` extended by `sliverspoon`. |
| A2 | Sessions live in a `globalThis` Map of their own. A server restart drops them. |
| A3 | Cat name is required and truncated to 12 characters. |
| A4 | Image-use consent is a hard step before upload. Declining ends the chat politely. Consent is not stored. |
| A5 | Quiz answers are buttons. Q2 shows a packshot in the thread when an asset file exists. |
| A6 | The menu card is returned as soon as Q3 is answered. A scripted wait of `SLIVERSPOON_DELAY_MS` (default a few seconds) then reveals the video. Video autoplays muted. |
| A7 | Result actions are download, a fake share link, a fake buy link, and "start over" (new session). |
| A8 | A rejected photo gets one English reason and stays on the photo step. |
| A9 | Cat confidence, box area, blur, and darkness thresholds are named constants in `qc.ts`, tuned after real cat photos. |
| A10 | Scale is a handful of concurrent sessions. Rekognition is the only live network call. Photos never go to an LLM. |
| A11 | The 18-cell copy and the video pool live in config. `judgeCat` is a pure function. |
| A12 | Missing packshot and video files ship as placeholders until assets arrive. |
| A13 | Voucher submit needs a phone or an email, plus a voucher-consent tick. The reply is a fake code in the chat. Nothing is written to MySQL or SQLite. |

---

## 3. Decision log

| # | Decision | Alternatives considered | Why |
|---|----------|-------------------------|-----|
| 1 | Canned video, random from 1–2 files | Real pipeline now; one fixed file; quiz picks the file | Pipeline is later. Quiz still drives the card. |
| 2 | One chat session | Six separate screens; form then chat | Matches the Huggies pitch surface. |
| 3 | English copy | Vietnamese; bilingual | Pitch copy direction from Tam. |
| 4 | Card is the proposal lookup table, including the Q1 setting name | Static card; drop the quiz; 18 unique paragraphs | The deck stores personality, dish, description, and setting as independent slots. |
| 5 | Voucher form is shown and not saved | Persist a lead; drop the form | The pitch shows the step without keeping personal data. |
| 6 | Rekognition, with cat rules separate from Huggies face rules | Reuse `judgeFace`; skip QC | The photo must be a clear single cat for a later video frame. A human face fails. |
| 7 | Also reject blur and darkness measured on the whole frame | Label and box only | A dark or blurry frame is a bad video source. Face-quality numbers do not exist for a cat. |
| 8 | AWS failure soft-accepts | Hard fail; accept with a visible flag | The pitch must not stall on AWS. Same spirit as `HUGGIES_REKOGNITION_SOFT`. |
| 9 | Welcome title "AI Chef's Table", route `/sliverspoon` | Title "SliverSpoon" | Brand line from the deck. Route is the demo id. |
| 10 | Architecture: own `lib/sliverspoon/` module | Client-only flow plus one photo API; fold into the Huggies machine | Testable pure machine. Huggies invariants stay untouched. |

---

## 4. Final design

### 4.1 Architecture

```
DemoGate (cookie vi_demo_sliverspoon)
        │
        ▼
POST /api/sliverspoon/session  → in-memory Session
        │
POST /api/sliverspoon/message
        ├─ text / button → applyTurn
        └─ image, only on step photo
              → type + size check
              → Rekognition facts + whole-frame blur/brightness
              → judgeCat → applyTurn
        │
GET /api/sliverspoon/job   → when now >= readyAt, append the video bubble
```

Pure files (`types`, `copy`, `machine`, `qc`) do no I/O and do not read `process.env`. The message route performs Rekognition and passes a `QcOutcome` into `applyTurn`. `store.ts` is a separate `globalThis` Map from Huggies.

Env keys are read dynamically (`process.env[name]`), same pattern as `HUGGIES_*`:

| Key | Role |
|-----|------|
| `SLIVERSPOON_ACCESS_CODE` | 6-digit gate |
| `SLIVERSPOON_REKOGNITION_SOFT` | Unset or any value other than `0` soft-accepts an AWS error |
| `SLIVERSPOON_VIDEO_URLS` | Comma-separated, one or two URLs |
| `SLIVERSPOON_DELAY_MS` | Scripted wait after the card |
| `SLIVERSPOON_PACKSHOT_CHICKEN` | Optional image URL |
| `SLIVERSPOON_PACKSHOT_SALMON` | Optional image URL |

Add the keys to `.env.example` as empty placeholders.

### 4.2 Steps

`welcome` → `name` → `consent` → `photo` → `q1` → `q2` → `q3` → `rendering` → `video` → `voucher` → `done`

`end` is the polite stop when image consent is declined.

| Step | Input | Result |
|------|--------|--------|
| welcome | Start | Move to name. Opening line is "AI Chef's Table". |
| name | Text | Empty asks again. Longer than 12 characters is truncated. |
| consent | Agree / Decline | Agree moves to photo. Decline moves to `end`. |
| photo | JPG or PNG | Pass stores the base64 on the session and moves to `q1`. Fail stays, with one English reason. |
| q1–q3 | Buttons, plus Back | Free text does not change the answer. Back on `q1` returns to photo and keeps the name and photo. Back on `q2` or `q3` returns one question and keeps the previous choice. Q2 appends the packshot when the URL is set. |
| rendering | Poll | The message response already contains the card. `readyAt = now + delay`. |
| video | Poll | Muted autoplay, download, fake share, fake buy, start over. |
| voucher | Phone or email, plus tick | Valid submit appends a fake code. Missing either field re-asks. |
| done | Start over | New session id. |

### 4.3 Card copy

Compose these slots. Do not author 18 paragraphs.

| Slot | Source | Values |
|------|--------|--------|
| Headline | Name | `Tonight's guest: {name}` |
| Personality | Q1 | Easy to please → Easygoing Diner. A little selective → Selective Foodie. Very picky → Ultimate Food Critic |
| Dish | Q2 | Chicken → Freeze-Dried Chicken. Salmon → Freeze-Dried Salmon |
| Description | Q3 | The Hungry One → Finishes in seconds. Casual Grazer → Little bites all day. Slow Diner → Takes time with every bite |
| Setting | Q1 | Easygoing Diner → Cozy countryside. Selective Foodie → Chic French bistro. Ultimate Food Critic → Luxury fine dining |

Only Q2 selects the product variant. The setting is text on the card. The mp4 does not change with Q1.

Sample line from the deck, for tone: "Tonight's guest: Mochi. Signature finish: real freeze-dried salmon."

### 4.4 Photo QC

`judgeCat` receives facts the route already measured. It does not decode images.

Pass when all of these hold:

- Exactly one `Cat` label, confidence at or above the named minimum.
- That cat's box covers at least the named fraction of the frame.
- Human face count is 0.
- Moderation labels are clean.
- Whole-frame sharpness is at or above the named minimum.
- Whole-frame brightness is at or above the named minimum.

Reject reasons, each with its own English line: `bad_type`, `too_large`, `no_cat`, `multi_cat`, `human_face`, `nsfw`, `cat_too_small`, `blurry`, `too_dark`.

An AWS throw, while soft mode is on, becomes `{ ok: true }`. Soft mode off becomes a retry message and the photo stays off the card. A passed or soft-passed image is the only one stored for the card.

Blur and brightness are measured on the full frame in the route, because Rekognition face quality does not apply to a cat. The metric is a small heuristic with a `ponytail:` comment naming the ceiling and the upgrade path. Constants live next to `judgeCat` so tests can pin them.

### 4.5 Errors and edges

- Wrong type or oversize files never call Rekognition.
- An empty video pool still shows the card, then an English "no film yet" line and start over. A pool of one URL always plays that URL.
- Unknown session is 404. A job poll before `rendering` returns the current step and no new messages.
- Voucher data is not a field that gets exported. The fake code exists only in the reply bubbles.

### 4.6 Tests

No network. Clock, video picker, and Rekognition sender are injected.

| File | Pins |
|------|------|
| `tests/sliverspoon-machine.test.ts` | Step order, empty name, 12-character cut, consent gate, decline ends, quiz buttons, Back, card slots, injected video pick, empty pool, voucher re-ask, fake code with no lead field, start over |
| `tests/sliverspoon-qc.test.ts` | One pass, and one fail each for no cat, multi cat, human face, nsfw, small box, blur, darkness |
| `tests/sliverspoon-api.test.ts` | Cookie 401, image ignored off the photo step, QC fail stays on photo, AWS error soft-accepts into the quiz |

Done means `npm run check` exits 0, `npm run build` passes, and a manual pass on `/sliverspoon` covers a rejected photo, an accepted photo, quiz Back, the card, a muted video, the fake voucher, and start over.

### 4.7 Files

New: `lib/sliverspoon/{types,copy,machine,qc,rekognition,store,env}.ts`, `app/sliverspoon/page.tsx`, `app/sliverspoon/SliverSpoonChat.tsx`, `app/api/sliverspoon/{session,message,job}/route.ts`, the three test files above.

Touched: `lib/demo-access.ts` (`DemoId`), `.env.example`.

Not touched: `lib/huggies/*`, Hyundai chat, MySQL schema.
