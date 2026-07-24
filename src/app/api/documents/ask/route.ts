import { NextResponse } from "next/server"

import { askRequestSchema } from "@/lib/documents"

const REQUEST_TIMEOUT_MS = 20_000

// Named "ask" on our side, matching the verify-otp/login precedent — the backend's own route
// is just "/api/v1/chat", but "ask" is clearer about what this actually does (a single grounded
// question against one document, not a general chat endpoint).
export async function POST(request: Request) {
  const body = askRequestSchema.safeParse(await request.json())
  if (!body.success) {
    console.error("[documents/ask] invalid request body", body.error.flatten())
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 })
  }

  const backendBaseUrl = process.env.BACKEND_BASE_URL
  if (!backendBaseUrl) {
    console.error("[documents/ask] missing BACKEND_BASE_URL")
    return NextResponse.json({ error: "Document Q&A isn't available right now." }, { status: 503 })
  }

  try {
    const response = await fetch(`${backendBaseUrl}/api/v1/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body.data),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    const data = await response.json()
    return NextResponse.json(data, { status: response.status })
  } catch (error) {
    console.error("[documents/ask] backend request failed", error)
    return NextResponse.json({ error: "Could not reach the document service." }, { status: 502 })
  }
}
