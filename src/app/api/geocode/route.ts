import { NextResponse } from "next/server"
import { z } from "zod"

const requestSchema = z.object({ latitude: z.number(), longitude: z.number() })

// City name only, for building a Practo search link (see PractoLinkButton) — not used for
// anything precision-sensitive, so OpenStreetMap's free Nominatim reverse geocoder is enough
// and needs no API key.
const nominatimAddressSchema = z.object({
  city: z.string().optional(),
  town: z.string().optional(),
  village: z.string().optional(),
  county: z.string().optional(),
  state_district: z.string().optional(),
})

const REQUEST_TIMEOUT_MS = 8_000

export async function POST(request: Request) {
  const body = requestSchema.safeParse(await request.json())
  if (!body.success) {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 })
  }

  const { latitude, longitude } = body.data
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)

  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?lat=${latitude}&lon=${longitude}&format=jsonv2`,
      {
        signal: controller.signal,
        // Nominatim's usage policy requires a real identifying User-Agent.
        headers: { "User-Agent": "CuraAI-hackathon-demo/1.0 (care-navigation, not for production traffic)" },
      }
    )
    if (!res.ok) return NextResponse.json({ error: `Reverse geocoding failed: ${res.status}` }, { status: 502 })

    const json = await res.json()
    const address = nominatimAddressSchema.parse(json.address ?? {})
    const city = address.city ?? address.town ?? address.village ?? address.county ?? address.state_district ?? null
    if (!city) return NextResponse.json({ error: "Could not determine city" }, { status: 502 })

    return NextResponse.json({ city })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error"
    return NextResponse.json({ error: `Reverse geocoding failed: ${message}` }, { status: 502 })
  } finally {
    clearTimeout(timeout)
  }
}
