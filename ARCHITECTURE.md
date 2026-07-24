# Pre-visit (Cura AI) — How everything works

This is a chatbot that turns a conversation into: an urgency verdict, a
recommended specialist, nearby hospitals, and — for a small onboarded set of hospitals — an AI
phone call that actually books the appointment and produces a scannable, downloadable proof.
Every triage turn is independently answered by **three LLMs** (Groq, Gemini, and DeepSeek V3 via
OpenRouter) and decided by majority vote, and users can create a real account (mobile + OTP)
against a separate Java backend.

Beyond the core triage flow, the app also has: a document Q&A tool for uploaded medical reports,
an insurance-card reader that estimates nearby in-network hospitals, and a personal health
reminders module — each an isolated feature bolted onto the same shell, described in §7–§9.

Stack: Next.js 16 (App Router, Turbopack) · React 19 · Tailwind v4 + shadcn/ui · Framer Motion ·
Groq + Google Gemini + OpenRouter/DeepSeek V3 (3-way LLM council, plus Gemini/OpenRouter vision
for document and card reading) · Twilio (voice calls) · Google Places API · ngrok (local webhook
tunnel) · a separate Java + Postgres backend (auth, documents, reminders — Docker) · localStorage
(appointments, document history, and reminder drafts — no local database for any of these).

---

## 1. The chat itself (`src/app/page.tsx`)

Every user message goes through one cheap local check before anything costs money:

**Emergency regex short-circuit** (`getEmergencyResult` in `src/lib/cura.ts`) — a fixed list of
red-flag patterns (chest pain, stroke signs, can't breathe, uncontrolled bleeding, unconscious,
anaphylaxis). If the raw text matches, the app **never calls an LLM** — it immediately shows a
canned "seek emergency help now" verdict. This is a safety backstop, not the primary path.
Matching is **proximity-based, not adjacency-based** — each pattern looks for the trigger word
(e.g. "chest") and a symptom descriptor within a short window of each other, in either order, so
"my chest hurts", "pain in my chest", and "chest feels tight" all match, not just the literal
phrase "chest pain". See §10 for the rest of the emergency-handling UX.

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

**Quick-reply chips** (`computeMultipleChoices`, a pure function of the message list, not stored
state) offer up to 4 canned answers under the AI's question — but only when the question actually
reduces to a short list of options. Two guards keep this honest:
- A question that asks for a numeric scale ("on a scale of 0–10"), a duration/onset ("how long",
  "when did"), or stacks on a compound "...and have you noticed any other symptoms" doesn't fit
  any 4-option bucket — these fall through to the free-text box only, rather than showing chips
  that don't address what was actually asked.
- Category checks (pain quality, throat, fever, rash, joint) are ordered from most to least
  specific, with a bare "hurt"/"injur" substring only used as a last-resort fallback — so "does it
  hurt to swallow" gets the throat chips, not the pain-quality chips, and the opening
  open-ended question ("what symptoms are you experiencing") gets no chips at all.

> **Dead code note:** `src/lib/cura.ts` still contains an older rule-based system
> (`scenarios`, `matchScenario`, `getFallbackResult`, `getEscalationResult`) from before the real
> LLM integration existed. Only `getEmergencyResult` (the regex check above) is still actually
> called — the rest has no remaining call sites. Not removed yet; flagged here so it's not
> mistaken for the live logic.

**Body map** (`BodyMapDialog`, using `@broberg/bodymap`) — lets the user tap a body region and
set intensity/quality; the generated phrase goes into an editable text field, and only gets
appended to the chat input when the dialog closes (not on every tap).

**Voice input** (`VoiceInputButton`) — Web Speech API (`SpeechRecognition`, continuous mode).
Idle state is a single mic button; once recording, it expands into a small control pill with
**Pause/Resume**, **Start over** (clears whatever's been dictated so far and restarts fresh,
rather than appending onto a false start), and **Done**. Pause/resume reuses the same
`SpeechRecognition` instance (`.stop()` then `.start()` again) rather than tearing down and
recreating it; a `pendingIntentRef` tracks *why* the recognizer just stopped (paused vs. done vs.
restarting) since the browser's `onend` event alone doesn't say.

