"use client"

import { Trash2Icon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"

function DeleteReminderDialog({
  open,
  onOpenChange,
  eventName,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  eventName: string
  onConfirm: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogTitle className="flex items-center gap-2">
          <Trash2Icon className="size-4 text-red-600 dark:text-red-400" />
          Delete this reminder?
        </DialogTitle>
        <DialogDescription>{`"${eventName}" will be removed. This can't be undone.`}</DialogDescription>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={() => {
              onConfirm()
              onOpenChange(false)
            }}
          >
            Delete
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

export { DeleteReminderDialog }
