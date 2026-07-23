import Groq from "groq-sdk";
import { z } from "zod";

// ---------------------------------------------------------------------------------------------
// The agent: a real outbound phone call, placed via Twilio, where an LLM plays the AI caller's
// side of a turn-by-turn conversation with clinic reception staff. Twilio has no persistent
// connection to our server between turns — each spoken exchange is its own stateless webhook
// POST (see /api/appointment-call/voice) carrying only a CallSid and the clinic's transcribed
// speech, so the actual conversation state (transcript, turn count, patient info) has to live
// somewhere else in between. That's `callStates` below.
// ---------------------------------------------------------------------------------------------

export const bookingSummarySchema = z.object({
  doctor: z.string().nullable(),
  hospital: z.string().nullable(),
  date: z.string().nullable(),
  time: z.string().nullable(),
  consultationType: z.string().nullable(),
  // The clinic's own appointment/confirmation ID — required for a "success" status. A verbal
  // "yes, it's booked" alone is never enough to trust; see the enforcement in generateAgentTurn
  // and finalizeIncompleteCall below, which downgrade any "success" missing this to "failed".
  appointmentId: z.string().nullable(),
  status: z.enum(["success", "failed"]),
  reason: z.string().nullable(),
});
export type BookingSummary = z.infer<typeof bookingSummarySchema>;

const agentTurnSchema = z.object({
  // What the agent says next, in one natural spoken turn — not narration, just the words.
  say: z.string().min(1),
  // True once the call has reached a real end state (booked, refused, or the agent has given
  // up) — the caller hangs up right after this turn plays.
  done: z.boolean(),
  summary: bookingSummarySchema.nullable(),
});

export const transcriptTurnSchema = z.object({
  speaker: z.enum(["agent", "clinic"]),
  text: z.string(),
});
export type TranscriptTurn = z.infer<typeof transcriptTurnSchema>;

export type CallStatus = "in_progress" | "success" | "failed";

export type CallState = {
  id: string;
  systemPrompt: string;
  transcript: TranscriptTurn[];
  status: CallStatus;
  summary: BookingSummary | null;
  turns: number;
  silentTurns: number;
  // Whether the agent has already been forced to push back once on an unconfirmed "yes" and
  // ask for an appointment ID (see generateAgentTurn). Only one forced retry per call — if the
  // clinic still won't give an ID after that, the booking is marked failed.
  idRetryUsed: boolean;
  clinicName: string;
  callSid: string | null;
};

export type AgentInput = {
  patientName: string;
  symptoms: string;
  diagnosis: string;
  severity: string;
  specialist: string;
  preferredDate: string;
  preferredTime: string;
  clinicName: string;
};

// In-memory only — fine for a single long-running dev/demo server, where a call's few turns
// all land on the same process. It will NOT survive a restart or work across multiple
// serverless instances (e.g. separate Vercel function invocations landing on different
// machines); a real deployment needs this moved to Redis/a database keyed the same way.
const callStates = new Map<string, CallState>();

export function createCallState(id: string, input: AgentInput): CallState {
  const state: CallState = {
    id,
    systemPrompt: buildSystemPrompt(input),
    transcript: [],
    status: "in_progress",
    summary: null,
    turns: 0,
    silentTurns: 0,
    idRetryUsed: false,
    clinicName: input.clinicName,
    callSid: null,
  };
  callStates.set(id, state);
  return state;
}

export function getCallState(id: string): CallState | undefined {
  return callStates.get(id);
}

// Twilio's outbound REST call only returns the CallSid after `createCallState`, so it's
// attached in a second step once known.
export function attachCallSid(id: string, callSid: string) {
  const state = callStates.get(id);
  if (state) state.callSid = callSid;
}

export function markCallFailed(id: string, reason: string) {
  const state = callStates.get(id);
  if (!state || state.status !== "in_progress") return;
  state.status = "failed";
  state.summary = {
    doctor: null,
    hospital: state.clinicName,
    date: null,
    time: null,
    consultationType: null,
    appointmentId: null,
    status: "failed",
    reason,
  };
}

