"use client"

import { useEffect, useRef, useState } from "react"
import { CheckIcon } from "lucide-react"
import { BodyMap, LABELS_EN } from "@broberg/bodymap/react"
import type { BodymapPalette, PainReport } from "@broberg/bodymap"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

// Our own primary blue for the interactive states, and the same emerald→amber→red escalation
// already used for urgency in VerdictCard for the intensity "heat" — so a marked region reads
// on the same scale as the rest of the app instead of the library's default rainbow palette.
const palette: BodymapPalette = {
  body: "color-mix(in oklch, var(--foreground) 6%, transparent)",
  hover: "color-mix(in oklch, var(--primary) 30%, transparent)",
  selected: "var(--primary)",
  heat: { low: "#10b981", mid: "#f59e0b", high: "#ef4444" },
}

// "One point per region — latest wins", and the library always appends the just-changed point
// to the end of the report array (it filters the old entry out and pushes the new one on),
// so the last element is always the region the user just marked — no timestamp comparison
// needed to find it.
function describeLatestPoint(report: PainReport): string | null {
  const point = report[report.length - 1]
  if (!point) return null

  const label = LABELS_EN.regions[point.region] ?? point.region
  const [part, side] = label.split(", ")
  const location = side ? `${side} ${part.toLowerCase()}` : part.toLowerCase()
  const quality = point.type ? `${LABELS_EN.qualities[point.type]} ` : ""

  // Deliberately never produces the literal words "chest pain" (this always reads
  // "pain in my chest…") so marking the chest alone doesn't trip the regex emergency
  // short-circuit before the user has added any context.
  return `I have ${quality}pain in my ${location}, intensity ${point.intensity}/10`
}

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  // Receives the description text for the chat input; the caller fills the input with it
  // (never auto-sends — same review-before-send rule as voice input).
  onSelect: (phrase: string) => void
}

function BodyMapDialog({ open, onOpenChange, onSelect }: Props) {
  // Mirrors <BodyMapPicker>'s own `phraseText` state so the CLOSE handler (triggered by Radix
  // directly — the dialog's X button, Escape, and backdrop click all bypass the picker
  // entirely) can still read the latest text without lifting it into state that would need an
  // effect-driven reset of its own. A ref update from an event handler needs no such reset
  // machinery; it's just re-zeroed here whenever the dialog opens.
  const phraseRef = useRef("")

  useEffect(() => {
    if (open) phraseRef.current = ""
  }, [open])

  function handleOpenChange(next: boolean) {
    if (!next) {
      const phrase = phraseRef.current.trim()
      if (phrase) onSelect(phrase)
    }
    onOpenChange(next)
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      {/* Radix focus-traps into the dialog on open by auto-focusing the first focusable
          descendant — pre-highlighting a control before the user has actually interacted
          with it. The body map has plenty of its own focusable regions, so there's no
          accessibility loss in not pre-focusing one of them specifically. */}
      <DialogContent
        className="flex max-h-[85vh] flex-col overflow-y-auto sm:max-w-2xl"
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        <DialogTitle>Where does it hurt?</DialogTitle>
        <DialogDescription>Tap a body area, then pick an intensity — edit the description below before adding it to your message.</DialogDescription>

        {/* The library injects its own stylesheet with a hardcoded light-mode palette (white
            panel/buttons, dark-slate text) — fine on our light theme, but it'd sit as a bright
            island inside a dark popover otherwise. Retint just the chrome (not `--bmap-ink`
            itself, which `.bmap__chip--on` also reuses as a background — flipping it light
            would make that pill unreadable) to follow our theme in dark mode. */}
        <style>{`
          .dark .bmap { --bmap-line: var(--border); --bmap-panel: var(--popover); --bmap-muted: var(--muted-foreground); }
          .dark .bmap__vbtn { color: var(--muted-foreground); }
          .dark .bmap__vbtn:hover { color: var(--popover-foreground); }
          .dark .bmap__viewtoggle,
          .dark .bmap__vbtn--on,
          .dark .bmap__zoom button,
          .dark .bmap__i,
          .dark .bmap__chip,
          .dark .bmap__rm,
          .dark .bmap__code { background: var(--muted); color: var(--popover-foreground); }
          .dark .bmap__chip--on { background: var(--bmap-accent); border-color: var(--bmap-accent); color: #fff; }
          .dark .bmap__rm { color: #ef4444; }
          .dark .bmap__rm:hover { background: color-mix(in oklch, #ef4444 20%, transparent); }
        `}</style>

        {/* key={open ...} remounts on every reopen (Radix unmounts DialogContent on close by
            default) — that resets both the library's own selection state and this component's
            phraseText, so there's nothing stale to clear by hand between uses. */}
        <BodyMapPicker
          key={open ? "open" : "closed"}
          onPhraseChange={(text) => {
            phraseRef.current = text
          }}
          onDone={() => handleOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  )
}

function BodyMapPicker({ onPhraseChange, onDone }: { onPhraseChange: (text: string) => void; onDone: () => void }) {
  const [phraseText, setPhraseText] = useState("")

  function updatePhrase(text: string) {
    setPhraseText(text)
    onPhraseChange(text)
  }

  function handleBodyMapChange(report: PainReport) {
    const generated = describeLatestPoint(report)
    if (generated) updatePhrase(generated)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {/* No wrapper div here on purpose — an earlier version added `overflow-x-auto` as a
          horizontal-scroll safety net, but setting only overflow-x (not overflow-y) makes the
          browser implicitly compute overflow-y as "auto" too (per the CSS Overflow spec's
          "auto" pairing rule), which turned it into an invisible ~460px-tall scroll trap that
          silently clipped the intensity/quality panel below it. The library already handles
          narrow widths on its own (it switches to a stacked layout under ~560px), and the
          max-h-[85vh] + overflow-y-auto on DialogContent above is what stops that stacked
          layout from running off the bottom of small screens — no extra container needed. */}
      <BodyMap defaultValue={[]} onChange={handleBodyMapChange} palette={palette} locale="en" />

      <div className="grid gap-1.5">
        <Label htmlFor="body-map-phrase">Your symptom description</Label>
        <Input
          id="body-map-phrase"
          value={phraseText}
          onChange={(event) => updatePhrase(event.target.value)}
          placeholder="Tap a body area above, or type here directly…"
        />
      </div>

      <Button type="button" onClick={onDone} disabled={!phraseText.trim()} className="gap-1.5 self-end">
        <CheckIcon className="size-4" />
        Add to message
      </Button>
    </div>
  )
}

export { BodyMapDialog }
