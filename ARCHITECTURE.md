# Pre-visit (Cura AI) — How everything works

This is a chatbot that turns a conversation into: an urgency verdict, a
recommended specialist, nearby hospitals, and — for a small onboarded set of hospitals — an AI
phone call that actually books the appointment and produces a scannable, downloadable proof.
Every triage turn is independently answered by **three LLMs** (Groq, Gemini, and DeepSeek V3 via
OpenRouter) and decided by majority vote, and users can create a real account (mobile + OTP)
against a separate Java backend.

Stack: Next.js 16 (App Router, Turbopack) · React 19 · Tailwind v4 + shadcn/ui · Groq + Google
Gemini + OpenRouter/DeepSeek V3 (3-way LLM council) · Twilio (voice calls) · Google Places API ·
ngrok (local webhook tunnel) · a separate Java + Postgres backend (auth only, Docker) ·
localStorage (appointment persistence, no appointments database).

---

## 1. The chat itself (`src/app/page.tsx`)

Every user message goes through one cheap local check before anything costs money:

**Emergency regex short-circuit** (`getEmergencyResult` in `src/lib/cura.ts`) — a fixed list of
red-flag patterns (chest pain, stroke signs, can't breathe, uncontrolled bleeding, unconscious,
anaphylaxis). If the raw text matches, the app **never calls an LLM** — it immediately shows a
canned "seek emergency help now" verdict. This is a safety backstop, not the primary path.

If it's not an obvious emergency, the message goes to `/api/cura-turn`, which runs the **3-model
council** (see §1a) and returns a single consensus turn — either the next clarifying question or
a final verdict. The prompt (`TRIAGE_SYSTEM_PROMPT` in `src/lib/cura.ts`) enforces a hard
**minimum of 3 and maximum of 10** clarifying questions per round — enforced twice: once in the
prompt, and again in code (`mustKeepAsking` / `mustFinish` in the route) as a backstop that
doesn't trust any model to count correctly.

If `done: true` comes back, the message becomes a `VerdictCard` (with an `AiCouncilCard` showing
the vote breakdown) instead of a plain chat bubble. If the user replies again after a verdict, the
conversation re-opens (marked internally by a `[[VERDICT]]` prefix on the stored message) rather
than being treated as a new session.

> **Dead code note:** `src/lib/cura.ts` still contains an older rule-based system
> (`scenarios`, `matchScenario`, `getFallbackResult`, `getEscalationResult`) from before the real
> LLM integration existed. Only `getEmergencyResult` (the regex check above) is still actually
> called — the rest has no remaining call sites. Not removed yet; flagged here so it's not
> mistaken for the live logic.

**Body map** (`BodyMapDialog`, using `@broberg/bodymap`) — lets the user tap a body region and
set intensity/quality; the generated phrase goes into an editable text field, and only gets
appended to the chat input when the dialog closes (not on every tap).

