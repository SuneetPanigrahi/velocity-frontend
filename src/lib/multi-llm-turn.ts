import Groq from "groq-sdk";
import OpenAI from "openai";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";

import { disclaimer, TRIAGE_SYSTEM_PROMPT, triageResultSchema, type ChatTurn, type TriageResult, type Urgency } from "@/lib/cura";

export type CouncilProvider = "groq" | "openrouter" | "gemini";

// Per-verdict summary shown in AiCouncilCard — a flattened view of the same three votes that
// decided this turn's actual wording (see TurnVote below), not a separate post-hoc check.
export type CouncilVote = {
  provider: CouncilProvider;
  label: string;
  ok: boolean;
  urgency: Urgency | null;
  specialist: string | null;
  // The model's own reasoning/headline for this turn — carried through from TurnVote.result
  // (already computed, just previously discarded here) so the UI can show each model's real
  // words instead of fabricating a summary.
  reasoning: string | null;
  headline: string | null;
  error?: string;
};

export type CouncilResult = {
  majorityUrgency: Urgency | null;
  agreementCount: number;
  totalVoters: number;
  votes: CouncilVote[];
};

// One provider's full independent attempt at the SAME turn — not just urgency/specialist, but
// the entire next question or final verdict, since the whole point of this round is that all
// three genuinely propose the content the user sees, not just cross-check a decision Groq
// already made alone.
export type TurnVote = {
  provider: CouncilProvider;
  label: string;
  ok: boolean;
  result: TriageResult | null;
  error?: string;
};

export type TurnConsensus = {
  result: TriageResult;
  winningProvider: CouncilProvider;
  agreementCount: number;
  totalVoters: number;
  votes: TurnVote[];
};

// Ascending severity — used to break ties toward the more cautious call, never the less
// urgent one, since silently rounding down urgency is the one failure mode that matters here.
const URGENCY_ORDER: Urgency[] = ["low", "medium", "high", "emergency"];

const TIMEOUT_MS = 20_000;

const turnJsonSchema = z.toJSONSchema(triageResultSchema);

// Gemini's structured-output dialect is a JSON Schema subset (no `additionalProperties`,
// `nullable: true` instead of a `["string", "null"]` type array) — hand-written rather than
// reusing `turnJsonSchema`, which targets the standard dialect Groq/OpenRouter expect.
const geminiTurnSchema = {
  type: "object",
  properties: {
    done: { type: "boolean" },
    urgency: { type: "string", enum: ["low", "medium", "high", "emergency"] },
    specialist: { type: "string", nullable: true },
    headline: { type: "string" },
    reasoning: { type: "string" },
    redFlags: { type: "array", items: { type: "string" } },
    nextAction: { type: "string" },
    disclaimer: { type: "string" },
    symptoms: { type: "array", items: { type: "string" } },
    timeline: { type: "array", items: { type: "string" } },
    medicalHistory: { type: "array", items: { type: "string" } },
    reportFindings: { type: "array", items: { type: "string" } },
  },
  required: [
    "done",
    "urgency",
    "specialist",
    "headline",
    "reasoning",
    "redFlags",
    "nextAction",
    "disclaimer",
    "symptoms",
    "timeline",
    "medicalHistory",
    "reportFindings",
  ],
};

function buildChatMessages(conversation: ChatTurn[], reminder: string | null) {
  return [
    { role: "system" as const, content: TRIAGE_SYSTEM_PROMPT },
    ...conversation.map((turn) => ({ role: turn.role, content: turn.text })),
    ...(reminder ? [{ role: "system" as const, content: reminder }] : []),
  ];
}

// Logs every provider's own full answer for this turn — not just the winner — so the dev
// console shows exactly what each of the three independently proposed before the vote picked
// one. Pretty-printed since `result` has 8 fields; a one-liner would be unreadable.
function logVote(vote: TurnVote) {
  if (vote.ok) {
    console.log(`[cura-turn][${vote.provider}] ${vote.label} responded:\n${JSON.stringify(vote.result, null, 2)}`);
  } else {
    console.log(`[cura-turn][${vote.provider}] ${vote.label} failed: ${vote.error}`);
  }
}

