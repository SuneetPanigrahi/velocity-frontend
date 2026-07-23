# Pre-visit (Cura AI) — How everything works

This is a chatbot that turns a conversation into: an urgency verdict, a
recommended specialist, nearby hospitals, and — for a small onboarded set of hospitals — an AI
phone call that actually books the appointment and produces a scannable proof.

Stack: Next.js 16 (App Router, Turbopack) · React 19 · Tailwind v4 + shadcn/ui · Groq (LLM) ·
Twilio (voice calls) · Google Places API · ngrok (local webhook tunnel) · localStorage (client
persistence, no database).

---

## 1. The chat itself (`src/app/page.tsx`)

Every user message goes through one cheap local check before anything costs money:

**Emergency regex short-circuit** (`getEmergencyResult` in `src/lib/cura.ts`) — a fixed list of
red-flag patterns (chest pain, stroke signs, can't breathe, uncontrolled bleeding, unconscious,
anaphylaxis). If the raw text matches, the app **never calls the LLM** — it immediately shows a
canned "seek emergency help now" verdict. This is a safety backstop, not the primary path.

If it's not an obvious emergency, the message goes to the real flow, which is **two Groq
calls per turn**:

1. **`/api/cura-stream`** — streams a plain-text reply (question or verdict) token-by-token via
   Server-Sent Events, so the UI shows it appearing live. Model: `openai/gpt-oss-120b`. The
   prompt (`TRIAGE_STREAMING_SYSTEM_PROMPT`) enforces a hard **minimum of 3 and maximum of 10**
   clarifying questions per round — enforced twice: once in the prompt, and again in code
   (`mustKeepAsking` / `mustFinish` in the route) as a backstop that doesn't trust the model to
   count correctly.
2. **`/api/cura-structure`** — once the full text has streamed in, a second (non-streamed) Groq
   call classifies that *exact* text into structured JSON (`urgency`, `specialist`, `redFlags`,
   `done`, etc.) via a strict JSON schema response format. This call is told to *extract*, not
   re-decide — so the structured verdict can never disagree with what the user already read.

If `done: true` comes back, the message becomes a `VerdictCard` instead of a plain chat bubble.
If the user replies again after a verdict, the conversation re-opens (marked internally by a
`[[VERDICT]]` prefix on the stored message) rather than being treated as a new session.

> **Dead code note:** `src/lib/cura.ts` still contains an older rule-based system
> (`scenarios`, `matchScenario`, `getFallbackResult`, `getEscalationResult`) from before the real
> LLM integration existed. Only `getEmergencyResult` (the regex check above) is still actually
> called — the rest has no remaining call sites. Not removed yet; flagged here so it's not
> mistaken for the live logic.

**Body map** (`BodyMapDialog`, using `@broberg/bodymap`) — lets the user tap a body region and
set intensity/quality; the generated phrase goes into an editable text field, and only gets
appended to the chat input when the dialog closes (not on every tap).

---

## 2. Finding nearby hospitals (`/api/doctors`)

Once a verdict names a specialist, `DoctorList` asks the browser for geolocation, then POSTs to
`/api/doctors`, which calls **Google Places API (Text Search, `searchText`)** with
`locationBias` around the user's coordinates and `rankPreference: DISTANCE`. Results are
re-sorted server-side by real haversine distance (Places' ranking is a hint, not a guarantee).

Every result also gets a **"Book on Practo"** link (Practo has no booking API, so this just deep
links to their public search results — city resolved via a reverse-geocode call to
`/api/geocode`).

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
(`localhost:3001`), not the public hostname, which silently breaks Twilio's callback.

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
transcript as it grows. On success, calls `saveAppointment(...)` (see §5) and shows a QR proof
card immediately.

---

## 5. Persisting the appointment + proving it happened

There's no backend database — appointments live in **localStorage**
(`src/lib/appointment-storage.ts`), read/written via `useSyncExternalStore` so the "Upcoming
appointment" card stays in sync across tabs and survives reloads. This is scoped deliberately as
"still here when you reopen the app on this device," not a real push notification (that needs OS
permission + a service worker, out of scope for a demo).

**QR proof** (`src/lib/appointment-proof.ts`, `/appointment/verify`): since there's no backend
to look an appointment up in, the QR can't just encode an ID — whoever scans it (a different
phone, no login) needs the details themselves. So the QR encodes the **appointment details
directly**, base64url'd into a URL query param (`/appointment/verify?d=...`). Scanning it opens
a self-contained "Confirmed appointment" page that decodes and renders straight from the URL —
no server lookup, no login, works on any phone that can reach the app's URL.

---

## 6. Auth pages (`/login`, `/signup`)

**Visual shell only, by explicit design** — no real authentication logic. Forms have local
loading-state simulation and client-side validation (password match) but no backend call. The
submit handlers are commented exactly where a real API call belongs; the plan is to wire these
to a separate backend API later.

---

## Environment variables (`.env.local`)

| Variable | Used for |
|---|---|
| `GROQ_API_KEY` | All LLM calls (triage chat, structuring, call-agent turns, incomplete-call summaries) |
| `GOOGLE_PLACES_API_KEY` | `/api/doctors` hospital search |
| `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` / `TWILIO_PHONE_NUMBER` | Placing outbound calls |
| `PUBLIC_BASE_URL` | The ngrok HTTPS URL — Twilio's webhook target; must be updated whenever the tunnel restarts (free tier can also give a stable reserved domain) |
| `DEMO_CALL_OVERRIDE_NUMBER` | Redirects every outbound call to this number regardless of which hospital was clicked (demo safety) |

## Running it locally

```
nvm use 20        # this repo needs Node >=20.9; check `node --version` if things look broken
npm run dev        # starts Next on the port ngrok is tunneling (see PUBLIC_BASE_URL)
ngrok http 3001     # separate terminal — only needed once per session, leave it running
```

`next.config.ts` has `allowedDevOrigins` set to `*.ngrok-free.dev` / `*.ngrok-free.app` /
`*.ngrok.io` / `*.ngrok.app` — without this, Next's dev server blocks cross-origin requests to
its own JS chunks and RSC data when the app is loaded through the ngrok domain instead of
`localhost`, which looks like "the page loads but nothing is clickable."

## Known demo-scope limitations

- Call state is in-memory (a `Map`) — lost on server restart, and wouldn't work across multiple
  serverless instances. Fine for one dev process, not production.
- Appointments are localStorage-only — per-browser, not shared across devices.
- The onboarded hospital list is hand-curated and currently Bengaluru-only; AI booking won't
  appear for hospitals outside that seeded set no matter where you search.
- Auth is UI-only — no real accounts, sessions, or backend yet.
- `DEMO_CALL_OVERRIDE_NUMBER` means no demo call actually reaches a real clinic — remove it (and
  test carefully) before this is ever pointed at real phone numbers.
