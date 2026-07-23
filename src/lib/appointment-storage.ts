import { useSyncExternalStore } from "react"

import type { BookingSummary, TranscriptTurn } from "@/lib/appointment-call"
import { useAuthStore } from "@/stores/auth-store"

// Client-only persistence for successfully booked appointments — localStorage, not a server
// database, so "remind the user" means "show it back to them whenever they open this app on
// this device/browser", not a push notification while the app is closed. That's a deliberate
// scope choice: real scheduled reminders need OS notification permission plus a service worker
// (or a server that pushes at the right time), which is a much bigger, less reliable thing to
// promise than a banner that's just always there when they come back.
export type StoredAppointment = {
  id: string
  specialist: string
  // Needed on the appointment-proof QR/verify page so it reads as "whose appointment this is",
  // not just a bare hospital + time.
  patientName: string
  summary: BookingSummary
  // The call's transcript, kept alongside the summary so "show chat" in the reminder card can
  // reference exactly what was said — the server-side CallState this came from is in-memory
  // only and gone once the call ends, so this is the one copy that outlives it.
  transcript: TranscriptTurn[]
  savedAt: string
  // The hospital's Google Places listing, if the doctor search that led to this booking had
  // one — null for appointments saved before this field existed.
  hospitalMapsUrl: string | null
}

const BASE_KEY = "cura-appointments"

// Signed-in appointments live under their own key, per user id, so switching accounts on the
// same browser shows that account's own list instead of whatever the last signed-in (or
// signed-out) person saw. Signed-out bookings keep using the original bare key — not a
// "guest:" suffix — so appointments saved before accounts existed aren't orphaned.
function storageKey(userId: number | null): string {
  return userId === null ? BASE_KEY : `${BASE_KEY}:${userId}`
}

// Cached per key so `readAll` returns a stable reference when that key's localStorage hasn't
// actually changed — required for useSyncExternalStore, which re-renders whenever getSnapshot
// returns a new object even if the contents are identical.
const cache = new Map<string, { raw: string | null; parsed: StoredAppointment[] }>()

function readAll(key: string): StoredAppointment[] {
  if (typeof window === "undefined") return []
  const raw = window.localStorage.getItem(key)
  const cached = cache.get(key)
  if (cached && raw === cached.raw) return cached.parsed
  let parsed: StoredAppointment[]
  try {
    parsed = raw ? JSON.parse(raw) : []
  } catch {
    parsed = []
  }
  cache.set(key, { raw, parsed })
  return parsed
}

const listeners = new Set<() => void>()

function writeAll(key: string, appointments: StoredAppointment[]) {
  if (typeof window === "undefined") return
  const raw = JSON.stringify(appointments)
  cache.set(key, { raw, parsed: appointments })
  window.localStorage.setItem(key, raw)
  listeners.forEach((listener) => listener())
}

// For useAppointments: same-tab writes call `listeners` directly via `writeAll`; the native
// `storage` event covers writes from other tabs (that event deliberately never fires in the tab
// that made the write). Matches on the shared prefix, not one exact key, since which key is
// "current" depends on who's signed in.
export function subscribeAppointments(onChange: () => void): () => void {
  listeners.add(onChange)
  const onStorage = (event: StorageEvent) => {
    if (event.key?.startsWith(BASE_KEY)) onChange()
  }
  window.addEventListener("storage", onStorage)
  return () => {
    listeners.delete(onChange)
    window.removeEventListener("storage", onStorage)
  }
}

export function getAppointmentsSnapshot(userId: number | null): StoredAppointment[] {
  return readAll(storageKey(userId))
}

export function saveAppointment(
  specialist: string,
  patientName: string,
  summary: BookingSummary,
  transcript: TranscriptTurn[],
  hospitalMapsUrl: string | null
): StoredAppointment {
  const key = storageKey(useAuthStore.getState().user?.id ?? null)
  const appointment: StoredAppointment = {
    id: crypto.randomUUID(),
    specialist,
    patientName,
    summary,
    transcript,
    savedAt: new Date().toISOString(),
    hospitalMapsUrl,
  }
  writeAll(key, [appointment, ...readAll(key)])
  return appointment
}

export function removeAppointment(id: string) {
  const key = storageKey(useAuthStore.getState().user?.id ?? null)
  writeAll(key, readAll(key).filter((appointment) => appointment.id !== id))
}

// Stable reference required by useSyncExternalStore — a fresh `[]` literal on every render
// would fail its Object.is comparison against getServerSnapshot and re-render forever.
const EMPTY_APPOINTMENTS: StoredAppointment[] = []

// Shared by every component that needs the live appointment list (sidebar reminder card, nav
// badge, the full /appointments page) so the useSyncExternalStore wiring exists in one place.
// Re-subscribing per user id isn't needed — `getSnapshot` closing over the current `userId`
// and `subscribeAppointments` firing on every write (any key) together are enough: a sign-in/
// sign-out re-render (from the separate useAuthStore selector below) produces a new `getSnapshot`
// closure pointing at the new key, and useSyncExternalStore re-reads it on that same render.
export function useAppointments(): StoredAppointment[] {
  const userId = useAuthStore((state) => state.user?.id ?? null)
  return useSyncExternalStore(subscribeAppointments, () => getAppointmentsSnapshot(userId), () => EMPTY_APPOINTMENTS)
}