// The agent only ever produces a summary as part of a "done": true turn — but a real phone
// call can just end (the other side hangs up, the line drops) without the agent ever getting
// that last word in. Twilio's call-status webhook still tells us the call is over even then
// (see /api/appointment-call/status-callback), so this is the fallback: re-read whatever
// transcript exists and have the model extract the best summary it can from it, rather than
// leaving the call stuck showing "in progress" forever.
export async function finalizeIncompleteCall(id: string) {
  const state = callStates.get(id);
  if (!state || state.status !== "in_progress") return;

  if (state.transcript.length === 0) {
    markCallFailed(id, "The call ended before it connected to anyone.");
    return;
  }

  try {
    const groq = new Groq({ apiKey: process.env.GROQ_API_KEY, timeout: REQUEST_TIMEOUT_MS });
    const responseJsonSchema = z.toJSONSchema(bookingSummarySchema);
    const transcriptText = state.transcript.map((turn) => `${turn.speaker === "agent" ? "You" : "Clinic"}: ${turn.text}`).join("\n");

    const response = await groq.chat.completions.create({
      model: "openai/gpt-oss-120b",
      messages: [
        { role: "system", content: state.systemPrompt },
        {
          role: "user",
          content: `The call ended abruptly (hung up or disconnected) after this partial conversation — you never got to give a final summary. Extract the best booking summary you honestly can from what was actually said. If nothing was confirmed, mark status "failed" and explain why in "reason".\n\nConversation:\n${transcriptText}`,
        },
      ],
      response_format: { type: "json_schema", json_schema: { name: "booking_summary", schema: responseJsonSchema, strict: true } },
    });

    const text = response.choices[0]?.message?.content;
    if (!text) throw new Error("Empty response from model");

    const summary = bookingSummarySchema.parse(JSON.parse(text));
    // Same rule as the live call path (generateAgentTurn below): a "success" without an actual
    // appointment ID from the clinic isn't a confirmed booking, it's just the model guessing
    // optimistically from an ambiguous transcript.
    if (summary.status === "success" && !summary.appointmentId?.trim()) {
      summary.status = "failed";
      summary.reason = "The call ended before an appointment ID was confirmed, so this wasn't counted as a confirmed booking.";
    }
    state.status = summary.status;
    state.summary = summary;
  } catch (error) {
    console.error(`[appointment-call] finalizeIncompleteCall failed for ${id}`, error);
    markCallFailed(id, "The call ended and we couldn't work out what was agreed.");
  }
}

function buildSystemPrompt(input: AgentInput): string {
  return `You are an autonomous AI Healthcare Appointment Agent.

Your only responsibility is to successfully book an appointment for the patient.

Never diagnose.
Never change medical advice.
Only coordinate the appointment.

---------------------------------------------------

PATIENT

Name: ${input.patientName}
Symptoms: ${input.symptoms}
Diagnosis: ${input.diagnosis}
Severity: ${input.severity}
Recommended Specialist: ${input.specialist}
Preferred Date: ${input.preferredDate || "as soon as possible"}
Preferred Time: ${input.preferredTime || "any time"}
Clinic being called: ${input.clinicName}

---------------------------------------------------

YOUR GOALS

1. Introduce yourself.
2. Tell the clinic you are an AI assistant calling on behalf of the patient.
3. Explain the medical specialty required.
4. Ask for the earliest appointment.
5. If the requested time is unavailable, negotiate another slot.
6. Confirm Doctor Name, Hospital, Date, Time, Consultation Type, and — most importantly — a
   specific Appointment ID or confirmation number. A booking is not considered confirmed
   without one.
7. Repeat the final booking details.
8. Thank the receptionist.

RULES

Be polite. Speak naturally, in one short turn at a time — you are on a live phone call, not
writing an email. Do not interrupt. Never invent a booking confirmation you were not actually
given. If unavailable, ask for another slot. If the clinic asks for the patient's name, provide
it. If they ask symptoms, summarize in one sentence. If they ask urgency, reply using the
severity above. If severity is an emergency, request the earliest available consultation. If
the call is clearly going nowhere (wrong number, no such service, hostile refusal), end
politely and mark the booking failed.

Never mark a booking "success" just because the clinic says "yes", "it's booked", or similar —
that is not confirmation by itself. Before you consider the booking done, explicitly ask:
"Could you give me an appointment ID or confirmation number for our records?" Only set status
to "success" once you actually have a specific ID or number to put in appointmentId. If, after
you ask, the clinic still can't give you one, the booking is not confirmed — end the call and
mark status "failed", explaining why in "reason".

OUTPUT FORMAT

Every turn, respond with JSON: { "say": string, "done": boolean, "summary": null | {
"doctor", "hospital", "date", "time", "consultationType", "appointmentId", "status":
"success" | "failed", "reason" } }. "say" is only what you would actually say out loud next —
one or two sentences, no stage directions. Set "done": true and fill in "summary" only once the
call has reached a real end state (booked, or clearly failed) — that is the final turn, right
before hanging up.`;
}

