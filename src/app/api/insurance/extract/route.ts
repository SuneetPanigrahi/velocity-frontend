import { NextResponse } from "next/server"
import { GoogleGenAI } from "@google/genai"
import OpenAI from "openai"

import { insuranceCardSchema, type InsuranceCard } from "@/lib/insurance"

const REQUEST_TIMEOUT_MS = 30_000
const MAX_FILE_SIZE = 10 * 1024 * 1024

// Gemini's structured-output dialect (no additionalProperties, nullable: true instead of a
// type array) — same hand-written-schema convention as multi-llm-turn.ts's geminiTurnSchema,
// since z.toJSONSchema() output isn't in the dialect Gemini expects.
const insuranceCardGeminiSchema = {
  type: "object",
  properties: {
    insurerName: { type: "string", nullable: true },
    policyNumber: { type: "string", nullable: true },
    memberName: { type: "string", nullable: true },
    planType: { type: "string", nullable: true },
    cardType: { type: "string", nullable: true },
    confidence: { type: "string", enum: ["high", "medium", "low"] },
    notes: { type: "string" },
  },
  required: ["insurerName", "policyNumber", "memberName", "planType", "cardType", "confidence", "notes"],
}

const EXTRACT_PROMPT = `You are reading a photo or scan of a health/medical insurance card or ID. Extract only what is
actually visible and legible in the image — never guess or infer a value you can't clearly read.

- "insurerName": the insurance company's name as printed (e.g. "Star Health", "HDFC ERGO"). null if not legible.
- "policyNumber": the policy/member ID number as printed. null if not legible.
- "memberName": the cardholder's name as printed. null if not legible.
- "planType": the plan/product name if printed (e.g. "Family Health Optima"). null if not present.
- "cardType": what kind of card this is (e.g. "Health insurance card", "TPA card", "Employer group health card"). null if unclear.
- "confidence": your honest confidence that this is genuinely a health/medical insurance card at all, and that the fields above were read correctly — "high", "medium", or "low".
- "notes": one short sentence on anything that affected legibility (blur, glare, cropped edge) — "" if the image was clear.

If the image doesn't appear to be an insurance card at all, set every field to null, "confidence" to "low", and explain briefly in "notes".`

// Fills in defaults for anything a model omits (some free vision models don't hold to a
// strict schema as reliably as Gemini does) and coerces a stray `null` for "notes" back to ""
// so it satisfies the (non-nullable) zod schema — same salvage spirit as
// multi-llm-turn.ts's salvagePartialResult.
function parseCardJson(raw: unknown): InsuranceCard {
  const partial = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>
  return insuranceCardSchema.parse({
    insurerName: null,
    policyNumber: null,
    memberName: null,
    planType: null,
    cardType: null,
    confidence: "medium",
    ...partial,
    notes: partial.notes ?? "",
  })
}

async function extractWithGemini(base64: string, mimeType: string): Promise<InsuranceCard> {
  const geminiApiKey = process.env.GEMINI_API_KEY
  if (!geminiApiKey) throw new Error("GEMINI_API_KEY not configured")

  const ai = new GoogleGenAI({ apiKey: geminiApiKey })
  const response = await Promise.race([
    ai.models.generateContent({
      model: "gemini-flash-latest",
      contents: [{ role: "user", parts: [{ text: EXTRACT_PROMPT }, { inlineData: { mimeType, data: base64 } }] }],
      config: { responseMimeType: "application/json", responseSchema: insuranceCardGeminiSchema },
    }),
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Gemini request timed out")), REQUEST_TIMEOUT_MS)),
  ])

  const text = response.text
  if (!text) throw new Error("Empty response from Gemini")
  return parseCardJson(JSON.parse(text))
}

// Gemini's free tier shares one small daily quota (20 requests/day, per this project) across
// every Gemini call in the whole app — including every triage council turn — so it runs dry
// fast under any real use. This is a second, independent vision-capable provider (OpenRouter's
// free Gemma vision model) with its own separate quota, tried only if Gemini fails, so a
// busy/exhausted Gemini quota doesn't block card reading entirely. Not asked for OpenAI-style
// strict json_schema mode — free models don't reliably honor it — so the prompt asks for raw
// JSON directly and the response is parsed defensively (markdown-fenced or not).
async function extractWithOpenRouterVision(base64: string, mimeType: string): Promise<InsuranceCard> {
  const openrouterApiKey = process.env.OPENROUTER_API_KEY
  if (!openrouterApiKey) throw new Error("OPENROUTER_API_KEY not configured")

  const openrouter = new OpenAI({ apiKey: openrouterApiKey, baseURL: "https://openrouter.ai/api/v1", timeout: REQUEST_TIMEOUT_MS })
  const response = await openrouter.chat.completions.create({
    model: "google/gemma-4-26b-a4b-it:free",
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: `${EXTRACT_PROMPT}\n\nRespond with ONLY the raw JSON object — no markdown code fences, no extra text.` },
          { type: "image_url", image_url: { url: `data:${mimeType};base64,${base64}` } },
        ],
      },
    ],
  })

  const text = response.choices[0]?.message?.content
  if (!text) throw new Error("Empty response from OpenRouter")
  const cleaned = text.replace(/```json/gi, "").replace(/```/g, "").trim()
  return parseCardJson(JSON.parse(cleaned))
}

export async function POST(request: Request) {
  const formData = await request.formData()
  const file = formData.get("file")
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: "Choose an image of your insurance card." }, { status: 400 })
  }
  if (!file.type.startsWith("image/")) {
    return NextResponse.json({ error: "Upload a photo or screenshot of your card (JPG, PNG, etc.), not a document file." }, { status: 400 })
  }
  if (file.size > MAX_FILE_SIZE) {
    return NextResponse.json({ error: "That image is larger than 10MB — try a smaller one." }, { status: 400 })
  }

  const base64 = Buffer.from(await file.arrayBuffer()).toString("base64")

  try {
    const card = await extractWithGemini(base64, file.type)
    return NextResponse.json(card)
  } catch (geminiError) {
    console.error("[insurance/extract] Gemini failed, falling back to OpenRouter vision", geminiError)
    try {
      const card = await extractWithOpenRouterVision(base64, file.type)
      return NextResponse.json(card)
    } catch (openrouterError) {
      console.error("[insurance/extract] OpenRouter fallback also failed", openrouterError)
      const message = openrouterError instanceof Error ? openrouterError.message : "Unknown error"
      const friendly = /RESOURCE_EXHAUSTED|429|quota|rate.?limit/i.test(message)
        ? "Our AI card reader is temporarily busy. Please try again in a minute."
        : `Could not read that card: ${message}`
      return NextResponse.json({ error: friendly }, { status: 502 })
    }
  }
}