**"Thinking" indicator** — while the council resolves (4–12s for three real LLM calls),
`TypingDots` rotates through a decorative status line ("Consulting Groq…", "Cross-checking with
Gemini…", "Verifying with DeepSeek V3…", "Comparing answers…") with each provider's real brand
icon (`public/icons/thinking/{openai,gemini,deepseek}.svg`, official simple-icons SVGs — OpenAI's
because Groq is actually serving `openai/gpt-oss-120b`, not a Groq-branded model), plus a distinct
"Building consensus…" / "Consensus achieved" label during the council's own resolution phase
(`councilStep`). Purely cosmetic — the real per-model progress is logged to the browser console
(see §1a) — but it keeps the wait from reading as a frozen UI.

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
AIs independently answered this" is inspectable without cluttering the page. The `AiCouncilCard`
on the final verdict shows each model's real reasoning/headline and an "Agrees with consensus" /
"Differing assessment" / "Unavailable" badge per model — no fabricated confidence percentages.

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

**Standalone clinic finder** (`HospitalFinder`, the "Find a Clinic" / `find_hospitals` stage) —
the same search, sort, and filter machinery as the in-chat `DoctorList`, but reachable directly
from the dashboard without going through triage first (a "Book Clinic Consultation" quick action,
or the emergency quick-actions in §10). Bookings made from here have no prior AI symptom
assessment, so `buildGeneralBookingResult` constructs an honest, explicitly-labeled
`TriageResult` ("General consultation booking... without a prior AI symptom assessment") to feed
the existing `CallBookingDialog`, rather than pretending a diagnosis happened. It also has a
**name search box** — filters the current result list as you type, and a **Search** button that
re-runs the nearby lookup using the typed name directly, for when the place you want isn't in the
current category's results.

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
  `bookable` is `false` whenever the triage verdict's urgency is `"emergency"` — booking a
  scheduled call is deliberately not offered for emergencies; the recommended action there is to
  seek care immediately, not schedule a call-ahead (see §10).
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
page — and shows a QR proof card immediately. On a **failed** booking, a **"Call again"** button
appears alongside "Close" — resets the dialog back to the form stage with the patient
name/date/time still filled in (a failed call usually means the clinic wants a different slot, so
the user adjusts rather than blindly resubmitting the exact thing that just failed) with no stale
failure info carried over.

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
all; **the QR code image itself still renders and scans fine either way** — what changes is only
whether the URL it points to is reachable from a different device. If `NEXT_PUBLIC_BASE_URL` isn't
set, double-check it's pointed at the current ngrok tunnel (it changes every restart on the free
tier) before assuming the QR itself is broken. The code (`AppointmentQrCode`,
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

**The final "Your Visit is Ready" checklist** (dashboard `visit_ready` stage) reflects real state,
not a fixed list of checkmarks — "AI Medical Council Consensus Verified" is only checked when a
council actually ran (`!!lastCouncil`; false for an emergency-shortcut verdict, which
deliberately skips the council), and "Clinic Visit Appt Scheduled" is only checked when the most
recent booking actually succeeded (`latestBookingDetails?.summary.status === "success"`).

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
  user's first name with a sign-out dropdown when signed in. Reminders (§9) additionally gate
  *all* interaction behind being signed in, since they're saved per-user; appointments and
  documents don't (see Known limitations).

---

## 7. Document Q&A — "Ask about your reports" (`/documents`)

A second, independent capability on the same Java backend as §6 (same container, same
`BACKEND_BASE_URL`) — upload any document, then ask plain-English questions about it. Deliberately
kept as its own standalone page rather than folded into the triage chat: the triage chat is a
3-model council answering structured symptom questions; this is one backend doing unstructured
document Q&A with **no conversation memory** (the schema only has `documents`/`users` tables — no
chat-history table — so each question is answered fresh against the document's extracted text
alone, not against prior turns in the same thread).

- **`POST /api/documents/upload`** → backend's `/api/v1/documents/upload` (`multipart/form-data`,
  field `file`). The backend runs the file through **Apache Tika** server-side, so it isn't
  plain-text-only. Returns `{documentId, fileName}`.
