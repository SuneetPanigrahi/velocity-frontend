"use client"

import { useState } from "react"
import Link from "next/link"
import { AnimatePresence, motion } from "framer-motion"
import { toast } from "sonner"
import { ArrowLeftIcon, BellIcon, BellPlusIcon, BellRingIcon, LogInIcon, PlusIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { PageContent } from "@/components/page-content"
import { ReminderCard } from "@/components/cura/reminder-card"
import { ReminderForm, type ReminderDraft } from "@/components/cura/reminder-form"
import { DeleteReminderDialog } from "@/components/cura/delete-reminder-dialog"
import { useReminders, addReminder, updateReminder, removeReminder, type StoredReminder } from "@/lib/reminder-storage"
import { saveReminders, ReminderApiError } from "@/lib/reminders-client"
import { useAuthStore } from "@/stores/auth-store"

export default function RemindersPage() {
  const user = useAuthStore((state) => state.user)
  const reminders = useReminders()

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<StoredReminder | null>(null)
  const [deleting, setDeleting] = useState<StoredReminder | null>(null)
  const [saving, setSaving] = useState(false)

  function openAddForm() {
    setEditing(null)
    setFormOpen(true)
  }

  function openEditForm(reminder: StoredReminder) {
    setEditing(reminder)
    setFormOpen(true)
  }

  function handleFormSubmit(draft: ReminderDraft) {
    if (!user) return
    if (editing) {
      updateReminder(user.id, editing.id, draft)
    } else {
      addReminder(user.id, draft)
    }
    setFormOpen(false)
  }

  function handleDeleteConfirm() {
    if (!user || !deleting) return
    removeReminder(user.id, deleting.id)
    toast.success(`"${deleting.eventName}" deleted.`)
  }

  async function handleSave() {
    if (!user || saving || reminders.length === 0) return
    setSaving(true)
    try {
      await saveReminders(
        user.id,
        reminders.map(({ eventName, eventDateTime, reminderDateTime }) => ({ eventName, eventDateTime, reminderDateTime }))
      )
      toast.success("Reminders saved.")
    } catch (error) {
      const message = error instanceof ReminderApiError ? error.message : "Could not save your reminders. Please try again."
      toast.error(message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <PageContent
      showFooter={false}
      showChatbot={false}
      navbarTitle="Pre-visit"
      navbarActions={
        <Button asChild variant="ghost" size="sm" className="gap-1.5">
          <Link href="/">
            <ArrowLeftIcon className="size-3.5" />
            Back to chat
          </Link>
        </Button>
      }
    >
      <div className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 [background:radial-gradient(120%_60%_at_50%_-10%,color-mix(in_oklch,var(--primary)_7%,transparent),transparent_60%)]">
        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex flex-col gap-1">
            <div className="mb-1 inline-flex w-fit items-center gap-1.5 rounded-full border border-primary/20 bg-primary/5 px-3 py-1 text-xs font-medium text-primary">
              <BellIcon className="size-3.5" />
              Health Reminders
            </div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Never miss a health moment</h1>
            <p className="text-sm text-muted-foreground">Appointments, tests, and medications — reminded on your terms.</p>
          </div>
          {user && (
            <Button size="sm" className="gap-1.5" onClick={openAddForm}>
              <PlusIcon className="size-3.5" />
              Add Reminder
            </Button>
          )}
        </div>

        {!user ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-card/60 px-6 py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
              <LogInIcon className="size-6" />
            </div>
            <div>
              <p className="font-medium">Sign in to manage your health reminders.</p>
              <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                Your reminders are tied to your account so they follow you across visits.
              </p>
            </div>
            <Button asChild size="sm" className="mt-1 gap-1.5">
              <Link href="/login">
                <LogInIcon className="size-3.5" />
                Sign in
              </Link>
            </Button>
          </div>
        ) : reminders.length === 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25 }}
            className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-card/60 px-6 py-16 text-center"
          >
            <div className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <BellPlusIcon className="size-6" />
            </div>
            <div>
              <p className="font-medium">No reminders yet</p>
              <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                Create reminders for appointments, tests, medications and important health events.
              </p>
            </div>
            <Button size="sm" className="mt-1 gap-1.5" onClick={openAddForm}>
              <PlusIcon className="size-3.5" />
              Create Reminder
            </Button>
          </motion.div>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <AnimatePresence initial={false}>
                {reminders.map((reminder) => (
                  <ReminderCard
                    key={reminder.id}
                    reminder={reminder}
                    onEdit={() => openEditForm(reminder)}
                    onDelete={() => setDeleting(reminder)}
                  />
                ))}
              </AnimatePresence>
            </div>

            <div className="mt-6 flex justify-end">
              <Button className="gap-1.5" onClick={handleSave} disabled={saving}>
                <BellRingIcon className="size-4" />
                {saving ? "Saving…" : "Save Reminders"}
              </Button>
            </div>
          </>
        )}
      </div>

      <ReminderForm open={formOpen} onOpenChange={setFormOpen} editing={editing} onSubmit={handleFormSubmit} />
      <DeleteReminderDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
        eventName={deleting?.eventName ?? ""}
        onConfirm={handleDeleteConfirm}
      />
    </PageContent>
  )
}
