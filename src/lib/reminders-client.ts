import type { ReminderInput } from "@/lib/reminders"

// Thrown with a message safe to show as-is — either the backend's own {message}/{error}, or a
// plain-English fallback for a non-JSON/network failure.
export class ReminderApiError extends Error {}

export async function saveReminders(userId: number, reminders: ReminderInput[]): Promise<void> {
  // Same-origin call to our own /api/reminders proxy route, not the Java backend directly —
  // BACKEND_BASE_URL is a server-only env var (no NEXT_PUBLIC_ prefix) so it's undefined in the
  // browser, and the backend sends no CORS headers anyway.
  const response = await fetch("/api/reminders", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId, reminders }),
  })
  const data = await response.json().catch(() => null)
  const success = data && typeof data === "object" && "success" in data ? data.success !== false : response.ok
  if (!response.ok || !success) {
    const message =
      (data && typeof data === "object" && "message" in data && typeof data.message === "string" && data.message) ||
      (data && typeof data === "object" && "error" in data && typeof data.error === "string" && data.error) ||
      "Could not save your reminders. Please try again."
    throw new ReminderApiError(message)
  }
}
