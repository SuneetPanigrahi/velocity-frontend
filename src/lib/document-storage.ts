import { useSyncExternalStore } from "react"

import { useAuthStore } from "@/stores/auth-store"

// Client-only history of documents uploaded to the backend's document Q&A service — the
// backend itself has no ownership model (no user_id on its `documents` table, no list
// endpoint), so "my reports" only exists as this local list. Same per-user-namespaced
// localStorage pattern as src/lib/appointment-storage.ts, just a single flat history instead
// of a richer record.
export type StoredDocument = {
  id: string
  documentId: number
  fileName: string
  uploadedAt: string
}

const BASE_KEY = "cura-documents"

function storageKey(userId: number | null): string {
  return userId === null ? BASE_KEY : `${BASE_KEY}:${userId}`
}

const cache = new Map<string, { raw: string | null; parsed: StoredDocument[] }>()

function readAll(key: string): StoredDocument[] {
  if (typeof window === "undefined") return []
  const raw = window.localStorage.getItem(key)
  const cached = cache.get(key)
  if (cached && raw === cached.raw) return cached.parsed
  let parsed: StoredDocument[]
  try {
    parsed = raw ? JSON.parse(raw) : []
  } catch {
    parsed = []
  }
  cache.set(key, { raw, parsed })
  return parsed
}

const listeners = new Set<() => void>()

function writeAll(key: string, documents: StoredDocument[]) {
  if (typeof window === "undefined") return
  const raw = JSON.stringify(documents)
  cache.set(key, { raw, parsed: documents })
  window.localStorage.setItem(key, raw)
  listeners.forEach((listener) => listener())
}

export function subscribeDocuments(onChange: () => void): () => void {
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

export function getDocumentsSnapshot(userId: number | null): StoredDocument[] {
  return readAll(storageKey(userId))
}

export function saveDocument(documentId: number, fileName: string): StoredDocument {
  const key = storageKey(useAuthStore.getState().user?.id ?? null)
  const document: StoredDocument = {
    id: crypto.randomUUID(),
    documentId,
    fileName,
    uploadedAt: new Date().toISOString(),
  }
  writeAll(key, [document, ...readAll(key)])
  return document
}

export function removeDocument(id: string) {
  const key = storageKey(useAuthStore.getState().user?.id ?? null)
  writeAll(key, readAll(key).filter((document) => document.id !== id))
}

const EMPTY_DOCUMENTS: StoredDocument[] = []

export function useDocumentHistory(): StoredDocument[] {
  const userId = useAuthStore((state) => state.user?.id ?? null)
  return useSyncExternalStore(subscribeDocuments, () => getDocumentsSnapshot(userId), () => EMPTY_DOCUMENTS)
}
