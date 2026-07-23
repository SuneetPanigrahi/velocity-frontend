import type { BookingSummary, TranscriptTurn } from "@/lib/appointment-call"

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
}

const STORAGE_KEY = "cura-appointments"

// Cached so `readAll` returns a stable reference when localStorage hasn't actually changed —
// required for useSyncExternalStore, which re-renders whenever getSnapshot returns a new
// object even if the contents are identical.
let cachedRaw: string | null = null
let cachedParsed: StoredAppointment[] = []

function readAll(): StoredAppointment[] {
  if (typeof window === "undefined") return []
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (raw === cachedRaw) return cachedParsed
  cachedRaw = raw
  try {
    cachedParsed = raw ? JSON.parse(raw) : []
  } catch {
    cachedParsed = []
  }
  return cachedParsed
}

const listeners = new Set<() => void>()

function writeAll(appointments: StoredAppointment[]) {
  if (typeof window === "undefined") return
  cachedRaw = JSON.stringify(appointments)
  cachedParsed = appointments
  window.localStorage.setItem(STORAGE_KEY, cachedRaw)
  listeners.forEach((listener) => listener())
}

// For useSyncExternalStore in <UpcomingAppointmentCard>: same-tab writes call `listeners`
// directly via `writeAll`; the native `storage` event covers writes from other tabs (that
// event deliberately never fires in the tab that made the write).
export function subscribeAppointments(onChange: () => void): () => void {
  listeners.add(onChange)
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) onChange()
  }
  window.addEventListener("storage", onStorage)
  return () => {
    listeners.delete(onChange)
    window.removeEventListener("storage", onStorage)
  }
}

export function getAppointmentsSnapshot(): StoredAppointment[] {
  return readAll()
}

export function saveAppointment(
  specialist: string,
  patientName: string,
  summary: BookingSummary,
  transcript: TranscriptTurn[]
): StoredAppointment {
  const appointment: StoredAppointment = {
    id: crypto.randomUUID(),
    specialist,
    patientName,
    summary,
    transcript,
    savedAt: new Date().toISOString(),
  }
  writeAll([appointment, ...readAll()])
  return appointment
}

export function removeAppointment(id: string) {
  writeAll(readAll().filter((appointment) => appointment.id !== id))
}