const MAX_TURNS = 8;
const MAX_SILENT_TURNS = 2;
const REQUEST_TIMEOUT_MS = 15_000;

// Generates the agent's next spoken line given what the clinic just said (null for the very
// first turn of the call, before anyone on the clinic side has spoken). Mutates `state` in
// place (appends to the transcript, bumps counters) since callers always hold the canonical
// state object for this call, not a copy.
export async function generateAgentTurn(state: CallState, clinicUtterance: string | null): Promise<{ say: string; done: boolean }> {
  if (clinicUtterance !== null && clinicUtterance.trim().length > 0) {
    state.transcript.push({ speaker: "clinic", text: clinicUtterance });
    state.silentTurns = 0;
  } else if (clinicUtterance !== null) {
    state.silentTurns += 1;
  }

  if (state.turns >= MAX_TURNS || state.silentTurns >= MAX_SILENT_TURNS) {
    const say = "I don't want to take up more of your time — I'll try another nearby clinic instead. Thank you, goodbye.";
    state.transcript.push({ speaker: "agent", text: say });
    state.status = "failed";
    state.summary = {
      doctor: null,
      hospital: state.clinicName,
      date: null,
      time: null,
      consultationType: null,
      appointmentId: null,
      status: "failed",
      reason: state.silentTurns >= MAX_SILENT_TURNS ? "No response from the clinic." : "Call exceeded the maximum number of turns.",
    };
    return { say, done: true };
  }

  const groq = new Groq({ apiKey: process.env.GROQ_API_KEY, timeout: REQUEST_TIMEOUT_MS });
  const responseJsonSchema = z.toJSONSchema(agentTurnSchema);

  const conversationSoFar =
    state.transcript.length === 0
      ? "(The call has just connected. No one has spoken yet — deliver your opening line.)"
      : state.transcript.map((turn) => `${turn.speaker === "agent" ? "You" : "Clinic"}: ${turn.text}`).join("\n");

  const response = await groq.chat.completions.create({
    model: "openai/gpt-oss-120b",
    messages: [
      { role: "system", content: state.systemPrompt },
      { role: "user", content: `Conversation so far:\n${conversationSoFar}\n\nRespond with your next turn as JSON.` },
    ],
    response_format: { type: "json_schema", json_schema: { name: "agent_turn", schema: responseJsonSchema, strict: true } },
  });

  const text = response.choices[0]?.message?.content;
  if (!text) throw new Error("Empty response from model");

  const parsed = agentTurnSchema.parse(JSON.parse(text));

  // The model is instructed not to do this, but instructions aren't enforcement — trust the
  // code, not the prompt, for the one thing that actually matters here: no appointment ID, no
  // confirmed booking. Computed before pushing to the transcript, since a caught case doesn't
  // use parsed.say as-is (see below).
  const unconfirmedSuccess = parsed.done && parsed.summary?.status === "success" && !parsed.summary.appointmentId?.trim();

  // First time this happens on this call: don't accept it, push back once and ask directly —
  // gives the clinic a real chance to provide an ID before we give up on the booking.
  if (unconfirmedSuccess && !state.idRetryUsed) {
    state.idRetryUsed = true;
    const say = "Before we finish up — could you give me a specific appointment ID or confirmation number for our records?";
    state.transcript.push({ speaker: "agent", text: say });
    state.turns += 1;
    return { say, done: false };
  }

  state.transcript.push({ speaker: "agent", text: parsed.say });
  state.turns += 1;

  if (parsed.done) {
    if (unconfirmedSuccess) {
      // Already asked once (idRetryUsed was set on a prior turn) and still no ID.
      state.status = "failed";
      state.summary = {
        doctor: parsed.summary?.doctor ?? null,
        hospital: parsed.summary?.hospital ?? state.clinicName,
        date: parsed.summary?.date ?? null,
        time: parsed.summary?.time ?? null,
        consultationType: parsed.summary?.consultationType ?? null,
        appointmentId: null,
        status: "failed",
        reason: "The clinic couldn't give an appointment ID to confirm the booking, so it wasn't counted as confirmed.",
      };
    } else {
      state.status = parsed.summary?.status === "success" ? "success" : "failed";
      state.summary = parsed.summary ?? {
        doctor: null,
        hospital: state.clinicName,
        date: null,
        time: null,
        consultationType: null,
        appointmentId: null,
        status: "failed",
        reason: "The call ended without a clear outcome.",
      };
    }
  }

  return { say: parsed.say, done: parsed.done };
}
