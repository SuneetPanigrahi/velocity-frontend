"use client"

import { useState } from "react"
import { Trash2Icon, XIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { removeAppointment } from "@/lib/appointment-storage"

// A single "×" click used to permanently drop an appointment's QR proof and call transcript
// with no way back — shared by the sidebar reminder card and the full /appointments page so
// both get the same confirm step instead of drifting (one confirming, one not).
function RemoveAppointmentButton({ appointmentId, specialist }: { appointmentId: string; specialist: string }) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        className="shrink-0 text-muted-foreground hover:text-foreground"
        aria-label="Remove appointment"
        onClick={() => setOpen(true)}
      >
        <XIcon className="size-3.5" />
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogTitle className="flex items-center gap-2">
            <Trash2Icon className="size-4 text-red-600 dark:text-red-400" />
            Remove this appointment?
          </DialogTitle>
          <DialogDescription>
            {`This removes your ${specialist} appointment from this device, including its QR proof and call transcript. This can't be undone.`}
          </DialogDescription>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                removeAppointment(appointmentId)
                setOpen(false)
              }}
            >
              Remove
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

export { RemoveAppointmentButton }
