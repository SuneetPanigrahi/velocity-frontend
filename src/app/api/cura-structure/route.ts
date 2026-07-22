import Groq from "groq-sdk";
import { NextResponse } from "next/server";
import { z } from "zod";
import { chatTurnSchema, triageResultSchema, TRIAGE_STRUCTURE_SYSTEM_PROMPT } from "@/lib/cura";

// The reply is the exact text the user already saw stream in from /api/cura-stream —
// this call classifies it, it does not re-decide what to say.
const requestSchema = z.object({
  conversation: z.array(chatTurnSchema).min(1),
  reply: z.string().min(1),
});

const responseJsonSchema = z.toJSONSchema(triageResultSchema.omit({ reasoning: true }));

const REQUEST_TIMEOUT_MS = 15_000;

export async function POST(request: Request) {
  const body = requestSchema.safeParse(await request.json());
  if (!body.success) {
    console.error("[cura-structure] invalid request body", body.error.flatten());
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const { conversation, reply } = body.data;
  console.log(`[cura-structure] request received, reply length ${reply.length}`);

  const groq = new Groq({ apiKey: process.env.GROQ_API_KEY, timeout: REQUEST_TIMEOUT_MS });
  const startedAt = Date.now();

  try {
    const response = await groq.chat.completions.create({
      model: "openai/gpt-oss-120b",
      messages: [
        { role: "system", content: TRIAGE_STRUCTURE_SYSTEM_PROMPT },
        ...conversation.map((turn) => ({ role: turn.role, content: turn.text })),
        { role: "assistant", content: reply },
        { role: "user", content: "Extract the structured data for the assistant's reply above." },
      ],
      response_format: {
        type: "json_schema",
        json_schema: { name: "triage_structure", schema: responseJsonSchema, strict: true },
      },
    });
    console.log(`[cura-structure] Groq responded in ${Date.now() - startedAt}ms`);

    const text = response.choices[0]?.message?.content;
    if (!text) {
      console.error("[cura-structure] Groq returned no text");
      return NextResponse.json({ error: "Empty response from model" }, { status: 502 });
    }

    // "reasoning" is the full streamed reply itself (already shown to the user verbatim) —
    // only "headline" (a short summary/question extracted from it) comes from this call.
    const structured = JSON.parse(text);
    const result = triageResultSchema.parse({ ...structured, reasoning: reply });

    console.log("[cura-structure] success, done =", result.done);
    return NextResponse.json(result);
  } catch (error) {
    console.error(`[cura-structure] call failed after ${Date.now() - startedAt}ms:`, error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: `Structure extraction failed: ${message}` }, { status: 502 });
  }
}
