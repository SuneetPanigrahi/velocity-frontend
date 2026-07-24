"use client"

import { useEffect, useRef, useState } from "react"
import { MicIcon, PauseIcon, PlayIcon, RotateCcwIcon, SquareIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

type Status = "idle" | "listening" | "paused"
// What we asked the recognizer to do the last time we called .stop() — read inside `onend`,
// since that event alone doesn't say why it ended (user pausing vs. stopping vs. us restarting
// it for "start over").
type PendingIntent = "stop" | "pause" | "restart" | null

type Props = {
  disabled?: boolean
  // Called with the transcribed text once the user stops speaking. Does not send it —
  // the caller decides what to do (fill the input box for review, per the product decision
  // to always let the user confirm before it reaches the LLM).
  onTranscript: (text: string) => void
  // Clears whatever's already been dictated into the input — separate from onTranscript
  // (which only ever appends) so "Start over" can wipe the slate instead of piling on.
  onReset?: () => void
}

function VoiceInputButton({ disabled, onTranscript, onReset }: Props) {
  const [status, setStatus] = useState<Status>("idle")
  const [supported, setSupported] = useState(true)
  const recognitionRef = useRef<SpeechRecognition | null>(null)
  const pendingIntentRef = useRef<PendingIntent>(null)

  useEffect(() => {
    const SpeechRecognitionCtor = window.SpeechRecognition ?? window.webkitSpeechRecognition
    if (!SpeechRecognitionCtor) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- sync browser capability once on mount, matching src/hooks/use-mobile.ts
      setSupported(false)
      return
    }

    const recognition = new SpeechRecognitionCtor()
    recognition.lang = "en-US"
    recognition.interimResults = false
    // continuous: true keeps the mic listening across natural pauses in speech (a comma,
    // a breath) instead of stopping after the first one — without it, Chrome cuts off
    // recognition mid-sentence and onTranscript only ever sees the first word or two.
    recognition.continuous = true

    recognition.onresult = (event) => {
      // Only take results from resultIndex onward — with continuous mode, `results` keeps
      // growing across the whole session, so re-reading from index 0 each time would
      // re-append already-committed segments and duplicate text.
      let transcript = ""
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) transcript += event.results[i][0].transcript
      }
      if (transcript.trim()) onTranscript(transcript.trim())
    }
    recognition.onerror = (event) => {
      console.error("[voice] recognition error", event.error)
      pendingIntentRef.current = null
      setStatus("idle")
    }
    // Fires whenever the recognizer stops, whether we asked it to (pause/stop/restart) or the
    // browser did (silence timeout) — pendingIntentRef tells us which case this is.
    recognition.onend = () => {
      const intent = pendingIntentRef.current
      pendingIntentRef.current = null
      if (intent === "pause") {
        setStatus("paused")
      } else if (intent === "restart") {
        onReset?.()
        recognition.start()
        setStatus("listening")
      } else {
        setStatus("idle")
      }
    }

    recognitionRef.current = recognition
    return () => recognition.abort()
  }, [onTranscript, onReset])

  function start() {
    recognitionRef.current?.start()
    setStatus("listening")
  }

  function pause() {
    pendingIntentRef.current = "pause"
    recognitionRef.current?.stop()
  }

  function resume() {
    recognitionRef.current?.start()
    setStatus("listening")
  }

  function stop() {
    if (status === "paused") {
      // Already stopped browser-side (that's what "paused" means) — no need to call .stop()
      // again, just leave the listening UI.
      setStatus("idle")
      return
    }
    pendingIntentRef.current = "stop"
    recognitionRef.current?.stop()
  }

  function startOver() {
    if (status === "listening") {
      pendingIntentRef.current = "restart"
      recognitionRef.current?.stop()
    } else {
      // Paused — the recognizer is already stopped browser-side, so it's safe to clear and
      // restart immediately without waiting on onend.
      onReset?.()
      recognitionRef.current?.start()
      setStatus("listening")
    }
  }

  if (!supported) return null

  if (status === "idle") {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Button type="button" variant="ghost" size="icon" aria-label="Start voice input" onClick={start} disabled={disabled}>
            <MicIcon />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Speak your symptoms</TooltipContent>
      </Tooltip>
    )
  }

  return (
    <div className="flex items-center gap-1 rounded-full border border-border bg-muted/40 p-1">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={status === "paused" ? "Resume voice input" : "Pause voice input"}
            onClick={status === "paused" ? resume : pause}
            disabled={disabled}
          >
            {status === "paused" ? <PlayIcon className="size-3.5" /> : <PauseIcon className="size-3.5" />}
          </Button>
        </TooltipTrigger>
        <TooltipContent>{status === "paused" ? "Resume" : "Pause"}</TooltipContent>
      </Tooltip>

      <Tooltip>
        <TooltipTrigger asChild>
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Start over" onClick={startOver} disabled={disabled}>
            <RotateCcwIcon className="size-3.5" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Start over</TooltipContent>
      </Tooltip>

      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="destructive"
            size="icon-sm"
            aria-label="Stop voice input"
            onClick={stop}
            disabled={disabled}
            className={status === "listening" ? "animate-pulse" : undefined}
          >
            <SquareIcon className="size-3.5" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Done</TooltipContent>
      </Tooltip>
    </div>
  )
}

export { VoiceInputButton }
