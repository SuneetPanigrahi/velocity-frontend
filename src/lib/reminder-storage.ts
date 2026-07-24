import { useSyncExternalStore } from "react"

import { useAuthStore } from "@/stores/auth-store"

// Client-side draft/cache of reminders, namespaced per signed-in user — mirrors
// appointment-storage.ts exactly. This is NOT the source of truth once saved (that's the
// backend, via /api/reminders), it's what lets the Reminders page show a card grid, let the
// user add/edit/delete several before hitting "Save Reminders", and re-show the last-saved
// batch on return visits without an extra fetch.
export type StoredReminder = {
  id: string
  eventName: string
  eventDateTime: string
  reminderDateTime: string
}

const BASE_KEY = "cura-reminders"

function storageKey(userId: number | null): string {
  return userId === null ? BASE_KEY : `${BASE_KEY}:${userId}`
}

const cache = new Map<string, { raw: string | null; parsed: StoredReminder[] }>()

function readAll(key: string): StoredReminder[] {
  if (typeof window === "undefined") return []
  const raw = window.localStorage.getItem(key)
  const cached = cache.get(key)
  if (cached && raw === cached.raw) return cached.parsed
  let parsed: StoredReminder[]
  try {
    parsed = raw ? JSON.parse(raw) : []
  } catch {
    parsed = []
  }
  cache.set(key, { raw, parsed })
  return parsed
}

const listeners = new Set<() => void>()

function writeAll(key: string, reminders: StoredReminder[]) {
  if (typeof window === "undefined") return
  const raw = JSON.stringify(reminders)
  cache.set(key, { raw, parsed: reminders })
  window.localStorage.setItem(key, raw)
  listeners.forEach((listener) => listener())
}

export function subscribeReminders(onChange: () => void): () => void {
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

export function getRemindersSnapshot(userId: number | null): StoredReminder[] {
  return readAll(storageKey(userId))
}

export function addReminder(userId: number | null, reminder: Omit<StoredReminder, "id">): StoredReminder {
  const key = storageKey(userId)
  const stored: StoredReminder = { id: crypto.randomUUID(), ...reminder }
  writeAll(key, [...readAll(key), stored])
  return stored
}

export function updateReminder(userId: number | null, id: string, reminder: Omit<StoredReminder, "id">) {
  const key = storageKey(userId)
  writeAll(
    key,
    readAll(key).map((existing) => (existing.id === id ? { id, ...reminder } : existing))
  )
}

export function removeReminder(userId: number | null, id: string) {
  const key = storageKey(userId)
  writeAll(key, readAll(key).filter((existing) => existing.id !== id))
}

export function replaceReminders(userId: number | null, reminders: StoredReminder[]) {
  writeAll(storageKey(userId), reminders)
}

const EMPTY_REMINDERS: StoredReminder[] = []

export function useReminders(): StoredReminder[] {
  const userId = useAuthStore((state) => state.user?.id ?? null)
  return useSyncExternalStore(subscribeReminders, () => getRemindersSnapshot(userId), () => EMPTY_REMINDERS)
}
