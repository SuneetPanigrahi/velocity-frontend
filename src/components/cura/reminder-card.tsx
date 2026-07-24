"use client"

import { motion } from "framer-motion"
import { BellIcon, CalendarIcon, PencilIcon, Trash2Icon } from "lucide-react"

import { Button } from "@/components/ui/button"
import type { StoredReminder } from "@/lib/reminder-storage"

function formatDateTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  })
}

function ReminderCard({
  reminder,
  onEdit,
  onDelete,
}: {
  reminder: StoredReminder
  onEdit: () => void
  onDelete: () => void
}) {
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 10, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.15 } }}
      whileHover={{ y: -2 }}
      transition={{ type: "spring", stiffness: 400, damping: 32 }}
      className="group flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm ring-1 ring-primary/5 transition-shadow hover:shadow-md"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
            <BellIcon className="size-5" />
          </div>
          <div className="min-w-0">
            <p className="truncate font-heading text-sm font-semibold">{reminder.eventName}</p>
            <p className="flex items-center gap-1 truncate text-xs text-muted-foreground">
              <CalendarIcon className="size-3 shrink-0" />
              {formatDateTime(reminder.eventDateTime)}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <Button type="button" variant="ghost" size="icon-xs" aria-label="Edit reminder" onClick={onEdit}>
            <PencilIcon className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="text-muted-foreground hover:text-red-600 dark:hover:text-red-400"
            aria-label="Delete reminder"
            onClick={onDelete}
          >
            <Trash2Icon className="size-3.5" />
          </Button>
        </div>
      </div>

      <div className="flex items-center gap-1.5 rounded-lg border border-border bg-muted/30 px-2.5 py-1.5 text-xs text-muted-foreground">
        <BellIcon className="size-3.5 shrink-0" />
        Remind me {formatDateTime(reminder.reminderDateTime)}
      </div>
    </motion.div>
  )
}

export { ReminderCard }
