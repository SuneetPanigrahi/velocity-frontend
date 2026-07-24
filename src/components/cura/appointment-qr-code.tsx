"use client"

import { useEffect, useState } from "react"
import QRCode from "qrcode"

import { Spinner } from "@/components/ui/spinner"

// Renders client-side (not a static <img src="/api/qr">) because the proof payload is
// per-appointment and the `qrcode` package's browser build only exposes a promise-based API —
// there's no synchronous way to get a data URL on first render.
function AppointmentQrCode({ value, size = 176 }: { value: string; size?: number }) {
  const [dataUrl, setDataUrl] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    // No synchronous reset to null here — `value` is effectively stable per mount in this
    // app's usage (a proof URL, computed once), so keeping the previous image up while a new
    // one loads (rather than flashing back to the spinner) is both simpler and better UX.
    // "L" (not the default "M") — less redundancy, but fewer/larger modules for the same
    // payload, which matters more for camera scanning at these small on-screen sizes.
    QRCode.toDataURL(value, { width: size, margin: 2, errorCorrectionLevel: "L" })
      .then((url) => {
        if (!cancelled) setDataUrl(url)
      })
      .catch(() => {
        if (!cancelled) setDataUrl(null)
      })
    return () => {
      cancelled = true
    }
  }, [value, size])

  if (!dataUrl) {
    return (
      <div
        className="flex items-center justify-center rounded-lg border border-dashed border-border bg-muted/30"
        style={{ width: size, height: size }}
      >
        <Spinner className="size-4 text-muted-foreground" />
      </div>
    )
  }

  // eslint-disable-next-line @next/next/no-img-element -- data: URL, next/image can't optimize it
  return <img src={dataUrl} alt="Scan to verify this appointment" width={size} height={size} className="rounded-lg border border-border bg-white p-1.5" />
}

export { AppointmentQrCode }
