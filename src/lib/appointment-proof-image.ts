import QRCode from "qrcode"

import type { AppointmentProof } from "@/lib/appointment-proof"

// Composited entirely on a <canvas> rather than pulling in html-to-image/html2canvas — the
// layout is simple enough (a handful of text rows plus the QR) that hand-drawing it is less
// code and no new dependency, and it never has to worry about CSS/font rendering fidelity
// since we control every draw call.
function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error("Failed to load QR image"))
    img.src = src
  })
}

// Triggers a browser file download of a PNG "ticket" — appointment ID, patient/specialist/
// hospital/doctor/date details, and a large, easily-scannable QR encoding `proofUrl`. Safe to
// call with a `proofUrl` that differs from the one already on-screen (e.g. the verify page
// passes its own `window.location.href`, which IS the proof URL, without needing to know the
// public origin ahead of time).
export async function downloadAppointmentProofImage(proof: AppointmentProof, proofUrl: string): Promise<void> {
  const qrSize = 240
  const qrDataUrl = await QRCode.toDataURL(proofUrl, { width: qrSize, margin: 2, errorCorrectionLevel: "L" })
  const qrImage = await loadImage(qrDataUrl)

  const rows: Array<[string, string]> = [
    ["Patient", proof.patientName],
    ["Specialist", proof.specialist],
    ...(proof.hospital ? ([["Hospital", proof.hospital]] as Array<[string, string]>) : []),
    ...(proof.doctor ? ([["Doctor", proof.doctor]] as Array<[string, string]>) : []),
    ...(proof.date || proof.time ? ([["When", [proof.date, proof.time].filter(Boolean).join(" · ")]] as Array<[string, string]>) : []),
    ...(proof.consultationType ? ([["Consultation", proof.consultationType]] as Array<[string, string]>) : []),
  ]

  const width = 420
  const padding = 28
  const rowHeight = 24
  const height = padding * 2 + 40 + 70 + qrSize + 24 + rows.length * rowHeight + 40

  const canvas = document.createElement("canvas")
  const scale = 2 // supersample for a crisp download on high-DPI screens
  canvas.width = width * scale
  canvas.height = height * scale
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("Canvas not supported")
  ctx.scale(scale, scale)

  ctx.fillStyle = "#ffffff"
  ctx.fillRect(0, 0, width, height)

  ctx.fillStyle = "#0f766e"
  ctx.font = "600 13px system-ui, sans-serif"
  ctx.fillText("PRE-VISIT · PROOF OF APPOINTMENT", padding, padding + 4)

  let y = padding + 30
  ctx.strokeStyle = "#e5e7eb"
  ctx.beginPath()
  ctx.moveTo(padding, y)
  ctx.lineTo(width - padding, y)
  ctx.stroke()

  y += 28
  ctx.fillStyle = "#6b7280"
  ctx.font = "11px system-ui, sans-serif"
  ctx.fillText("APPOINTMENT ID", padding, y)
  y += 26
  ctx.fillStyle = "#111827"
  ctx.font = "700 22px ui-monospace, monospace"
  ctx.fillText(proof.appointmentId, padding, y)

  y += 24
  const qrX = (width - qrSize) / 2
  ctx.drawImage(qrImage, qrX, y, qrSize, qrSize)
  y += qrSize + 28

  for (const [label, value] of rows) {
    ctx.fillStyle = "#6b7280"
    ctx.font = "12px system-ui, sans-serif"
    ctx.fillText(label, padding, y)
    ctx.fillStyle = "#111827"
    ctx.font = "600 12px system-ui, sans-serif"
    ctx.fillText(value, padding + 110, y, width - padding * 2 - 110)
    y += rowHeight
  }

  y += 8
  ctx.fillStyle = "#9ca3af"
  ctx.font = "10px system-ui, sans-serif"
  ctx.fillText(`Confirmed ${new Date(proof.confirmedAt).toLocaleString()}`, padding, y)

  const pngUrl = canvas.toDataURL("image/png")
  const link = document.createElement("a")
  link.href = pngUrl
  link.download = `appointment-${proof.appointmentId}.png`
  link.click()
}