**"Thinking" indicator** — while the council resolves (4–12s for three real LLM calls),
`TypingDots` rotates through a decorative status line ("Consulting Groq…", "Cross-checking with
Gemini…", "Verifying with DeepSeek V3…", "Comparing answers…") with each provider's real brand
icon (`public/icons/thinking/{openai,gemini,deepseek}.svg`, official simple-icons SVGs — OpenAI's
because Groq is actually serving `openai/gpt-oss-120b`, not a Groq-branded model). Purely
cosmetic — the real per-model progress is logged to the browser console (see §1a) — but it keeps
the wait from reading as a frozen UI.

### 1a. The 3-model council (`src/lib/multi-llm-turn.ts`, `/api/cura-turn`)

Replaces an earlier two-call design (stream a Groq-only reply, then classify it) with a single
round where **Groq (`openai/gpt-oss-120b`), Gemini (`gemini-flash-latest`), and DeepSeek V3
(`deepseek/deepseek-chat` via OpenRouter)** each independently generate the **entire** next turn —
not just an urgency score, the actual question or verdict text — in parallel
(`Promise.all`, never sequential, so one slow/timed-out provider can't hold up the other two).

**Consensus (`pickConsensus`)** votes on the *decision*, not the wording (three independent
models essentially never phrase things identically):
1. Majority vote on `done` (keep asking vs. conclude) — ties break toward **not** concluding,
   since an extra question is harmless but concluding early on a coin-flip could skip a question
   that would've caught a red flag.
2. Among voters agreeing with that majority, majority vote on `urgency` — ties break toward the
   **more severe** option (`URGENCY_ORDER`), never silently rounded down.
3. The winning voter's own text is shown verbatim — nothing here blends or rewrites the three
   replies into a synthetic fourth answer.

**Schema-rejection salvage** — Groq/OpenRouter's `strict: true` JSON schema mode rejects the
*whole* generation (an HTTP 400, no completion at all) if the model omits even one required key,
which still happens occasionally despite the prompt insisting every key stay present. Groq's error
body echoes the model's actual (invalid) JSON back as `failed_generation`; `voteFromSchemaError` /
`salvagePartialResult` parse that out, fill sensible defaults for whatever's missing, and treat it
as a real (successful) vote instead of a lost one.

**Graceful degradation** — the system still returns a result with 2/3 or even 1/3 successful
votes; it only throws if all three fail. Gemini uses a hand-written JSON-Schema-subset
(`geminiTurnSchema`) rather than the standard dialect the other two expect, since Gemini's
structured-output format differs (`nullable: true` instead of a type array).

**Browser console logging (`page.tsx` → `logVotesToBrowserConsole`)** — the API response includes
every provider's full raw answer (`votes`, not just the winning `result`), and the client prints
each one to the browser DevTools console (`console.groupCollapsed`, never the visible UI) so "3
AIs independently answered this" is inspectable without cluttering the page.

---

## 2. Finding nearby hospitals (`/api/doctors`)

Once a verdict names a specialist, `DoctorList` asks the browser for geolocation, then POSTs to
`/api/doctors`, which calls **Google Places API (Text Search, `searchText`)** with
`locationBias` around the user's coordinates and `rankPreference: DISTANCE`. Results are
re-sorted server-side by real haversine distance (Places' ranking is a hint, not a guarantee).

Every result also gets a **"Book on Practo"** link (Practo has no booking API, so this just deep
links to their public search results — city resolved via a reverse-geocode call to
`/api/geocode`), and carries a `mapsUrl` (Google's own `googleMapsUri`, or a search-query
fallback) that later flows into the appointment proof (see §5).

---

## 3. The call-bot hospital allowlist — *not every hospital gets AI calling*

This was a deliberate scope restriction: the AI calling agent should only be offered for
hospitals we've actually onboarded, not every random Places result.

- **`src/data/call-bot-hospitals.json`** — a small hand-curated list (currently Bengaluru-area),
  each entry with a real Google `placeId`, phone number, address, and lat/lng — seeded from real
  Places API lookups, not invented.
- **`src/lib/call-bot-hospitals.ts`** — `findCallBotHospital(doctor)` matches a live Places
  result against this list, primarily by `placeId` (stable across different searches for the
  same real-world place), falling back to normalized-name matching for hand-added entries.
- **Reliability fix:** Google's Text Search only returns its own top-ranked ~8 results, and that
  ranking is a black box — an onboarded hospital can be genuinely nearby and still not make the
  cut for a given query's wording. So `/api/doctors` also calls
  `listCallBotHospitalsNear(lat, lng, 10km)` and **force-includes** any onboarded hospital
  actually within range that the organic search missed, merged in and re-sorted by distance.
  This means "is AI booking available" no longer depends on Google's ranking mood.
- In `DoctorList`, a hospital only gets the **"AI booking available"** badge and the **"Have AI
  call to book"** button when `findCallBotHospital` matches it *and* `bookable` is true.
  `bookable` is `false` whenever the triage verdict's urgency is `"emergency"` (set in
  `verdict-card.tsx`) — booking a scheduled call is deliberately not offered for emergencies;
  the recommended action there is to seek care immediately, not schedule a call-ahead.
- **Server-side re-validation:** `/api/appointment-call/start` requires a `hospitalId` and 403s
  if it isn't in the onboarded list — so the client-side gate can't be bypassed by a crafted
  request to call an arbitrary number through the Twilio account.

To add a hospital: look up its real `placeId`, phone, address, and lat/lng via the Places API
(don't hand-type these — a wrong `placeId` silently breaks matching), then add an entry.

---

## 4. The AI phone call itself

### Why ngrok is involved
Twilio calls back into this server twice per call — once to ask "what should the agent say
next" (`/api/appointment-call/voice`), once to report call status
(`/api/appointment-call/status-callback`). Twilio's servers are on the public internet and can't
reach `localhost`, so **ngrok** exposes the local dev server at a public HTTPS URL
(`PUBLIC_BASE_URL` in `.env.local`). The voice webhook deliberately uses `PUBLIC_BASE_URL`, not
`request.url`'s origin — behind ngrok, `request.url` reconstructs from the local bind address
(`localhost:3001`), not the public hostname, which silently breaks Twilio's callback. The same
tunnel URL is also exposed to the client bundle as `NEXT_PUBLIC_BASE_URL` for a second, unrelated
reason — see the QR code in §5.

### Placing the call — `/api/appointment-call/start`
Validates the hospital is onboarded (see §3), creates an in-memory `CallState`
(`src/lib/appointment-call.ts` — a `Map`, not a database; fine for a single dev process, would
need Redis/a real store for production), then calls `client.calls.create(...)`.

**Demo safety valve:** if `DEMO_CALL_OVERRIDE_NUMBER` is set, *every* call rings that number
instead of the real clinic — so a demo never actually dials a stranger. The agent still talks as
if it's calling the real clinic; only where the phone physically rings is redirected.

### The conversation — `/api/appointment-call/voice`
Twilio hits this **once per spoken turn**, stateless each time (no memory of the call between
hits) — the callId in the URL is how the conversation state is found again. Each hit:
1. Generates the agent's next line via Groq (`generateAgentTurn`) — one JSON object per turn:
   `{ say, done, summary }`.
2. Speaks it (`<Say>`), then either `<Gather input="speech">`s the reply (loop continues) or
   `<Hangup>`s (call over).

**Appointment ID enforcement (the "don't just accept a yes" rule):** the agent is instructed
never to mark a booking `"success"` from a verbal "yes" alone — it must get an actual
appointment/confirmation ID from the clinic. This is enforced in code, not just prompt text: if
the model tries to close with `status: "success"` but no `appointmentId`, the code intercepts it
— forces one extra turn asking explicitly for an ID, and if that still comes back empty, the
booking is downgraded to `"failed"` with an explanation. Same rule applies in
`finalizeIncompleteCall` (used when a call ends abruptly — hangup, dropped line — without the
agent ever getting its own closing word in; triggered by the status-callback webhook below).

### Call resolution — `/api/appointment-call/status-callback`
Twilio's call-level status webhook (separate from `/voice`). Handles calls that never connected
(busy/no-answer/failed/canceled → marked failed with a reason) and calls that connected then
ended abruptly (`completed` while our state is still `in_progress` → `finalizeIncompleteCall`
re-reads the transcript and has the model extract the best summary it can, downgraded to failed
if no appointment ID was actually confirmed).

### The UI — `CallBookingDialog`
Polls `/api/appointment-call/status` every 2s while a call is in progress, rendering the live
transcript as it grows. On success, calls `saveAppointment(...)` (see §5) — including the
hospital's Google Maps URL, carried alongside the booking specifically for the proof card/verify
page — and shows a QR proof card immediately.

---

## 5. Persisting the appointment + proving it happened

There's no backend database for appointments — they live in **localStorage**
(`src/lib/appointment-storage.ts`), read/written via `useSyncExternalStore` (shared as
`useAppointments()`) so every card that shows them stays in sync across tabs and survives
reloads. This is scoped deliberately as "still here when you reopen the app on this device," not
a real push notification (that needs OS permission + a service worker, out of scope for a demo) —
and it is **not** tied to the account system in §6 (see Known limitations).

**QR proof** (`src/lib/appointment-proof.ts`, `/appointment/verify`): since there's no backend to
look an appointment up in, the QR can't just encode an ID — whoever scans it (a different phone,
no login) needs the details themselves. So the QR encodes the **appointment details directly**
(including the hospital's Maps link, if one was found), base64url'd into a URL query param
(`/appointment/verify?d=...`). Scanning it opens a self-contained "Confirmed appointment" page
that decodes and renders straight from the URL — no server lookup, no login. The URL is built
from `NEXT_PUBLIC_BASE_URL` (the ngrok tunnel), not `window.location.origin` — in local dev,
`window.location.origin` is `localhost`, which a phone camera on a different device can't reach at
all; the QR would render fine but never actually scan to anything. The code (`AppointmentQrCode`,
`appointment-proof-image.ts`) also uses a lower QR error-correction level (`"L"`) and a wider
quiet zone than the library default, since higher correction makes the code denser and harder for
a phone camera to read at the small sizes it's actually displayed at.

**Downloadable proof** (`downloadAppointmentProofImage`) — composites a PNG "ticket" (appointment
ID, patient/specialist/hospital/doctor/date, and a large QR) on a `<canvas>` client-side and
triggers a browser download. No PDF/image library involved — plain Canvas 2D drawing calls, since
the layout is simple enough that hand-drawing it is less code than a dependency. Available from
both the compact proof card and the `/appointment/verify` page itself (so a receptionist landing
there from a scan can also save it).

**`/appointments`** — a dedicated page listing every saved appointment (stat row: total /
confirmed / needs attention; one rich card per booking with status badge, hospital Maps link, the
QR proof + download button for confirmed bookings, the failure reason for unconfirmed ones, and a
collapsible call transcript). The sidebar's `UpcomingAppointmentCard` only renders the 2 most
recent inline, with a "View all" / "N more appointments" link into this page — it's a quick
glance, not the place to browse several bookings.

---

## 6. Accounts — signup & mobile/OTP login (`/signup`, `/login`)

Real authentication against a **separate Java + Postgres backend** (Docker container, not part of
this repo) — `POST /api/v1/auth/register`, `/send-otp`, `/login` (the last is really "verify
{mobile, otp} and return the matched user row"; there is no bearer token, the backend just returns
the user). That backend sends no CORS headers, so the browser can't call it directly — every call
goes through this app's own proxy routes instead (`src/app/api/auth/{register,send-otp,verify-otp}
/route.ts`, plain server-to-server `fetch`, same pattern as every other external service here),
configured via `BACKEND_BASE_URL`.

- **`src/stores/auth-store.ts`** (Zustand + `persist`, localStorage) holds `user` (the backend's
  user row) as the actual signed-in state. `token` also exists and is wired into
  `src/lib/api-client.ts` (an Axios instance that attaches it as a Bearer header), but nothing
  currently sets it — kept for a future backend revision that does issue one; today, being signed
  in just means `user !== null`.
- **`MobileOtpFlow`** (`src/components/auth/mobile-otp-flow.tsx`) is the shared mobile → OTP
  widget used by both pages. On `/login` the mobile number is typed in. On `/signup`, after
  registration succeeds, the user is asked **"Want to sign in right now?"** — choosing yes drops
  straight into this same component with the just-registered mobile locked in and the first OTP
  sent automatically (no retyping a number just entered on the previous screen).
- The nav (`page.tsx`) reflects sign-in state directly: a "Sign in" link when signed out, or the
  user's first name with a sign-out dropdown when signed in.

---

## 7. Unused starter boilerplate

`src/app/api/chat/route.ts` (a Claude-backed streaming chat endpoint) and
`src/components/chatbot.tsx` are a generic floating-chatbot widget left over from the project
template. `PageContent`'s `showChatbot` prop is `false` on every real page in this app, so it
never renders — it has nothing to do with the Cura triage flow above. Flagged here so it isn't
mistaken for a second, competing chat surface.

---

## Environment variables (`.env.local`)

| Variable | Used for |
|---|---|
| `GROQ_API_KEY` | Groq calls: one vote in the triage council, plus every call-agent turn and incomplete-call summary |
| `GEMINI_API_KEY` | Gemini's vote in the triage council |
| `OPENROUTER_API_KEY` | DeepSeek V3's vote in the triage council (routed through OpenRouter) |
| `GOOGLE_PLACES_API_KEY` | `/api/doctors` hospital search, `/api/geocode` |
| `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` / `TWILIO_PHONE_NUMBER` | Placing outbound calls |
| `PUBLIC_BASE_URL` | The ngrok HTTPS URL, server-side — Twilio's webhook target; must be updated whenever the tunnel restarts (free tier can also give a stable reserved domain) |
| `NEXT_PUBLIC_BASE_URL` | Same ngrok URL, exposed to the client bundle — used to build a phone-camera-reachable appointment QR/proof URL instead of `localhost` |
| `DEMO_CALL_OVERRIDE_NUMBER` | Redirects every outbound call to this number regardless of which hospital was clicked (demo safety) |
| `BACKEND_BASE_URL` | The Java auth backend's base URL (e.g. `http://localhost:8080`) — used server-side only, by `src/app/api/auth/*` |
| `OPENAI_API_KEY` | Unused — leftover from an earlier iteration; safe to remove |

## Running it locally

```
nvm use 22          # this repo needs a recent Node; the shell's default node (v16) is too old
npm run dev          # starts Next on the port ngrok is tunneling (see PUBLIC_BASE_URL)
ngrok http 3001       # separate terminal — only needed once per session, leave it running
```

The auth backend (`previsit-app` + Postgres) runs separately via Docker — not started by
`npm run dev`; confirm it's up (`docker ps`) and `BACKEND_BASE_URL` points at it before testing
signup/login.

`next.config.ts` has `allowedDevOrigins` set to `*.ngrok-free.dev` / `*.ngrok-free.app` /
`*.ngrok.io` / `*.ngrok.app` — without this, Next's dev server blocks cross-origin requests to
its own JS chunks and RSC data when the app is loaded through the ngrok domain instead of
`localhost`, which looks like "the page loads but nothing is clickable."

## Known demo-scope limitations

- Call state is in-memory (a `Map`) — lost on server restart, and wouldn't work across multiple
  serverless instances. Fine for one dev process, not production.
- Appointments are localStorage-only — per-browser, not shared across devices, and **not linked
  to the account system in §6** — signing in doesn't change which appointments show up, and a
  booking made signed-out isn't attached to any account.
- No route protection: `/login` renders even when already signed in (doesn't redirect home), and
  nothing actually gates the chat, booking, or `/appointments` behind being signed in.
- The onboarded hospital list is hand-curated and currently Bengaluru-only; AI booking won't
  appear for hospitals outside that seeded set no matter where you search.
- The auth backend's `/login` returns no session token — `useAuthStore.token` is unused
  plumbing for a future backend revision, not a security mechanism today.
- `DEMO_CALL_OVERRIDE_NUMBER` means no demo call actually reaches a real clinic — remove it (and
  test carefully) before this is ever pointed at real phone numbers.