- **`POST /api/documents/ask`** → backend's `/api/v1/chat` (named "ask" on our side — clearer than
  mirroring the backend's generic route name). `{documentId, question}` → `{answer}`, grounded in
  that document's extracted text.
- No GET/list endpoint exists on the backend, and documents have no `user_id` column — there's no
  server-side ownership or history. "My reports" is tracked entirely client-side
  (`src/lib/document-storage.ts`, the same per-user-namespaced-localStorage +
  `useSyncExternalStore` pattern as appointments in §5), purely for a tidier personal list on this
  device — sign-in is *not* required to use the feature itself.
- Same CORS situation as §6 (no `Access-Control-Allow-Origin` from the backend) — proxied through
  the two Next.js routes above rather than called directly from the browser.

---

## 8. Insurance card → nearby network hospitals

"Upload your insurance card, see nearby hospitals likely in-network" — deliberately built to
**never show static/invented data**: every hospital shown is a real, live Places result, and the
insurer-network match is an LLM estimate constrained to only pick from that real list, always
labeled as an estimate rather than a verified feed.

- **`POST /api/insurance/extract`** (`src/app/api/insurance/extract/route.ts`) — reads a photo of
  an insurance card and extracts `{insurerName, policyNumber, memberName, planType, cardType,
  confidence, notes}`. Tries **Gemini** (`gemini-flash-latest`, vision) first; if that fails
  (Gemini's free tier shares one small daily quota — 20 requests/day on this project — across
  *every* Gemini call in the whole app, including every triage turn, so it runs dry fast), falls
  back to **OpenRouter's free vision model** (`google/gemma-4-26b-a4b-it:free`) — a second,
  independent quota, so a busy/exhausted Gemini doesn't block card reading entirely. If both fail,
  a rate-limit-shaped error is translated to a plain-English "temporarily busy, try again in a
  minute" message rather than surfacing the raw provider error.
- **`POST /api/insurance/network-match`** (`src/app/api/insurance/network-match/route.ts`) — given
  the extracted insurer name and a list of real, already-fetched Places results (`placeId`, name,
  address), asks **Groq** (`openai/gpt-oss-120b`) to identify which of *those specific* hospitals
  are likely/possibly in that insurer's network, based on well-known chain affiliations (Apollo,
  Fortis, Manipal, etc.). The model is told to only ever return a `placeId` from the list it was
  given and to leave a hospital out entirely rather than guess — and the response is **defensively
  re-filtered server-side** against the real `placeId` set in case it invents one anyway.
