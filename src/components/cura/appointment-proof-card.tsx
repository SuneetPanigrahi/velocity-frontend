"use client"

import { ExternalLinkIcon, QrCodeIcon } from "lucide-react"

import { AppointmentQrCode } from "@/components/cura/appointment-qr-code"
import { buildAppointmentProof, buildAppointmentProofUrl } from "@/lib/appointment-proof"
import type { BookingSummary } from "@/lib/appointment-call"

// The QR has to encode a URL this app's own /appointment/verify page can decode with no
// backend lookup (see appointment-proof.ts) — that needs window.location.origin, read directly
// rather than via an effect+state because both call sites (CallBookingDialog, opened only from
// a click; UpcomingAppointmentCard, gated behind a non-empty client-only localStorage read)
// never render this component during the server pass, so there's no hydration mismatch risk.
// Nothing renders for a booking that isn't a confirmed success with an appointment ID
// (buildAppointmentProof returns null otherwise).
function AppointmentProofCard({
  patientName,
  specialist,
  summary,
  confirmedAt,
}: {
  patientName: string
  specialist: string
  summary: BookingSummary
  confirmedAt: string
}) {
  const proof = buildAppointmentProof(patientName, specialist, summary, confirmedAt)
  if (!proof || typeof window === "undefined") return null

  const origin = window.location.origin

  const proofUrl = buildAppointmentProofUrl(origin, proof)

  return (
    <div className="flex items-center gap-3 rounded-lg border border-border bg-card p-3">
      <AppointmentQrCode value={proofUrl} size={88} />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-xs font-semibold">
          <QrCodeIcon className="size-3.5 text-primary" />
          Proof of appointment
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Scan with a phone camera, or show this at the front desk — it opens a page confirming
          appointment ID <span className="font-mono font-medium text-foreground">{proof.appointmentId}</span>.
        </p>
        <a
          href={proofUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          Open proof page
          <ExternalLinkIcon className="size-3" />
        </a>
      </div>
    </div>
  )
}

export { AppointmentProofCard }
