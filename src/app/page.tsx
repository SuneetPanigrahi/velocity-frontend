"use client"

import { useEffect, useRef, useState } from "react"
import {
  AccessibilityIcon,
  ListChecksIcon,
  MessageCircleIcon,
  PhoneCallIcon,
  SendIcon,
  ShieldAlertIcon,
  SparklesIcon,
  StethoscopeIcon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { PageContent } from "@/components/page-content"
import { BodyMapDialog } from "@/components/cura/body-map-dialog"
import { CuraReport } from "@/components/cura/cura-report"
import { VerdictCard } from "@/components/cura/verdict-card"
import { VoiceInputButton } from "@/components/cura/voice-input-button"
import { examplePrompts, getEmergencyResult, VERDICT_MARKER, type ChatTurn, type TriageResult } from "@/lib/cura"
import { stripMarkdown } from "@/lib/text"
import { cn } from "@/lib/utils"

const howItWorks = [
  { title: "Describe what's going on", detail: "Type, speak, or tap a body area to start." },
  { title: "Answer a few follow-ups", detail: "A handful of focused questions, not a form." },
  { title: "Get a clear next step", detail: "Urgency, likely specialist, and nearby doctors." },
]

// A verdict is stored in `messages` as a plain assistant turn (prefixed with VERDICT_MARKER)
// so it's part of the history sent back to the LLM — this lets the user keep chatting after
// a verdict (e.g. "actually the pain is worse than I said") instead of being locked out.
type ChatMessage = { id: number; role: "user" | "assistant"; text: string; verdict?: TriageResult }

const greeting = "Hi, I'm your care guide. What symptoms are you experiencing, and when did they begin?"

let nextId = 1
const makeMessage = (role: ChatMessage["role"], text: string): ChatMessage => ({ id: nextId++, role, text })
const makeVerdictMessage = (result: TriageResult): ChatMessage => ({
  id: nextId++,
  role: "assistant",
  text: `${VERDICT_MARKER} ${result.headline}`,
  verdict: result,
})

function TypingDots() {
  return (
    <div className="flex items-center gap-1 px-1 py-1">
      <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.3s]" />
      <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.15s]" />
      <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground" />
    </div>
  )
}