- **`InsuranceNetworkFinder`** (the UI, `insurance_network` dashboard stage) — upload → extracted
  card fields shown with an editable insurer-name field (in case OCR misread it) → confirm →
  searches nearby hospitals and runs the network match → results, each hospital tagged
  "Likely"/"Possible" in-network with the model's stated reason, under a permanent disclaimer
  banner ("AI-estimated — not a live feed... always confirm cashless status with the hospital or
  insurer directly").

---

## 9. Health Reminders (`/reminders`)

A dedicated "Health Reminders" page — view, add, edit, and delete reminders for appointments,
tests, and medications — built as a fully isolated feature (its own schema, storage, API route,
and components) that touches no existing module, flow, or auth logic.

- **`src/lib/reminders.ts`** — schemas matching the backend's batch-save contract:
  `{userId, reminders: [{eventName, eventDateTime, reminderDateTime}]}`.
- **`src/lib/reminder-storage.ts`** — the same per-user-namespaced-localStorage +
  `useSyncExternalStore` pattern as appointments/documents. This is the **working draft** — add,
  edit, and delete all happen instantly against this local list, so several reminders can be
  queued up before anything is sent to a server.
- **`POST /api/reminders`** (`src/app/api/reminders/route.ts`) proxies the whole current draft
  list to the Java backend's `POST /api/v1/reminders` in one batch, fired by a single **"Save
  Reminders"** button (disabled while in flight, to avoid a duplicate submit) — success shows a
  toast, failure shows the backend's real message (or a plain-English fallback) rather than
  swallowing it.
  > **Backend gap:** as of this writing, `/api/v1/reminders` is **not yet implemented** on the
  > Java backend — both GET and POST return a generic 500 with no corresponding backend log
  > activity or exception trace (confirmed by direct `curl`, and by comparison with a known-real
  > endpoint's specific error response), and the DB schema doesn't have a `reminders` table yet.
  > The frontend is fully built and will work the moment the backend catches up; until then,
  > "Save Reminders" reaches a real (currently-failing) endpoint and shows that failure honestly.
- **Auth-gated entirely** — unlike appointments/documents, this page requires being signed in
  (reminders are meaningfully "yours" in a way a device-local booking history isn't): with no
  user, the whole interactive surface is replaced by a "Sign in to manage your health reminders"
  prompt, and every mutation function takes the current `user.id` explicitly rather than reading
  it from a global.
- **UI** (`ReminderCard`, `ReminderForm`, `DeleteReminderDialog`) — card grid with Framer Motion
  entry/exit animations, a modal form (event name, event date/time, reminder date/time) with
  validation (all three required, reminder date/time can't be after the event's), and a
  confirmation dialog before delete — same shadcn/ui + Framer Motion vocabulary as the rest of the
  app, no new dependencies.

---

## 10. Emergency handling, end to end

The regex backstop in §1 is only the entry point; what happens *after* an emergency is detected
was tightened up so a flagged patient is never just handed a generic "book a routine appointment"
screen:

- **The Clinical Handoff screen** (`doctor_handoff` stage) shows a dedicated red **"Seek Emergency
  Help Now"** banner — the verdict's own `nextAction` text (e.g. "Call 112 now in India, or go to
  the nearest emergency department...") plus a tap-to-call `tel:112` link — above the clinician
  handoff record, whenever `lastVerdict.urgency === "emergency"`. Previously this instruction
  existed in the data model but was never actually rendered anywhere.
- **The Live AI Panel** (visible throughout the guided interview, not just at the end) shows the
  same escalation the moment the *live*, still-in-progress assessment reads "Emergency" —
  **Call 112 now**, **Show hospitals nearby** (jumps straight to the standalone clinic finder,
  §2), and **Book on Practo** — so a patient whose answers already look like an emergency doesn't
  have to keep answering more interview questions before getting an actionable option. This can
  fire from a real LLM-driven assessment (a genuine multi-turn escalation, distinct from the
  instant regex shortcut in §1), which is also why `BookOnPractoButton` was promoted from a
  private helper inside `DoctorList` to an exported component both surfaces share.
- **Stale-booking guard** (`bookingBaselineIdRef` in `page.tsx`) — the effect that auto-advances
  from `doctor_handoff` to `visit_ready` once a booking completes used to check only "does *any*
  appointment exist in local storage", which meant anyone who'd ever booked something before (from
  an earlier session, or earlier testing) would skip straight past the emergency banner and the
  whole handoff screen the instant it loaded. It now snapshots the most recent appointment id at
  the moment `doctor_handoff` is entered and only advances once a genuinely *new* booking appears
  after that point.

---

## 11. Branding, navigation & small polish

- **Logo** (`public/logo-icon.png`, also `src/app/icon.png` for the browser tab favicon via
  Next's App Router icon convention) — a teal shield-and-cross mark extracted from the full
  lockup artwork, with its near-black background keyed to transparent so the shield/cross read as
  a clean cutout against either a light or dark navbar.
- **Navbar logo → always back to the dashboard** — clicking "Pre-visit" in the navbar from
  anywhere mid-flow (guided consultation, report upload, hospital finder, clinical handoff, etc.)
  now always resets to the dashboard, even though the route (`/`) doesn't change and a plain
  `<Link>` click alone wouldn't remount the page. `Navbar` takes an optional `onTitleClick`,
  threaded through `PageContent` as `onNavbarTitleClick`, wired only on the home page to
  `handleRestart("dashboard")` — every other page's navbar is unaffected.
- **Time-of-day greeting** — the dashboard's "Good Morning, {name}" is computed from the real
  local hour (`timeBasedGreeting()`: Morning before 12, Afternoon before 5pm, Evening after),
  swapped in only after mount (via the existing `useMounted()` hook) so the server-rendered
  "Good Morning" placeholder never mismatches the client's real time during hydration.
  `useMounted()` itself is a small `useSyncExternalStore`-based hook (`src/hooks/use-mounted.ts`)
  used anywhere client-only state needs to render without tripping React's
  set-state-in-effect lint rule.
- **Chat bubble sizing** — message bubbles were stretching to their `max-w-[85%]` cap even for a
  two-word message; adding `w-fit` alongside the existing max-width makes each bubble hug its own
  content, matching normal chat-UI expectations.

---

## 12. Unused starter boilerplate

`src/app/api/chat/route.ts` (a Claude-backed streaming chat endpoint) and
`src/components/chatbot.tsx` are a generic floating-chatbot widget left over from the project
template. `PageContent`'s `showChatbot` prop is `false` on every real page in this app, so it
never renders — it has nothing to do with the Cura triage flow above. Flagged here so it isn't
mistaken for a second, competing chat surface.

---

## 13. API routes — full reference

Every route lives under `src/app/api/`. Routes marked "proxy" do no independent work beyond
validating the request and forwarding it server-side to an external service (mainly so browser
CORS restrictions and secret API keys never reach the client bundle).

| Route | Method | Type | What it does |
|---|---|---|---|
| `/api/cura-turn` | POST | LLM (3-way) | Runs the triage council (§1a) — Groq + Gemini + DeepSeek V3 in parallel, returns the consensus `{result, council, votes}` for one conversation turn. |
| `/api/doctors` | POST | Places + merge | Text-searches Google Places near given coordinates for a specialist, re-sorts by real distance, force-merges any onboarded call-bot hospital in range that Places' own ranking missed (§3). |
| `/api/geocode` | POST | Places (reverse) | Lat/lng → city name, used to resolve a Practo search-link city and to avoid re-prompting geolocation once already known. |
| `/api/appointment-call/start` | POST | Twilio | Validates the hospital is onboarded (403s otherwise), creates in-memory `CallState`, places the outbound Twilio call (§4). |
| `/api/appointment-call/voice` | POST | Twilio webhook + Groq | Twilio hits this per spoken turn; generates the agent's next line, returns TwiML (`<Say>`/`<Gather>`/`<Hangup>`). |
| `/api/appointment-call/status` | GET | Internal poll | `CallBookingDialog` polls this every 2s for the live transcript + terminal status of one call. |
| `/api/appointment-call/status-callback` | POST | Twilio webhook | Twilio's call-level status webhook — handles never-connected and abruptly-ended calls (§4). |
| `/api/auth/register` | POST | Proxy → Java backend | `{name, dob, gender, mobile, email}` → backend `/api/v1/auth/register`. |
| `/api/auth/send-otp` | POST | Proxy → Java backend | `{mobile}` → backend `/api/v1/auth/send-otp`. |
| `/api/auth/verify-otp` | POST | Proxy → Java backend | `{mobile, otp}` → backend `/api/v1/auth/login`, returns the matched user row. |
| `/api/documents/upload` | POST | Proxy → Java backend | Forwards the browser's `FormData` as-is to `/api/v1/documents/upload` (Tika-parsed server-side) → `{documentId, fileName}` (§7). |
| `/api/documents/ask` | POST | Proxy → Java backend | `{documentId, question}` → backend `/api/v1/chat` → `{answer}`, grounded in that document only, no memory across questions (§7). |
| `/api/insurance/extract` | POST | Gemini vision → OpenRouter vision fallback | Insurance card photo → extracted fields, with automatic fallback to a second, independently-quota'd vision model (§8). |
| `/api/insurance/network-match` | POST | Groq | Insurer name + real Places results → which are likely/possibly in-network, constrained to the given `placeId` set and re-validated server-side (§8). |
| `/api/reminders` | POST | Proxy → Java backend | `{userId, reminders[]}` → backend `/api/v1/reminders` (batch save). **Backend endpoint not yet implemented** — see §9. |
| `/api/chat` | POST | Unused boilerplate | Claude-backed generic streaming chat — leftover from the project template, never rendered (§12). |

---

## Environment variables (`.env.local`)

| Variable | Used for |
|---|---|
| `GROQ_API_KEY` | Groq calls: one vote in the triage council, every call-agent turn and incomplete-call summary, and the insurance network-match model |
| `GEMINI_API_KEY` | Gemini's vote in the triage council, and the primary insurance-card vision model |
| `OPENROUTER_API_KEY` | DeepSeek V3's vote in the triage council, and the fallback insurance-card vision model (both routed through OpenRouter) |
| `GOOGLE_PLACES_API_KEY` | `/api/doctors` hospital search, `/api/geocode` |
| `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` / `TWILIO_PHONE_NUMBER` | Placing outbound calls |
| `PUBLIC_BASE_URL` | The ngrok HTTPS URL, server-side — Twilio's webhook target; must be updated whenever the tunnel restarts (free tier can also give a stable reserved domain) |
| `NEXT_PUBLIC_BASE_URL` | Same ngrok URL, exposed to the client bundle — used to build a phone-camera-reachable appointment QR/proof URL instead of `localhost` |
| `DEMO_CALL_OVERRIDE_NUMBER` | Redirects every outbound call to this number regardless of which hospital was clicked (demo safety) |
| `BACKEND_BASE_URL` | The Java backend's base URL (e.g. `http://localhost:8080`) — used server-side only, by `src/app/api/auth/*`, `src/app/api/documents/*`, and `src/app/api/reminders` |
| `OPENAI_API_KEY` | Unused — leftover from an earlier iteration; safe to remove |

## Running it locally

```
nvm use 22          # this repo needs a recent Node; the shell's default node (v16) is too old
npm run dev          # starts Next on the port ngrok is tunneling (see PUBLIC_BASE_URL)
ngrok http 3001       # separate terminal — only needed once per session, leave it running
```

The backend (`previsit-app` + Postgres — auth, documents, and eventually reminders) runs
separately via Docker — not started by `npm run dev`; confirm it's up (`docker ps`) and
`BACKEND_BASE_URL` points at it before testing signup/login, document upload/Q&A, or reminders.

`next.config.ts` has `allowedDevOrigins` set to `*.ngrok-free.dev` / `*.ngrok-free.app` /
`*.ngrok.io` / `*.ngrok.app` — without this, Next's dev server blocks cross-origin requests to
its own JS chunks and RSC data when the app is loaded through the ngrok domain instead of
`localhost`, which looks like "the page loads but nothing is clickable."

## Known demo-scope limitations

- Call state is in-memory (a `Map`) — lost on server restart, and wouldn't work across multiple
  serverless instances. Fine for one dev process, not production.
- Appointments and document history are localStorage-only — per-browser, not shared across
  devices, and **not linked to the account system in §6** — signing in doesn't change which
  appointments/reports show up, and a booking or upload made signed-out isn't attached to any
  account. Reminders (§9) are the one module that *is* account-gated end to end.
- No route protection: `/login` renders even when already signed in (doesn't redirect home), and
  nothing actually gates the chat, booking, `/appointments`, or `/documents` behind being signed
  in (only `/reminders` requires it).
- The onboarded hospital list is hand-curated and currently Bengaluru-only; AI booking won't
  appear for hospitals outside that seeded set no matter where you search.
- The auth backend's `/login` returns no session token — `useAuthStore.token` is unused
  plumbing for a future backend revision, not a security mechanism today.
- `DEMO_CALL_OVERRIDE_NUMBER` means no demo call actually reaches a real clinic — remove it (and
  test carefully) before this is ever pointed at real phone numbers.
- The insurer-network match (§8) is an LLM estimate based on general chain-affiliation knowledge,
  not a live insurer feed — always labeled as such in the UI, and should never be treated as a
  guarantee of cashless coverage.
- The `/api/reminders` backend endpoint doesn't exist yet (§9) — the frontend is complete and
  will start working the moment it's implemented.
- Gemini's free tier shares one small daily quota (20 requests/day on this project) across *every*
  Gemini call in the app — the triage council and insurance-card extraction both draw from it, so
  heavy use of one can make the other start failing over to its fallback provider sooner than
  expected.
