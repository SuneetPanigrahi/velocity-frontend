import { z } from "zod"

// One reminder as the backend's batch-save endpoint expects it — mirrors
// src/app/api/reminders/route.ts, which proxies POST /api/v1/reminders.
export const reminderInputSchema = z.object({
  eventName: z.string().min(1, "Name this event."),
  // Both are ISO-ish local datetimes ("2026-08-24T04:26:00") straight from a
  // <input type="datetime-local"> value, with :00 seconds appended if missing.
  eventDateTime: z.string().min(1, "Set when this event happens."),
  reminderDateTime: z.string().min(1, "Set when to be reminded."),
})
export type ReminderInput = z.infer<typeof reminderInputSchema>

export const saveRemindersRequestSchema = z.object({
  userId: z.number(),
  reminders: z.array(reminderInputSchema).min(1),
})