// Groq/OpenRouter's `strict: true` json_schema mode rejects the whole generation server-side
// (a 400, no completion at all) if the model omits even one required key — which the model
// still does occasionally despite the prompt insisting every key stay present. Groq's error
// body conveniently echoes back the model's actual (invalid) JSON as `failed_generation`, so
// rather than treating that as a total loss, fill in sensible defaults for whatever's missing
// and use it — this is the model's real answer, just short one empty field.
function extractFailedGeneration(error: unknown): string | null {
  if (typeof error !== "object" || error === null || !("error" in error)) return null;
  const body = (error as { error?: unknown }).error;
  if (typeof body !== "object" || body === null) return null;
  // Seen in the wild nested both ways depending on how the SDK unwraps the response body —
  // check both rather than betting on one exact shape.
  const direct = (body as { failed_generation?: unknown }).failed_generation;
  if (typeof direct === "string") return direct;
  const nested = (body as { error?: { failed_generation?: unknown } }).error?.failed_generation;
  return typeof nested === "string" ? nested : null;
}

function salvagePartialResult(rawJson: string): TriageResult | null {
  try {
    const partial = JSON.parse(rawJson);
    if (typeof partial !== "object" || partial === null) return null;
    const withDefaults = {
      done: false,
      urgency: "medium",
      specialist: null,
      headline: "",
      reasoning: "",
      redFlags: [],
      nextAction: "",
      disclaimer,
      symptoms: [],
      timeline: [],
      medicalHistory: [],
      reportFindings: [],
      ...partial,
    };
    const parsed = triageResultSchema.safeParse(withDefaults);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

// Shared by every strict-schema provider's catch block: recover the model's real answer from
// a schema-rejection error if possible, otherwise fall back to reporting it as a plain failure.
function voteFromSchemaError(provider: CouncilProvider, label: string, error: unknown): TurnVote {
  const failedGeneration = extractFailedGeneration(error);
  const salvaged = failedGeneration ? salvagePartialResult(failedGeneration) : null;
  if (salvaged) {
    console.log(`[cura-turn][${provider}] ${label} omitted a required field — salvaged from the rejected generation`);
    return { provider, label, ok: true, result: salvaged };
  }
  return { provider, label, ok: false, result: null, error: error instanceof Error ? error.message : "unknown error" };
}

async function getGroqTurn(conversation: ChatTurn[], reminder: string | null): Promise<TurnVote> {
  const provider: CouncilProvider = "groq";
  const label = "Groq";
  try {
    if (!process.env.GROQ_API_KEY) throw new Error("GROQ_API_KEY not configured");
    const groq = new Groq({ apiKey: process.env.GROQ_API_KEY, timeout: TIMEOUT_MS });
    const response = await groq.chat.completions.create({
      model: "openai/gpt-oss-120b",
      messages: buildChatMessages(conversation, reminder),
      response_format: {
        type: "json_schema",
        json_schema: { name: "triage_turn", schema: turnJsonSchema, strict: true },
      },
    });
    const text = response.choices[0]?.message?.content;
    if (!text) throw new Error("empty response");
    const result = triageResultSchema.parse(JSON.parse(text));
    const vote: TurnVote = { provider, label, ok: true, result };
    logVote(vote);
    return vote;
  } catch (error) {
    const vote = voteFromSchemaError(provider, label, error);
    logVote(vote);
    return vote;
  }
}

async function getOpenRouterTurn(conversation: ChatTurn[], reminder: string | null): Promise<TurnVote> {
  const provider: CouncilProvider = "openrouter";
  const label = "DeepSeek V3";
  try {
    if (!process.env.OPENROUTER_API_KEY) throw new Error("OPENROUTER_API_KEY not configured");
    const openrouter = new OpenAI({
      apiKey: process.env.OPENROUTER_API_KEY,
      baseURL: "https://openrouter.ai/api/v1",
      timeout: TIMEOUT_MS,
    });
    const response = await openrouter.chat.completions.create({
      model: "deepseek/deepseek-chat",
      messages: buildChatMessages(conversation, reminder),
      response_format: {
        type: "json_schema",
        json_schema: { name: "triage_turn", schema: turnJsonSchema, strict: true },
      },
    });
    const text = response.choices[0]?.message?.content;
    if (!text) throw new Error("empty response");
    const result = triageResultSchema.parse(JSON.parse(text));
    const vote: TurnVote = { provider, label, ok: true, result };
    logVote(vote);
    return vote;
  } catch (error) {
    const vote = voteFromSchemaError(provider, label, error);
    logVote(vote);
    return vote;
  }
}

async function getGeminiTurn(conversation: ChatTurn[], reminder: string | null): Promise<TurnVote> {
  const provider: CouncilProvider = "gemini";
  const label = "Gemini";
  try {
    if (!process.env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY not configured");
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    const contents = conversation.map((turn) => ({
      role: turn.role === "assistant" ? ("model" as const) : ("user" as const),
      parts: [{ text: turn.text }],
    }));
    const response = await ai.models.generateContent({
      // A version-less alias rather than a pinned model — see the comment in the earlier
      // council implementation this replaced: this key's account had "gemini-2.5-flash"
      // blocked with a 404 despite ListModels still listing it, so pinning a version is
      // fragile here; the alias always resolves to whatever Google currently recommends.
      model: "gemini-flash-latest",
      contents,
      config: {
        systemInstruction: reminder ? `${TRIAGE_SYSTEM_PROMPT}\n\n${reminder}` : TRIAGE_SYSTEM_PROMPT,
        responseMimeType: "application/json",
        responseSchema: geminiTurnSchema,
      },
    });
    const text = response.text;
    if (!text) throw new Error("empty response");
    const result = triageResultSchema.parse(JSON.parse(text));
    const vote: TurnVote = { provider, label, ok: true, result };
    logVote(vote);
    return vote;
  } catch (error) {
    const vote: TurnVote = { provider, label, ok: false, result: null, error: error instanceof Error ? error.message : "unknown error" };
    logVote(vote);
    return vote;
  }
}

// Majority-votes on the DECISION (keep asking vs. conclude, and if concluding, how urgent) —
// not on the wording, which rarely matches word-for-word across three independent models. The
// winning candidate's own text is then shown verbatim, so nothing here rewrites or blends the
// three replies into a synthetic fourth one.
function pickConsensus(votes: TurnVote[]): TurnConsensus {
  const successful = votes.filter((vote): vote is TurnVote & { result: TriageResult } => vote.ok && vote.result !== null);
  if (successful.length === 0) {
    throw new Error("All three models failed to respond for this turn");
  }

  // Tie-break toward NOT concluding: an unnecessary extra question is harmless, but concluding
  // a turn early on a coin-flip tie could skip a question that would have caught a red flag.
  const doneCount = successful.filter((vote) => vote.result.done).length;
  const doneMajority = doneCount > successful.length - doneCount;

  const agreeingOnDone = successful.filter((vote) => vote.result.done === doneMajority);

  let winningUrgency: Urgency | null = null;
  if (doneMajority) {
    const tally = new Map<Urgency, number>();
    for (const vote of agreeingOnDone) tally.set(vote.result.urgency, (tally.get(vote.result.urgency) ?? 0) + 1);
    let bestCount = 0;
    for (const count of tally.values()) bestCount = Math.max(bestCount, count);
    for (const urgency of URGENCY_ORDER) {
      if ((tally.get(urgency) ?? 0) === bestCount) winningUrgency = urgency;
    }
  }

  // Prefer a voter that also matches the winning urgency (when concluding); otherwise any
  // voter agreeing with the `done` majority is an equally valid source for the shown text.
  const winner = agreeingOnDone.find((vote) => !doneMajority || vote.result.urgency === winningUrgency) ?? agreeingOnDone[0];

  return {
    result: winner.result,
    winningProvider: winner.provider,
    agreementCount: agreeingOnDone.length,
    totalVoters: successful.length,
    votes,
  };
}

// Runs all three providers in parallel for this turn (never sequentially — a slow/timed-out
// provider shouldn't hold up the other two) and majority-votes on what actually gets shown.
export async function runTriageTurn(conversation: ChatTurn[], reminder: string | null): Promise<TurnConsensus> {
  const votes = await Promise.all([
    getGroqTurn(conversation, reminder),
    getGeminiTurn(conversation, reminder),
    getOpenRouterTurn(conversation, reminder),
  ]);
  return pickConsensus(votes);
}

// Flattens a turn consensus into the shape AiCouncilCard renders — only meaningful once the
// turn concluded (`done: true`); the caller decides whether to attach this to a verdict at all.
export function toCouncilResult(consensus: TurnConsensus): CouncilResult {
  return {
    majorityUrgency: consensus.result.done ? consensus.result.urgency : null,
    agreementCount: consensus.agreementCount,
    totalVoters: consensus.totalVoters,
    votes: consensus.votes.map((vote) => ({
      provider: vote.provider,
      label: vote.label,
      ok: vote.ok,
      urgency: vote.result?.urgency ?? null,
      specialist: vote.result?.specialist ?? null,
      reasoning: vote.result?.reasoning || null,
      headline: vote.result?.headline || null,
      error: vote.error,
    })),
  };
}
