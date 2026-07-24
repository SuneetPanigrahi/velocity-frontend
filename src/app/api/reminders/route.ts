import { NextResponse } from "next/server"

import { saveRemindersRequestSchema } from "@/lib/reminders"

const REQUEST_TIMEOUT_MS = 10_000

export async function POST(request: Request) {
  const body = saveRemindersRequestSchema.safeParse(await request.json())
  if (!body.success) {
    console.error("[reminders] invalid request body", body.error.flatten())
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 })
  }

  const backendBaseUrl = process.env.BACKEND_BASE_URL
  if (!backendBaseUrl) {
    console.error("[reminders] missing BACKEND_BASE_URL")
    return NextResponse.json({ error: "Reminders aren't available right now." }, { status: 503 })
  }

  try {
    const response = await fetch(`${backendBaseUrl}/api/v1/reminders`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body.data),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    const data = await response.json().catch(() => ({}))
    return NextResponse.json(data, { status: response.status })
  } catch (error) {
    console.error("[reminders] backend request failed", error)
    return NextResponse.json({ error: "Could not reach the reminders service." }, { status: 502 })
  }
}
