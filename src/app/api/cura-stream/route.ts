import Groq from "groq-sdk";
import { z } from "zod";
import { chatTurnSchema, MIN_FOLLOWUP_QUESTIONS, MAX_FOLLOWUP_QUESTIONS, TRIAGE_STREAMING_SYSTEM_PROMPT, VERDICT_MARKER } from "@/lib/cura";

const requestSchema = z.object({ conversation: z.array(chatTurnSchema).min(1) });

const REQUEST_TIMEOUT_MS = 20_000;

// Streams the model's plain-text reply (question or verdict prose) token-by-token as
// Server-Sent Events, so the UI can render it live instead of waiting for the full response.
// The structured fields (urgency, redFlags, etc.) are extracted afterwards by a second,
// non-streamed call — see /api/cura-structure.
export async function POST(request: Request) {
  const body = requestSchema.safeParse(await request.json());
  if (!body.success) {
    console.error("[cura-stream] invalid request body", body.error.flatten());
    return new Response(JSON.stringify({ error: "Invalid request body" }), { status: 400 });
  }

  const { conversation } = body.data;
  console.log(`[cura-stream] request received, ${conversation.length} turn(s)`);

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

  const groq = new Groq({ apiKey: process.env.GROQ_API_KEY, timeout: REQUEST_TIMEOUT_MS });
  const startedAt = Date.now();

  console.log("[cura-stream] calling Groq (streaming)...", mustFinish ? "(forcing verdict)" : mustKeepAsking ? "(below minimum)" : "");
  const groqStream = await groq.chat.completions.create({
    model: "openai/gpt-oss-120b",
    stream: true,
    messages: [
      { role: "system", content: TRIAGE_STREAMING_SYSTEM_PROMPT },
      ...conversation.map((turn) => ({ role: turn.role, content: turn.text })),
      ...(reminder ? [{ role: "system" as const, content: reminder }] : []),
    ],
  });

  const encoder = new TextEncoder();
  let fullText = "";

  const stream = new ReadableStream({
    async pull(controller) {
      try {
        for await (const chunk of groqStream) {
          const delta = chunk.choices[0]?.delta?.content ?? "";
          if (delta) {
            fullText += delta;
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ delta })}\n\n`));
          }
        }
        console.log(`[cura-stream] stream finished in ${Date.now() - startedAt}ms, ${fullText.length} chars`);
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ done: true })}\n\n`));
        controller.close();
      } catch (error) {
        console.error(`[cura-stream] stream failed after ${Date.now() - startedAt}ms:`, error);
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ error: "Stream failed" })}\n\n`));
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
