"use client"

import { useState } from "react"

import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { cn } from "@/lib/utils"

// Each zone is a set of simple SVG shapes (capsules/circles) — clickable as one group.
// Phrases deliberately read as starters the user completes ("…since yesterday"), and the
// chest phrase avoids the literal words "chest pain" so a click alone doesn't trip the
// regex emergency short-circuit before the user has added any context.
type Shape =
  | { kind: "circle"; cx: number; cy: number; r: number }
  | { kind: "rect"; x: number; y: number; w: number; h: number; rx: number }
  | { kind: "ellipse"; cx: number; cy: number; rx: number; ry: number }

type Zone = { id: string; label: string; phrase: string; shapes: Shape[] }

// Coordinates are chosen so each zone overlaps the next by a couple of units (torso stack,
// arm→hand, leg→knee→lowerleg→foot) — combined with the dilate-based outline filter below,
// that reads as one continuous silhouette instead of separate touching pieces.
const zones: Zone[] = [
  { id: "head", label: "Head", phrase: "I have a headache", shapes: [{ kind: "circle", cx: 100, cy: 40, r: 26 }] },
  // Eye/ear render after (so on top of) head — smaller zones layered over a bigger one need
  // to come later in the array to win the hit-test in their overlap region.
  {
    id: "eye",
    label: "Eye",
    phrase: "I have eye pain or vision changes",
    shapes: [
      { kind: "circle", cx: 90, cy: 34, r: 3.5 },
      { kind: "circle", cx: 110, cy: 34, r: 3.5 },
    ],
  },
  {
    id: "ear",
    label: "Ear",
    phrase: "I have ear pain",
    shapes: [
      { kind: "circle", cx: 72, cy: 42, r: 6 },
      { kind: "circle", cx: 128, cy: 42, r: 6 },
    ],
  },
  { id: "throat", label: "Throat / neck", phrase: "I have pain in my throat or neck", shapes: [{ kind: "rect", x: 88, y: 64, w: 24, h: 22, rx: 9 }] },
  { id: "chest", label: "Chest", phrase: "I have discomfort in my chest", shapes: [{ kind: "rect", x: 64, y: 82, w: 72, h: 54, rx: 16 }] },
  { id: "abdomen", label: "Stomach / abdomen", phrase: "I have stomach pain", shapes: [{ kind: "rect", x: 68, y: 132, w: 64, h: 48, rx: 14 }] },
  { id: "hip", label: "Hip / pelvis", phrase: "I have pain in my hip or pelvic area", shapes: [{ kind: "rect", x: 66, y: 176, w: 68, h: 38, rx: 14 }] },
  {
    id: "arm",
    label: "Arm / shoulder",
    phrase: "I have pain in my arm",
    shapes: [
      { kind: "rect", x: 36, y: 88, w: 22, h: 110, rx: 11 },
      { kind: "rect", x: 142, y: 88, w: 22, h: 110, rx: 11 },
    ],
  },
  {
    id: "hand",
    label: "Hand / wrist",
    phrase: "I have pain in my hand or wrist",
    shapes: [
      { kind: "circle", cx: 47, cy: 200, r: 13 },
      { kind: "circle", cx: 153, cy: 200, r: 13 },
    ],
  },
  {
    id: "fingers",
    label: "Fingers",
    phrase: "I have pain in my fingers",
    shapes: [
      { kind: "rect", x: 38, y: 209, w: 18, h: 16, rx: 7 },
      { kind: "rect", x: 144, y: 209, w: 18, h: 16, rx: 7 },
    ],
  },
  {
    id: "leg",
    label: "Leg / thigh",
    phrase: "I have pain in my leg",
    shapes: [
      { kind: "rect", x: 70, y: 210, w: 26, h: 100, rx: 13 },
      { kind: "rect", x: 104, y: 210, w: 26, h: 100, rx: 13 },
    ],
  },
  {
    id: "knee",
    label: "Knee",
    phrase: "My knee hurts",
    shapes: [
      { kind: "circle", cx: 83, cy: 316, r: 13 },
      { kind: "circle", cx: 117, cy: 316, r: 13 },
    ],
  },
  {
    id: "lowerleg",
    label: "Lower leg / shin",
    phrase: "I have pain in my lower leg",
    shapes: [
      { kind: "rect", x: 72, y: 326, w: 22, h: 68, rx: 11 },
      { kind: "rect", x: 106, y: 326, w: 22, h: 68, rx: 11 },
    ],
  },
  {
    id: "foot",
    label: "Foot / ankle",
    phrase: "I have pain in my foot or ankle",
    shapes: [
      { kind: "ellipse", cx: 81, cy: 402, rx: 17, ry: 10 },
      { kind: "ellipse", cx: 119, cy: 402, rx: 17, ry: 10 },
    ],
  },
]

