import { NextResponse } from "next/server"
import Groq from "groq-sdk"
import { z } from "zod"

import { networkMatchRequestSchema, networkMatchSchema } from "@/lib/insurance"

const REQUEST_TIMEOUT_MS = 20_000
const responseJsonSchema = z.toJSONSchema(networkMatchSchema)

// Deliberately narrow: only ever asked to pick FROM the real, already-fetched Places results
// for this search (never asked to name hospitals itself), and told to lean toward excluding
// anything it isn't reasonably confident about. This is a best-effort estimate, not a verified
// insurer feed — the UI is required to label it that way (see InsuranceNetworkFinder).
function buildPrompt(insurerName: string, hospitals: { placeId: string; name: string; address: string }[]) {
  const list = hospitals.map((h) => `- ${h.placeId} :: ${h.name} — ${h.address}`).join("\n")
  return `Patient's insurer: "${insurerName}"

Here are real, nearby hospitals (from Google Places, not invented by you):
${list}

Based on well-established, widely-known cashless/network hospital affiliations in India (e.g. major
chains like Apollo, Fortis, Manipal, Max, Narayana, Columbia Asia are broadly empanelled with most
large insurers), identify which of the hospitals ABOVE are likely or possibly in this insurer's
cashless network. Only ever return a "placeId" that appears in the list above verbatim — never invent
one. If you aren't reasonably confident about a hospital, leave it out entirely rather than guessing.
It's fine to return an empty list if you have no real basis for any of them.`
}

export async function POST(request: Request) {
  const body = networkMatchRequestSchema.safeParse(await request.json())
  if (!body.success) {
    console.error("[insurance/network-match] invalid request body", body.error.flatten())
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 })
  }

  if (!process.env.GROQ_API_KEY) {
    console.error("[insurance/network-match] missing GROQ_API_KEY")
    return NextResponse.json({ error: "Network matching isn't available right now." }, { status: 503 })
  }

  const { insurerName, hospitals } = body.data

  try {
    const groq = new Groq({ apiKey: process.env.GROQ_API_KEY, timeout: REQUEST_TIMEOUT_MS })
    const response = await groq.chat.completions.create({
      model: "openai/gpt-oss-120b",
      messages: [{ role: "user", content: buildPrompt(insurerName, hospitals) }],
      response_format: { type: "json_schema", json_schema: { name: "network_match", schema: responseJsonSchema, strict: true } },
    })

    const text = response.choices[0]?.message?.content
    if (!text) throw new Error("Empty response from model")

    const parsed = networkMatchSchema.parse(JSON.parse(text))
    // Defensive re-validation: drop anything that isn't actually one of the real placeIds we
    // sent, in case the model still invents one despite the prompt.
    const realPlaceIds = new Set(hospitals.map((h) => h.placeId))
    const matches = parsed.matches.filter((m) => realPlaceIds.has(m.placeId))

    return NextResponse.json({ matches })
  } catch (error) {
    console.error("[insurance/network-match] failed", error)
    const message = error instanceof Error ? error.message : "Unknown error"
    return NextResponse.json({ error: `Could not check network hospitals: ${message}` }, { status: 502 })
  }
}
