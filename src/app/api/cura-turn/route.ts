import { NextResponse } from "next/server";
import { z } from "zod";

import { chatTurnSchema, MAX_FOLLOWUP_QUESTIONS, MIN_FOLLOWUP_QUESTIONS, VERDICT_MARKER } from "@/lib/cura";
import { runTriageTurn, toCouncilResult } from "@/lib/multi-llm-turn";

const requestSchema = z.object({ conversation: z.array(chatTurnSchema).min(1) });

// Replaces the old two-call design (stream a Groq-only reply, then classify it) with a single
// round where Groq, Gemini, and DeepSeek V3 (via OpenRouter) each independently generate the
// ENTIRE next turn — question or verdict — and a majority vote picks which one's wording
// actually gets shown. This means every follow-up question is cross-checked, not just the
// final verdict, at the cost of the live token-by-token streaming effect: the client now waits
// for all three to finish before anything appears, rather than watching Groq type live.
export async function POST(request: Request) {
  const body = requestSchema.safeParse(await request.json());
  if (!body.success) {
    console.error("[cura-turn] invalid request body", body.error.flatten());
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const { conversation } = body.data;
  console.log(`[cura-turn] request received, ${conversation.length} turn(s)`);

  const lastVerdictIndex = conversation.findLastIndex((turn) => turn.role === "assistant" && turn.text.startsWith(VERDICT_MARKER));
  const currentRound = conversation.slice(lastVerdictIndex + 1);
  const questionsAsked = currentRound.filter((turn) => turn.role === "assistant").length;
  const mustKeepAsking = questionsAsked < MIN_FOLLOWUP_QUESTIONS;
  const mustFinish = questionsAsked >= MAX_FOLLOWUP_QUESTIONS;

  const reminder = mustFinish
    ? `You have reached the maximum of ${MAX_FOLLOWUP_QUESTIONS} questions. Give your final verdict now — do not ask another question.`
    : mustKeepAsking
      ? `You have only asked ${questionsAsked} question(s) in this round, and the minimum is ${MIN_FOLLOWUP_QUESTIONS}. This is a hard requirement with no exceptions, even if the situation seems urgent. You MUST ask another genuine clarifying question now — do not conclude.`
      : null;

  try {
    const startedAt = Date.now();
    const consensus = await runTriageTurn(conversation, reminder);
    console.log(
      `[cura-turn] resolved in ${Date.now() - startedAt}ms — winner ${consensus.winningProvider}, done=${consensus.result.done}, ${consensus.agreementCount}/${consensus.totalVoters} agreed`
    );
    // `votes` is the full per-provider payload — every field each model returned, not just the
    // urgency/specialist subset `council` carries — so the client can log each one's complete
    // answer to the browser console for every turn, question or verdict alike.
    return NextResponse.json({
      result: consensus.result,
      council: consensus.result.done ? toCouncilResult(consensus) : null,
      votes: consensus.votes,
    });
  } catch (error) {
    console.error("[cura-turn] failed", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: `Triage turn failed: ${message}` }, { status: 502 });
  }
}
