"use client"

import { useState } from "react"
import { BellIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { StoredReminder } from "@/lib/reminder-storage"

export type ReminderDraft = {
  eventName: string
  eventDateTime: string
  reminderDateTime: string
}

const EMPTY_DRAFT: ReminderDraft = { eventName: "", eventDateTime: "", reminderDateTime: "" }

function ReminderForm({
  open,
  onOpenChange,
  editing,
  onSubmit,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  // Present when editing an existing card, absent when adding a new one — drives both the
  // pre-filled values and the dialog copy.
  editing: StoredReminder | null
  onSubmit: (draft: ReminderDraft) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {/* Keyed on open + which reminder is being edited, so every time the dialog opens fresh
            it mounts a new instance with the right initial values via useState's initializer —
            no effect needed to resync state that a stale-mounted form would otherwise carry over. */}
        <ReminderFormFields key={open ? (editing?.id ?? "new") : "closed"} editing={editing} onSubmit={onSubmit} onCancel={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

function ReminderFormFields({
  editing,
  onSubmit,
  onCancel,
}: {
  editing: StoredReminder | null
  onSubmit: (draft: ReminderDraft) => void
  onCancel: () => void
}) {
  const [draft, setDraft] = useState<ReminderDraft>(
    editing ? { eventName: editing.eventName, eventDateTime: editing.eventDateTime, reminderDateTime: editing.reminderDateTime } : EMPTY_DRAFT
  )
  const [errors, setErrors] = useState<Partial<Record<keyof ReminderDraft, string>>>({})

  function validate(candidate: ReminderDraft): boolean {
    const nextErrors: Partial<Record<keyof ReminderDraft, string>> = {}
    if (!candidate.eventName.trim()) nextErrors.eventName = "Name this event."
    if (!candidate.eventDateTime) nextErrors.eventDateTime = "Pick when this event happens."
    if (!candidate.reminderDateTime) nextErrors.reminderDateTime = "Pick when to be reminded."
    if (candidate.eventDateTime && candidate.reminderDateTime && candidate.reminderDateTime > candidate.eventDateTime) {
      nextErrors.reminderDateTime = "Reminder can't be after the event itself."
    }
    setErrors(nextErrors)
    return Object.keys(nextErrors).length === 0
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (!validate(draft)) return
    onSubmit(draft)
  }

  return (
    <>
      <DialogTitle className="flex items-center gap-2">
        <BellIcon className="size-4 text-primary" />
        {editing ? "Edit reminder" : "Add reminder"}
      </DialogTitle>
      <DialogDescription>
        {editing ? "Update this reminder's details." : "Add an event — you can queue up several before saving."}
      </DialogDescription>

      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="reminder-event-name">Event name</Label>
          <Input
            id="reminder-event-name"
            value={draft.eventName}
            onChange={(e) => setDraft((prev) => ({ ...prev, eventName: e.target.value }))}
            placeholder="e.g. Doctor appointment"
            aria-invalid={!!errors.eventName}
          />
          {errors.eventName && <p className="text-xs text-red-600 dark:text-red-400">{errors.eventName}</p>}
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="reminder-event-datetime">Event date & time</Label>
          <Input
            id="reminder-event-datetime"
            type="datetime-local"
            value={draft.eventDateTime}
            onChange={(e) => setDraft((prev) => ({ ...prev, eventDateTime: e.target.value }))}
            aria-invalid={!!errors.eventDateTime}
          />
          {errors.eventDateTime && <p className="text-xs text-red-600 dark:text-red-400">{errors.eventDateTime}</p>}
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="reminder-remind-datetime">Reminder date & time</Label>
          <Input
            id="reminder-remind-datetime"
            type="datetime-local"
            value={draft.reminderDateTime}
            onChange={(e) => setDraft((prev) => ({ ...prev, reminderDateTime: e.target.value }))}
            aria-invalid={!!errors.reminderDateTime}
          />
          {errors.reminderDateTime && <p className="text-xs text-red-600 dark:text-red-400">{errors.reminderDateTime}</p>}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit">{editing ? "Save changes" : "Add reminder"}</Button>
        </DialogFooter>
      </form>
    </>
  )
}

export { ReminderForm }
