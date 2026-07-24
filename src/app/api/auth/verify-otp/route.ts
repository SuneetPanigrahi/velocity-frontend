import { NextResponse } from "next/server"

import { verifyOtpRequestSchema } from "@/lib/auth"

const REQUEST_TIMEOUT_MS = 10_000

// Named verify-otp (not login) on our side for clarity, even though it proxies the backend's
// own POST /api/v1/auth/login — that route is really "verify {mobile, otp} and return the
// matched user," not a separate step from send-otp.
export async function POST(request: Request) {
  const body = verifyOtpRequestSchema.safeParse(await request.json())
  if (!body.success) {
    console.error("[auth/verify-otp] invalid request body", body.error.flatten())
    return NextResponse.json({ success: false, message: "Invalid request body." }, { status: 400 })
  }

  const backendBaseUrl = process.env.BACKEND_BASE_URL
  if (!backendBaseUrl) {
    console.error("[auth/verify-otp] missing BACKEND_BASE_URL")
    return NextResponse.json({ success: false, message: "Sign in isn't available right now." }, { status: 503 })
  }

  try {
    const response = await fetch(`${backendBaseUrl}/api/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body.data),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    const data = await response.json()
    return NextResponse.json(data, { status: response.status })
  } catch (error) {
    console.error("[auth/verify-otp] backend request failed", error)
    return NextResponse.json({ success: false, message: "Could not reach the sign-in service." }, { status: 502 })
  }
}
