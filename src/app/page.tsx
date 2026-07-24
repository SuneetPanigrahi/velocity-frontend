"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import {
  AccessibilityIcon,
  CalendarCheckIcon,
  FileTextIcon,
  HeartPulseIcon,
  InfoIcon,
  ListChecksIcon,
  LogInIcon,
  LogOutIcon,
  PhoneCallIcon,
  SendIcon,
  ShieldAlertIcon,
  SparklesIcon,
  StethoscopeIcon,
  UserIcon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { PageContent } from "@/components/page-content"
import { BodyMapDialog } from "@/components/cura/body-map-dialog"
import { CuraReport } from "@/components/cura/cura-report"
import { UpcomingAppointmentCard } from "@/components/cura/upcoming-appointment-card"
import { VerdictCard } from "@/components/cura/verdict-card"
import { VoiceInputButton } from "@/components/cura/voice-input-button"
import { disclaimer, examplePrompts, getEmergencyResult, VERDICT_MARKER, type ChatTurn, type TriageResult } from "@/lib/cura"
import type { CouncilResult, TurnVote } from "@/lib/multi-llm-turn"
import { useAppointments } from "@/lib/appointment-storage"
import { useDocumentHistory } from "@/lib/document-storage"
import { stripMarkdown } from "@/lib/text"
import { cn } from "@/lib/utils"
import { useAuthStore } from "@/stores/auth-store"
import { useMounted } from "@/hooks/use-mounted"

// Every provider's full answer for a turn, printed to the browser DevTools console (never the
// visible chat UI) so the "3 AIs independently answered this" story is inspectable without
// cluttering the page — open the console and every question/verdict shows all three replies.
function logVotesToBrowserConsole(votes: TurnVote[]) {
  console.groupCollapsed(`[cura] ${votes.length} models answered this turn`)
  for (const vote of votes) {
    if (vote.ok) {
      console.log(`%c${vote.label}`, "font-weight: bold; color: #2563eb;", vote.result)
    } else {
      console.log(`%c${vote.label} — failed`, "font-weight: bold; color: #ef4444;", vote.error)
    }
  }
  console.groupEnd()
}

const howItWorks = [
  { title: "Describe what's going on", detail: "Type, speak, or tap a body area to start." },
  { title: "Answer a few follow-ups", detail: "A handful of focused questions, not a form." },
  { title: "Get a clear next step", detail: "Urgency, likely specialist, and nearby doctors." },
]

// A verdict is stored in `messages` as a plain assistant turn (prefixed with VERDICT_MARKER)
// so it's part of the history sent back to the LLM — this lets the user keep chatting after
// a verdict (e.g. "actually the pain is worse than I said") instead of being locked out.
// `council` is undefined only for the canned emergency-regex verdict, which never calls the
// 3-way turn vote — every other verdict resolves `council` in the same response as the result.
type ChatMessage = { id: number; role: "user" | "assistant"; text: string; verdict?: TriageResult; council?: CouncilResult }

const greeting = "Hi, I'm your care guide. What symptoms are you experiencing, and when did they begin?"

let nextId = 1
const makeMessage = (role: ChatMessage["role"], text: string): ChatMessage => ({ id: nextId++, role, text })
const makeVerdictMessage = (result: TriageResult): ChatMessage => ({
  id: nextId++,
  role: "assistant",
  text: `${VERDICT_MARKER} ${result.headline}`,
  verdict: result,
})

// Purely decorative — the actual per-model progress is real and visible in the browser
// console (see logVotesToBrowserConsole); this just keeps the ~4-12s wait for all three
// providers from reading as a frozen UI while nothing rotates into view yet. The first three
// icons are each provider's actual model brand (Groq serves openai/gpt-oss-120b, OpenRouter
// serves deepseek/deepseek-chat, and Gemini is Gemini — see multi-llm-turn.ts), official
// simple-icons SVGs self-hosted under public/icons/thinking/ rather than hotlinked. The last
// is a plain scales glyph (Icons8), unrelated to any one provider. `dark:invert` flips the
// solid-black artwork to white so it still reads on a dark background.
const THINKING_STATUSES = [
  { label: "Consulting Groq…", icon: "/icons/thinking/openai.svg" },
  { label: "Cross-checking with Gemini…", icon: "/icons/thinking/gemini.svg" },
  { label: "Verifying with DeepSeek V3…", icon: "/icons/thinking/deepseek.svg" },
  { label: "Comparing answers…", icon: "/icons/thinking/compare.png" },
]

function TypingDots({ statusIndex }: { statusIndex: number }) {
  const { label, icon } = THINKING_STATUSES[statusIndex % THINKING_STATUSES.length]
  return (
    <div className="flex items-center gap-2 px-1 py-1">
      {/* eslint-disable-next-line @next/next/no-img-element -- tiny static decorative icon, not worth next/image's overhead */}
      <img src={icon} alt="" className="size-3.5 shrink-0 dark:invert" />
      <span className="text-xs text-muted-foreground">{label}</span>
      <div className="flex items-center gap-1">
        <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.3s]" />
        <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.15s]" />
        <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground" />
      </div>
    </div>
  )
}