function renderShape(shape: Shape, index: number) {
  if (shape.kind === "circle") return <circle key={index} className="zone-shape" cx={shape.cx} cy={shape.cy} r={shape.r} />
  if (shape.kind === "ellipse") return <ellipse key={index} className="zone-shape" cx={shape.cx} cy={shape.cy} rx={shape.rx} ry={shape.ry} />
  return <rect key={index} className="zone-shape" x={shape.x} y={shape.y} width={shape.w} height={shape.h} rx={shape.rx} />
}

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  // Receives the starter phrase for the clicked region; the caller fills the input with it
  // (never auto-sends — same review-before-send rule as voice input).
  onSelect: (phrase: string) => void
}

function BodyMapDialog({ open, onOpenChange, onSelect }: Props) {
  const [hovered, setHovered] = useState<Zone | null>(null)

  function choose(zone: Zone) {
    onSelect(zone.phrase)
    setHovered(null)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Radix focus-traps into the dialog on open by auto-focusing the first focusable
          descendant — which would otherwise be the Head zone (first in `zones`), permanently
          showing it as :focus-visible even though the user never touched it. Every zone is
          keyboard-tabbable on its own once the dialog is open, so there's no accessibility
          loss in not pre-focusing one of them specifically. */}
      <DialogContent className="sm:max-w-xs" onOpenAutoFocus={(event) => event.preventDefault()}>
        <DialogTitle>Where does it hurt?</DialogTitle>
        <DialogDescription>Tap a body area to start describing your symptom.</DialogDescription>

        <style>{`
          .body-map-svg g { cursor: pointer; outline: none; }
          .body-map-svg .zone-shape {
            fill: color-mix(in oklch, var(--foreground) 6%, transparent);
            transition: fill 160ms ease, filter 160ms ease;
          }
          /* data-active (set from React state, see "hovered") rather than a pure CSS :hover
             selector — with every zone living inside one outer g[filter] (for the silhouette
             outline below), browsers can match :hover inconsistently within that filtered
             subtree, which was lighting up the whole figure instead of just the hovered zone.
             React's onMouseEnter/onMouseLeave don't have that problem, so drive the highlight
             from the same state that already drives the label underneath. */
          .body-map-svg g[data-active="true"] > .zone-shape,
          .body-map-svg g:focus-visible > .zone-shape {
            fill: color-mix(in oklch, var(--primary) 45%, transparent);
            filter: drop-shadow(0 0 6px color-mix(in oklch, var(--primary) 45%, transparent));
          }
          /* Styles the outline the filter below draws around the *combined* silhouette —
             kept separate from .zone-shape so touching/overlapping parts never show seams;
             only the outer edge of the whole figure gets a visible line. */
          .body-map-svg feFlood {
            flood-color: var(--foreground);
            flood-opacity: 0.35;
          }
        `}</style>

        <div className="flex justify-center">
          <svg viewBox="0 0 200 440" className="body-map-svg h-auto w-full max-w-55">
            <defs>
              {/* Dilates the union of every zone's alpha channel and flood-fills just that
                  fringe, so the result is one outline around the whole silhouette rather than
                  a border around each individual shape (which would show seams where shapes
                  overlap/touch). */}
              <filter id="body-map-outline" x="-15%" y="-15%" width="130%" height="130%">
                <feMorphology operator="dilate" radius="1.75" in="SourceAlpha" result="dilated" />
                <feFlood result="floodColor" />
                <feComposite in="floodColor" in2="dilated" operator="in" result="outline" />
                <feMerge>
                  <feMergeNode in="outline" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>
            <g filter="url(#body-map-outline)">
              {zones.map((zone) => (
                <g
                  key={zone.id}
                  role="button"
                  tabIndex={0}
                  aria-label={zone.label}
                  data-active={hovered?.id === zone.id ? "true" : undefined}
                  onClick={() => choose(zone)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") choose(zone)
                  }}
                  onMouseEnter={() => setHovered(zone)}
                  onMouseLeave={() => setHovered((current) => (current?.id === zone.id ? null : current))}
                >
                  {zone.shapes.map((shape, index) => renderShape(shape, index))}
                </g>
              ))}
            </g>
          </svg>
        </div>

        <p
          className={cn(
            "min-h-5.5 text-center text-sm font-medium text-muted-foreground",
            hovered && "text-primary"
          )}
        >
          {hovered ? hovered.label : "Hover or tap a highlighted area"}
        </p>
      </DialogContent>
    </Dialog>
  )
}

export { BodyMapDialog }
