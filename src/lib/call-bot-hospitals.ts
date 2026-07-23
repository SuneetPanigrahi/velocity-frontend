import hospitalsData from "@/data/call-bot-hospitals.json"
import type { Doctor } from "@/lib/cura"

// The AI call-booking agent is only allowed to call hospitals we've actually onboarded to its
// calling protocol — not every result Places returns for "specialist near me". This file is
// that allowlist. Real-world data seeded once from the Places API (see placeId below), frozen
// into JSON rather than re-fetched, so the set of call-enabled hospitals is stable and doesn't
// silently change just because a live search ranks differently.
export type CallBotHospital = {
  id: string
  placeId: string | null
  name: string
  phoneNumber: string
  address: string
  city: string
  location: { latitude: number; longitude: number }
}

const HOSPITALS = hospitalsData as CallBotHospital[]

function normalize(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

// Places sometimes pads a listing's display name with SEO copy (e.g. "Camry Hospitals - Best
// Multi-Specialty Hospital in Arekere, Bangalore") — strip anything after a " - " so comparing
// against our own clean DB name isn't thrown off by that.
function coreName(name: string): string {
  return normalize(name.split(" - ")[0])
}

// placeId is Google's stable identifier for a real-world location — it matches across
// different search queries for the same place, so it's the primary (reliable) match. Name
// matching is only a fallback, for DB entries added by hand without a known placeId.
export function findCallBotHospital(doctor: Doctor): CallBotHospital | null {
  const byPlaceId = HOSPITALS.find((h) => h.placeId && h.placeId === doctor.placeId)
  if (byPlaceId) return byPlaceId

  const doctorName = coreName(doctor.name)
  if (!doctorName) return null

  return (
    HOSPITALS.find((h) => {
      const dbName = coreName(h.name)
      return doctorName === dbName || doctorName.includes(dbName) || dbName.includes(doctorName)
    }) ?? null
  )
}

export function getCallBotHospitalById(id: string): CallBotHospital | null {
  return HOSPITALS.find((h) => h.id === id) ?? null
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLon = toRad(lon2 - lon1)
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

// Google's Text Search only returns its top-ranked handful of results for a given query, and
// ranking is its own black box — an onboarded hospital can rank #9 and simply never appear,
// even with a correct placeId. That's fine for "which hospitals exist near here" in general,
// but not for "is the AI-callable hospital visible" — a demo can't depend on Google's ranking
// mood. So /api/doctors uses this to force-include any onboarded hospital actually within
// range, regardless of whether the live text search happened to surface it.
export function listCallBotHospitalsNear(latitude: number, longitude: number, radiusKm: number): Array<CallBotHospital & { distanceKm: number }> {
  return HOSPITALS.map((h) => ({ ...h, distanceKm: haversineKm(latitude, longitude, h.location.latitude, h.location.longitude) })).filter(
    (h) => h.distanceKm <= radiusKm
  )
}