export default function Home() {
  const [messages, setMessages] = useState<ChatMessage[]>([makeMessage("assistant", greeting)])
  const [input, setInput] = useState("")
  const [thinking, setThinking] = useState(false)
  const [thinkingStatusIndex, setThinkingStatusIndex] = useState(0)
  const [bodyMapOpen, setBodyMapOpen] = useState(false)
  const [report, setReport] = useState<{ result: TriageResult; symptoms: string[] } | null>(null)

  const bottomRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const lastVerdictRef = useRef<HTMLDivElement>(null)

  const lastMessage = messages[messages.length - 1]
  const appointmentCount = useAppointments().length
  const documentCount = useDocumentHistory().length
  const user = useAuthStore((state) => state.user)
  const logout = useAuthStore((state) => state.logout)
  // Appointment count and signed-in state both come from client-only persisted storage
  // (localStorage / zustand) — the server (and this component's very first client render, to
  // match it) has no way to know either, so both start "empty/signed-out" and flip once
  // hydrated. Gating this section's opacity on `mounted` turns that flip into a quick fade
  // instead of a visible pop from the wrong state to the right one.
  const mounted = useMounted()

  // The index itself resets to 0 wherever a turn actually starts (askTriageApi), alongside
  // setThinking(true) — this effect only owns the recurring subscription while thinking is
  // true, not the reset, so nothing sets state synchronously in the effect body itself.
  useEffect(() => {
    if (!thinking) return
    const interval = setInterval(() => setThinkingStatusIndex((i) => i + 1), 1400)
    return () => clearInterval(interval)
  }, [thinking])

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
    // `preventScroll` matters most on mount: this also fires on initial load (thinking starts
    // false), and a bare `.focus()` on a below-the-fold input yanks the whole page's scroll
    // position down to bring it into view, clipping the hero under the sticky navbar.
    if (!thinking) inputRef.current?.focus({ preventScroll: true })
  }, [thinking])

  // Groq, Gemini, and DeepSeek V3 each independently generate the ENTIRE next turn — question
  // or verdict — in one shot; a majority vote (see /api/cura-turn) decides which one's exact
  // wording gets shown. Unlike the old Groq-only streaming design, nothing appears until all
  // three have responded and the vote resolves, so there's no live token-by-token typing here —
  // just a "thinking" bubble until the chosen text (or verdict) arrives whole.
  async function askTriageApi(history: ChatMessage[]) {
    setThinking(true)
    setThinkingStatusIndex(0)
    const pendingId = nextId++
    setMessages((prev) => [...prev, { id: pendingId, role: "assistant", text: "" }])

    try {
      const conversation: ChatTurn[] = history.map(({ role, text }) => ({ role, text }))
      const res = await fetch("/api/cura-turn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversation }),
      })
      if (!res.ok) throw new Error(`Turn request failed with ${res.status}`)
      const { result, council, votes }: { result: TriageResult; council: CouncilResult | null; votes: TurnVote[] } = await res.json()
      logVotesToBrowserConsole(votes)

      setMessages((prev) =>
        prev.map((m) =>
          m.id === pendingId
            ? result.done
              ? { ...makeVerdictMessage(result), id: pendingId, council: council ?? undefined }
              : { ...m, text: result.headline }
            : m
        )
      )
    } catch (error) {
      console.error("[cura] request failed", error)
      setMessages((prev) =>
        prev.map((m) =>
          m.id === pendingId ? { ...m, text: "Sorry, something went wrong reaching the cura model. Please try again." } : m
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
    <PageContent
      showFooter={false}
      showChatbot={false}
      navbarTitle="Pre-visit"
      navbarActions={
        <div className={cn("flex items-center gap-2 transition-opacity duration-300", mounted ? "opacity-100" : "opacity-0")}>
          <Button asChild variant="ghost" size="sm" className="gap-1.5">
            <Link href="/appointments">
              <CalendarCheckIcon className="size-3.5" />
              My appointments
              {appointmentCount > 0 && (
                <Badge className="h-4.5 min-w-4.5 justify-center rounded-full bg-primary px-1 text-[10px] text-primary-foreground">
                  {appointmentCount}
                </Badge>
              )}
            </Link>
          </Button>
          <Button asChild variant="ghost" size="sm" className="gap-1.5">
            <Link href="/documents">
              <FileTextIcon className="size-3.5" />
              My reports
              {documentCount > 0 && (
                <Badge className="h-4.5 min-w-4.5 justify-center rounded-full bg-primary px-1 text-[10px] text-primary-foreground">
                  {documentCount}
                </Badge>
              )}
            </Link>
          </Button>
          {user ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="gap-1.5">
                  <UserIcon className="size-3.5" />
                  {user.name.split(" ")[0]}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={logout} variant="destructive">
                  <LogOutIcon className="size-3.5" />
                  Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Button asChild variant="ghost" size="sm" className="gap-1.5">
              <Link href="/login">
                <LogInIcon className="size-3.5" />
                Sign in
              </Link>
            </Button>
          )}
        </div>
      }
    >
      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 [background:radial-gradient(120%_60%_at_50%_-10%,color-mix(in_oklch,var(--primary)_7%,transparent),transparent_60%)]">
        {/* Only shown before the conversation starts — once it's underway this space goes back
            to the chat itself rather than permanently eating into a fixed-height layout. */}
        {messages.length === 1 && (
          <div className="mx-auto max-w-2xl pt-8 pb-1 text-center lg:pt-12">
            <div className="mb-4 inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-primary/5 px-3 py-1 text-xs font-medium text-primary">
              <HeartPulseIcon className="size-3.5" />
              AI-powered care navigation
            </div>
            <h1 className="text-3xl font-bold tracking-tight text-balance sm:text-4xl">
              Tell us what&apos;s wrong.{" "}
              <span className="bg-gradient-to-r from-primary to-teal-500 bg-clip-text text-transparent">
                We&apos;ll tell you what&apos;s next.
              </span>
            </h1>
            <p className="mt-3 text-sm text-balance text-muted-foreground sm:text-base">
              A quick, guided conversation about your symptoms — then a clear next step: how urgent it is, which specialist to see, and doctors nearby.
            </p>
            <div className="mt-5 flex items-start gap-2 rounded-2xl border bg-card/60 px-4 py-3 text-left text-xs text-muted-foreground shadow-sm sm:text-sm">
              <InfoIcon className="mt-0.5 size-4 shrink-0 text-primary" />
              <span>{disclaimer} If you believe this is an emergency, call 112 now.</span>
            </div>
          </div>
        )}

        <div className="grid flex-1 gap-6 py-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:py-8">
        {/* Chat column */}
        <div
          className={cn(
            "relative flex min-h-0 flex-col overflow-hidden rounded-2xl border bg-card shadow-lg shadow-primary/5 ring-1 ring-primary/5 before:absolute before:inset-x-0 before:top-0 before:z-10 before:h-1 before:bg-gradient-to-r before:from-primary before:via-primary/60 before:to-primary/20",
            messages.length === 1 ? "h-[60vh] lg:h-[calc(100vh-22rem)]" : "h-[75vh] lg:h-[calc(100vh-7rem)]"
          )}
        >
          <div className="flex shrink-0 items-center gap-3 border-b bg-gradient-to-b from-primary/[0.04] to-transparent px-4 py-3.5 sm:px-5">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary/20 to-primary/5 text-primary ring-4 ring-primary/5">
              <StethoscopeIcon className="size-5" />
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
                      <VerdictCard result={message.verdict} onRestart={handleRestart} onShare={() => handleShare(message.id)} council={message.council} />
                    ) : (
                      <div className={cn("flex items-start gap-2", message.role === "user" ? "justify-end" : "justify-start")}>
                        {message.role === "assistant" && (
                          <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                            <StethoscopeIcon className="size-4" />
                          </div>
                        )}
                        <div
                          className={cn(
                            "max-w-[82%] rounded-2xl px-3.5 py-2 text-sm shadow-sm",
                            message.role === "assistant"
                              ? "rounded-tl-sm border bg-muted/50"
                              : "rounded-tr-sm bg-gradient-to-br from-primary to-primary/85 text-primary-foreground"
                          )}
                        >
                          {message.text ? (
                            <p className={cn("whitespace-pre-line", message.role === "user" && "font-medium")}>
                              {message.role === "assistant" ? stripMarkdown(message.text) : message.text}
                            </p>
                          ) : (
                            <TypingDots statusIndex={thinkingStatusIndex} />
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

          {messages.length === 1 && (
            <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-t px-3 pt-2.5 pb-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5 rounded-full border-primary/30 text-primary hover:bg-primary/5"
                onClick={() => setBodyMapOpen(true)}
              >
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
                    inputRef.current?.focus({ preventScroll: true })
                  }}
                >
                  {prompt}
                </Button>
              ))}
            </div>
          )}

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
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Point to where it hurts"
              onClick={() => setBodyMapOpen(true)}
              disabled={inputDisabled}
              // The "Point to where it hurts" pill above (shown only pre-first-message) already
              // covers this on that screen — showing both crowds an already-tight mobile input
              // row for no reason. Once the pill's gone, this becomes the only way in, so it
              // reappears everywhere including mobile.
              className={cn(messages.length === 1 && "hidden sm:inline-flex")}
            >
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
          <UpcomingAppointmentCard />

          <Card className="border-red-500/30 bg-red-500/5 shadow-sm">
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

          <Card className="shadow-sm">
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

          <p className="px-1 text-xs text-muted-foreground">
            Your privacy matters — don&apos;t enter personally identifying details.
          </p>
        </div>
        </div>
      </div>

      <BodyMapDialog
        open={bodyMapOpen}
        onOpenChange={setBodyMapOpen}
        onSelect={(phrase) => {
          setInput((prev) => (prev ? `${prev} ${phrase}` : `${phrase} `))
          setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 120)
        }}
      />

      {report && <CuraReport result={report.result} reportedSymptoms={report.symptoms} generatedAt={new Date()} />}
    </PageContent>
  )
}
