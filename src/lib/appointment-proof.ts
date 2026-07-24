import { z } from "zod"

import type { BookingSummary } from "@/lib/appointment-call"

// A confirmed appointment's "proof" has to be verifiable from the QR code alone — there's no
// backend database a scanning device (someone else's phone) could look the booking up in, only
// this browser's localStorage (see appointment-storage.ts). So the QR encodes the appointment
// details themselves, base64url'd into a URL this app can decode and render back out. atob/btoa
// are used (not Buffer) because this runs in both the browser and the server verify page.
export const appointmentProofSchema = z.object({
  appointmentId: z.string().min(1),
  patientName: z.string(),
  specialist: z.string(),
  hospital: z.string().nullable(),
  doctor: z.string().nullable(),
  date: z.string().nullable(),
  time: z.string().nullable(),
  consultationType: z.string().nullable(),
  confirmedAt: z.string(),
  // The hospital's Google Places listing (doctor.mapsUrl from the search that led to this
  // booking) — not part of BookingSummary since that's the AI call's own account of what the
  // clinic said, and the clinic never speaks a Maps URL out loud.
  hospitalMapsUrl: z.string().nullable(),
})
export type AppointmentProof = z.infer<typeof appointmentProofSchema>

function toBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input)
  let binary = ""
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte)
  })
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

function fromBase64Url(input: string): string {
  const base64 = input.replace(/-/g, "+").replace(/_/g, "/")
  const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=")
  const binary = atob(padded)
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

export function encodeAppointmentProof(proof: AppointmentProof): string {
  return toBase64Url(JSON.stringify(proof))
}

// Never throws — a malformed or tampered `d` param should render an error state, not crash
// the page.
export function decodeAppointmentProof(encoded: string): AppointmentProof | null {
  try {
    return appointmentProofSchema.parse(JSON.parse(fromBase64Url(encoded)))
  } catch {
    return null
  }
}

export function buildAppointmentProofUrl(origin: string, proof: AppointmentProof): string {
  return `${origin}/appointment/verify?d=${encodeAppointmentProof(proof)}`
}

// Only ever called for a successful, appointmentId-confirmed booking (see the enforcement in
// appointment-call.ts) — patientName/specialist come from the booking form, not the model, so
// they're always present even though the rest of the summary is model-produced and nullable.
export function buildAppointmentProof(
  patientName: string,
  specialist: string,
  summary: BookingSummary,
  confirmedAt: string,
  hospitalMapsUrl: string | null
): AppointmentProof | null {
  if (!summary.appointmentId?.trim()) return null
  return {
    appointmentId: summary.appointmentId,
    patientName,
    specialist,
    hospital: summary.hospital,
    doctor: summary.doctor,
    date: summary.date,
    time: summary.time,
    consultationType: summary.consultationType,
    confirmedAt,
    hospitalMapsUrl,
  }
}
