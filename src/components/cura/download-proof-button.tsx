"use client"

import { useState } from "react"
import { DownloadIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { downloadAppointmentProofImage } from "@/lib/appointment-proof-image"
import type { AppointmentProof } from "@/lib/appointment-proof"

// Lives on the (server-rendered) /appointment/verify page — the page IS the proof URL, so
// window.location.href here is already the exact link the QR encodes, with no need to
// reconstruct an origin server-side.
function DownloadProofButton({ proof }: { proof: AppointmentProof }) {
  const [downloading, setDownloading] = useState(false)

  async function handleDownload() {
    setDownloading(true)
    try {
      await downloadAppointmentProofImage(proof, window.location.href)
    } finally {
      setDownloading(false)
    }
  }

  return (
    <Button type="button" variant="outline" size="sm" className="mt-4 w-full gap-1.5" onClick={handleDownload} disabled={downloading}>
      <DownloadIcon className="size-3.5" />
      {downloading ? "Preparing…" : "Download proof"}
    </Button>
  )
}

export { DownloadProofButton }