export default function Home() {
  const [messages, setMessages] = useState<ChatMessage[]>([makeMessage("assistant", greeting)])
  const [input, setInput] = useState("")
  const [thinking, setThinking] = useState(false)
  const [bodyMapOpen, setBodyMapOpen] = useState(false)
  const [report, setReport] = useState<{ result: TriageResult; symptoms: string[] } | null>(null)

  const bottomRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const lastVerdictRef = useRef<HTMLDivElement>(null)

  const lastMessage = messages[messages.length - 1]

  // Builds the printable report for one verdict: that verdict plus everything the user said
  // before it (their own words are what a doctor actually wants to see), then opens the
  // browser's print dialog — "Save as PDF" gives a clean one-tap document, no PDF library.
  function handleShare(verdictId: number) {
    const verdictIndex = messages.findIndex((m) => m.id === verdictId)
    const verdictMessage = messages[verdictIndex]
    if (!verdictMessage?.verdict) return
    const symptoms = messages.slice(0, verdictIndex).filter((m) => m.role === "user").map((m) => m.text)
    setReport({ result: verdictMessage.verdict, symptoms })
    // Let React render the report into the DOM before the print dialog snapshots the page.
    setTimeout(() => window.print(), 60)
  }

  useEffect(() => {
    // A verdict card can be taller than the scroll viewport — scrolling to the bottom marker
    // would leave its top (urgency badge, headline) hidden above the fold. Scroll its own
    // top edge into view instead; ordinary chat turns keep anchoring to the bottom so new
    // messages stay visible as they stream in.
    if (lastMessage?.verdict) {
      lastVerdictRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
    } else {
      bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" })
    }
  }, [messages, thinking, lastMessage])

  useEffect(() => {
    // The input is disabled while a reply is in flight, which makes the browser drop focus —
    // without this, the user has to click back into the field after every single reply.
    if (!thinking) inputRef.current?.focus()
  }, [thinking])

  // Streams the model's plain-text reply token-by-token into a live message bubble (call 1,
  // /api/cura-stream), then once the full reply is in, sends it to /api/cura-structure
  // (call 2) to classify it into the structured TriageResult — replacing the streamed bubble
  // with a VerdictCard if it was a final verdict, or leaving it as a question otherwise.
  async function askTriageApi(history: ChatMessage[]) {
    setThinking(true)
    const streamingId = nextId++
    setMessages((prev) => [...prev, { id: streamingId, role: "assistant", text: "" }])

    try {
      const conversation: ChatTurn[] = history.map(({ role, text }) => ({ role, text }))
      const res = await fetch("/api/cura-stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversation }),
      })
      if (!res.ok || !res.body) throw new Error(`Stream request failed with ${res.status}`)

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ""
      let fullReply = ""

      while (true) {
        const { value, done: streamDone } = await reader.read()
        if (streamDone) break
        buffer += decoder.decode(value, { stream: true })

        const events = buffer.split("\n\n")
        buffer = events.pop() ?? ""
        for (const event of events) {
          const line = event.trim()
          if (!line.startsWith("data: ")) continue
          const payload = JSON.parse(line.slice(6))
          if (payload.error) throw new Error(payload.error)
          if (payload.delta) {
            fullReply += payload.delta
            const snapshot = fullReply
            setMessages((prev) => prev.map((m) => (m.id === streamingId ? { ...m, text: snapshot } : m)))
          }
        }
      }

      if (!fullReply.trim()) throw new Error("Empty streamed reply")

      // Streaming is done, but the structured classification (call 2) still takes a beat —
      // keep the "thinking" indicator on so the UI doesn't look idle in between.
      const structureRes = await fetch("/api/cura-structure", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversation, reply: fullReply }),
      })
      if (!structureRes.ok) throw new Error(`Structure request failed with ${structureRes.status}`)
      const result: TriageResult = await structureRes.json()

      setMessages((prev) =>
        prev.map((m) => (m.id === streamingId ? (result.done ? { ...makeVerdictMessage(result), id: streamingId } : { ...m, text: fullReply }) : m))
      )
    } catch (error) {
      console.error("[triage] request failed", error)
      setMessages((prev) =>
        prev.map((m) =>
          m.id === streamingId ? { ...m, text: "Sorry, something went wrong reaching the triage model. Please try again." } : m
        )
      )
    } finally {
      setThinking(false)
    }
  }

  function handleSend() {
    const text = input.trim()
    if (!text || thinking) return
    const nextMessages = [...messages, makeMessage("user", text)]
    setMessages(nextMessages)
    setInput("")

    // Free, instant local check before paying for an LLM call — a clear red-flag keyword
    // escalates immediately regardless of what the model would have said.
    const emergency = getEmergencyResult(text)
    if (emergency) {
      setMessages((prev) => [...prev, makeVerdictMessage(emergency)])
      return
    }

    void askTriageApi(nextMessages)
  }

  function handleRestart() {
    setMessages([makeMessage("assistant", greeting)])
    setInput("")
  }

  const inputDisabled = thinking
  const hasVerdict = messages.some((message) => message.verdict)

  return (
    <PageContent showFooter={false} showChatbot={false}>
      <div className="mx-auto grid w-full max-w-6xl flex-1 gap-5 px-4 py-5 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:py-8">
        {/* Chat column */}
        <div className="flex h-[75vh] min-h-0 flex-col overflow-hidden rounded-xl border bg-card shadow-sm lg:h-[calc(100vh-7rem)]">
          <div className="flex shrink-0 items-center gap-3 border-b px-4 py-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
              <StethoscopeIcon className="size-4.5" />
            </div>
            <div className="min-w-0">
              <p className="font-heading text-sm font-semibold">Cura AI care guide</p>
              <p className="truncate text-xs text-muted-foreground">Not a diagnosis — a next-step recommendation</p>
            </div>
            <Badge variant="outline" className="ml-auto hidden gap-1.5 text-primary sm:inline-flex">
              <SparklesIcon className="size-3" />
              Care navigation
            </Badge>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
            <div className="flex flex-col gap-3">
              {messages.map((message, index) => {
                const isLast = index === messages.length - 1
                return (
                  <div key={`${message.id}-${message.verdict ? "verdict" : "text"}`} ref={message.verdict && isLast ? lastVerdictRef : undefined}>
                    {message.verdict ? (
                      <VerdictCard result={message.verdict} onRestart={handleRestart} onShare={() => handleShare(message.id)} />
                    ) : (
                      <div className={cn("flex items-start gap-2", message.role === "user" ? "justify-end" : "justify-start")}>
                        {message.role === "assistant" && (
                          <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                            <StethoscopeIcon className="size-4" />
                          </div>
                        )}
                        <div
                          className={cn(
                            "max-w-[82%] rounded-2xl px-3.5 py-2 text-sm",
                            message.role === "assistant" ? "rounded-tl-sm border bg-muted/50" : "rounded-tr-sm bg-primary text-primary-foreground"
                          )}
                        >
                          {message.text ? (
                            <p className={cn("whitespace-pre-line", message.role === "user" && "font-medium")}>
                              {message.role === "assistant" ? stripMarkdown(message.text) : message.text}
                            </p>
                          ) : (
                            <TypingDots />
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
              <div ref={bottomRef} />
            </div>
          </div>

          <form
            onSubmit={(event) => {
              event.preventDefault()
              handleSend()
            }}
            className="flex shrink-0 items-center gap-1.5 border-t p-3"
          >
            <Input
              ref={inputRef}
              placeholder={hasVerdict ? "Something missing or not quite right? Add more detail here…" : "Example: I've had a sore throat and fever for two days..."}
              value={input}
              disabled={inputDisabled}
              onChange={(event) => setInput(event.target.value)}
              aria-label="Describe your symptoms"
            />
            <Button type="button" variant="ghost" size="icon" aria-label="Point to where it hurts" onClick={() => setBodyMapOpen(true)} disabled={inputDisabled}>
              <AccessibilityIcon />
            </Button>
            <VoiceInputButton disabled={inputDisabled} onTranscript={(text) => setInput((prev) => (prev ? `${prev} ${text}` : text))} />
            <Button type="submit" size="icon" aria-label="Send symptoms" disabled={inputDisabled || !input.trim()}>
              <SendIcon />
            </Button>
          </form>
        </div>

        {/* Sidebar */}
        <div className="flex flex-col gap-4">
          <Card className="border-red-500/30 bg-red-500/5">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-red-600 dark:text-red-400">
                <ShieldAlertIcon className="size-4" />
                In an emergency
              </CardTitle>
            </CardHeader>
            <CardContent className="flex items-center gap-2 text-sm text-muted-foreground">
              <PhoneCallIcon className="size-4 shrink-0 text-red-500" />
              Don&apos;t wait for a verdict — call 112 or go to the nearest emergency department now.
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ListChecksIcon className="size-4 text-primary" />
                How it works
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="space-y-3">
                {howItWorks.map((step, index) => (
                  <li key={step.title} className="flex gap-2.5 text-sm">
                    <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                      {index + 1}
                    </span>
                    <div>
                      <p className="font-medium">{step.title}</p>
                      <p className="text-muted-foreground">{step.detail}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>

          {messages.length === 1 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <MessageCircleIcon className="size-4 text-primary" />
                  Try an example
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-1.5">
                <Button type="button" variant="outline" size="sm" className="gap-1.5 rounded-full" onClick={() => setBodyMapOpen(true)}>
                  <AccessibilityIcon className="size-3.5" />
                  Point to where it hurts
                </Button>
                {examplePrompts.map((prompt) => (
                  <Button
                    key={prompt}
                    type="button"
                    variant="outline"
                    size="sm"
                    className="rounded-full text-muted-foreground"
                    onClick={() => {
                      setInput(prompt)
                      inputRef.current?.focus()
                    }}
                  >
                    {prompt}
                  </Button>
                ))}
              </CardContent>
            </Card>
          )}

          <p className="px-1 text-xs text-muted-foreground">
            Your privacy matters — don&apos;t enter personally identifying details.
          </p>
        </div>
      </div>

      <BodyMapDialog
        open={bodyMapOpen}
        onOpenChange={setBodyMapOpen}
        onSelect={(phrase) => {
          setInput((prev) => (prev ? `${prev} ${phrase}` : `${phrase} `))
          setTimeout(() => inputRef.current?.focus(), 120)
        }}
      />

      {report && <CuraReport result={report.result} reportedSymptoms={report.symptoms} generatedAt={new Date()} />}
    </PageContent>
  )
}
