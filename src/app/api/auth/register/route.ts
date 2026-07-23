import { NextResponse } from "next/server"

import { registerRequestSchema } from "@/lib/auth"

const REQUEST_TIMEOUT_MS = 10_000

export async function POST(request: Request) {
  const body = registerRequestSchema.safeParse(await request.json())
  if (!body.success) {
    console.error("[auth/register] invalid request body", body.error.flatten())
    return NextResponse.json({ success: false, message: "Invalid request body." }, { status: 400 })
  }

  const backendBaseUrl = process.env.BACKEND_BASE_URL
  if (!backendBaseUrl) {
    console.error("[auth/register] missing BACKEND_BASE_URL")
    return NextResponse.json({ success: false, message: "Signup isn't available right now." }, { status: 503 })
  }

  try {
    const response = await fetch(`${backendBaseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body.data),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    const data = await response.json()
    return NextResponse.json(data, { status: response.status })
  } catch (error) {
    console.error("[auth/register] backend request failed", error)
    return NextResponse.json({ success: false, message: "Could not reach the signup service." }, { status: 502 })
  }
}
