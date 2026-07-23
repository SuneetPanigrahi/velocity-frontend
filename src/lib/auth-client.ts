import { authUserSchema, type AuthUser, type RegisterRequest } from "@/lib/auth"

// Thrown with the backend's own {message} — e.g. "Mobile number is already registered.",
// "Invalid OTP.", "User not found." — so callers can show it to the user as-is.
export class AuthApiError extends Error {}

async function post(path: string, body: unknown): Promise<unknown> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok || (data && typeof data === "object" && "success" in data && data.success === false)) {
    const message = data && typeof data === "object" && "message" in data && typeof data.message === "string" ? data.message : "Something went wrong. Please try again."
    throw new AuthApiError(message)
  }
  return data
}

export async function registerUser(payload: RegisterRequest): Promise<void> {
  await post("/api/auth/register", payload)
}

export async function sendOtp(mobile: string): Promise<void> {
  await post("/api/auth/send-otp", { mobile })
}

export async function verifyOtp(mobile: string, otp: string): Promise<AuthUser> {
  const data = await post("/api/auth/verify-otp", { mobile, otp })
  return authUserSchema.parse(data)
}
