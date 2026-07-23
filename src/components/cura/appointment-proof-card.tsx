"use client"

import { useState } from "react"
import { DownloadIcon, ExternalLinkIcon, MapPinIcon, QrCodeIcon } from "lucide-react"

import { AppointmentQrCode } from "@/components/cura/appointment-qr-code"
import { Button } from "@/components/ui/button"
import { buildAppointmentProof, buildAppointmentProofUrl } from "@/lib/appointment-proof"
import { downloadAppointmentProofImage } from "@/lib/appointment-proof-image"
import type { BookingSummary } from "@/lib/appointment-call"

// The QR has to encode a URL a phone camera (a different device, possibly off this network)
// can actually reach and this app's own /appointment/verify page can decode with no backend
// lookup (see appointment-proof.ts) — NEXT_PUBLIC_BASE_URL (the ngrok tunnel this app is
// already exposed through for Twilio) is preferred over window.location.origin, which is
// "localhost" during local dev and unreachable from any other device. Read directly rather
// than via an effect+state because both call sites (CallBookingDialog, opened only from a
// click; UpcomingAppointmentCard, gated behind a non-empty client-only localStorage read)
// never render this component during the server pass, so there's no hydration mismatch risk.
// Nothing renders for a booking that isn't a confirmed success with an appointment ID
// (buildAppointmentProof returns null otherwise).
function AppointmentProofCard({
  patientName,
  specialist,
  summary,
  confirmedAt,
  hospitalMapsUrl,
}: {
  patientName: string
  specialist: string
  summary: BookingSummary
  confirmedAt: string
  hospitalMapsUrl: string | null
}) {
  const [downloading, setDownloading] = useState(false)
  const proof = buildAppointmentProof(patientName, specialist, summary, confirmedAt, hospitalMapsUrl)
  if (!proof || typeof window === "undefined") return null

  const origin = process.env.NEXT_PUBLIC_BASE_URL || window.location.origin

  const proofUrl = buildAppointmentProofUrl(origin, proof)

  async function handleDownload() {
    setDownloading(true)
    try {
      await downloadAppointmentProofImage(proof!, proofUrl)
    } finally {
      setDownloading(false)
    }
  }

  return (
    <div className="flex flex-col gap-2.5 rounded-lg border border-border bg-card p-3">
      <div className="flex items-center gap-3">
        <AppointmentQrCode value={proofUrl} size={112} />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-xs font-semibold">
            <QrCodeIcon className="size-3.5 text-primary" />
            Proof of appointment
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Scan with a phone camera, or show this at the front desk — it opens a page confirming
            appointment ID <span className="font-mono font-medium text-foreground">{proof.appointmentId}</span>.
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            <a
              href={proofUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              Open proof page
              <ExternalLinkIcon className="size-3" />
            </a>
            {hospitalMapsUrl && (
              <a
                href={hospitalMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
              >
                Hospital on Maps
                <MapPinIcon className="size-3" />
              </a>
            )}
          </div>
        </div>
      </div>
      <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={handleDownload} disabled={downloading}>
        <DownloadIcon className="size-3.5" />
        {downloading ? "Preparing…" : "Download proof"}
      </Button>
    </div>
  )
}

export { AppointmentProofCard }
