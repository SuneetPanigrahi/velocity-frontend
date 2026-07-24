import { z } from "zod"

// What Gemini Vision extracts from a photographed/scanned insurance card — every field is
// nullable because the model is instructed to only report what's actually legible, never guess.
export const insuranceCardSchema = z.object({
  insurerName: z.string().nullable(),
  policyNumber: z.string().nullable(),
  memberName: z.string().nullable(),
  planType: z.string().nullable(),
  cardType: z.string().nullable(),
  confidence: z.enum(["high", "medium", "low"]),
  notes: z.string(),
})
export type InsuranceCard = z.infer<typeof insuranceCardSchema>

export const networkMatchRequestSchema = z.object({
  insurerName: z.string().min(1),
  hospitals: z
    .array(
      z.object({
        placeId: z.string(),
        name: z.string(),
        address: z.string(),
      })
    )
    .min(1),
})

// One entry per hospital the model judged likely/possible — never invented, only ever a
// placeId that was actually in the request (the route re-validates this server-side too).
export const networkMatchSchema = z.object({
  matches: z.array(
    z.object({
      placeId: z.string(),
      likelihood: z.enum(["likely", "possible"]),
      reason: z.string(),
    })
  ),
})
export type NetworkMatch = z.infer<typeof networkMatchSchema>["matches"][number]
