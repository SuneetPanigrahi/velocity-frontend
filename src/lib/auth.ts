import { z } from "zod"

// Mirrors the Java backend's three auth endpoints exactly (see src/app/api/auth/*/route.ts,
// which proxy to it) — POST /api/v1/auth/register, /send-otp, /login (the last is actually
// "verify OTP": {mobile, otp} in, the created/matched user record out, no token).
export const genderSchema = z.enum(["MALE", "FEMALE", "OTHER"])
export type Gender = z.infer<typeof genderSchema>

const mobileSchema = z.string().regex(/^\d{10}$/, "Enter a 10-digit mobile number.")

export const registerRequestSchema = z.object({
  name: z.string().min(1, "Name is required."),
  dateOfBirth: z.string().min(1, "Date of birth is required."),
  gender: genderSchema,
  mobile: mobileSchema,
  email: z.email("Enter a valid email address."),
})
export type RegisterRequest = z.infer<typeof registerRequestSchema>

export const sendOtpRequestSchema = z.object({ mobile: mobileSchema })

export const verifyOtpRequestSchema = z.object({
  mobile: mobileSchema,
  otp: z.string().min(4, "Enter the OTP."),
})

// What the backend actually returns from a successful /login (verify) call — the matched
// user row, not a token. dateOfBirth/gender/email are nullable defensively (older/incomplete
// rows), even though registration always sends them.
export const authUserSchema = z.object({
  id: z.number(),
  name: z.string(),
  dateOfBirth: z.string().nullable(),
  gender: z.string().nullable(),
  mobile: z.string(),
  email: z.string().nullable(),
})
export type AuthUser = z.infer<typeof authUserSchema>

// The {success, message} shape /register and /send-otp both respond with (success or error).
export const backendAckSchema = z.object({
  success: z.boolean(),
  message: z.string(),
})
export type BackendAck = z.infer<typeof backendAckSchema>
