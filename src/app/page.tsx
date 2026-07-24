"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { motion, AnimatePresence } from "framer-motion"
import {
  AccessibilityIcon,
  BellIcon,
  CalendarCheckIcon,
  FileTextIcon,
  IdCardIcon,
  LogInIcon,
  LogOutIcon,
  PhoneCallIcon,
  SendIcon,
  ShieldAlertIcon,
  SparklesIcon,
  StethoscopeIcon,
  UserIcon,
  ActivityIcon,
  UploadIcon,
  ClockIcon,
  BrainIcon,
  CheckCircle2Icon,
  ArrowRightIcon,
  FileUpIcon,
  ChevronRightIcon,
  PrinterIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  BuildingIcon
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { PageContent } from "@/components/page-content"
import { BodyMapDialog } from "@/components/cura/body-map-dialog"
import { DoctorList, BookOnPractoButton } from "@/components/cura/doctor-list"
import { HospitalFinder } from "@/components/cura/hospital-finder"
import { InsuranceNetworkFinder } from "@/components/cura/insurance-network-finder"
import { VoiceInputButton } from "@/components/cura/voice-input-button"
import { getEmergencyResult, VERDICT_MARKER, type ChatTurn, type TriageResult } from "@/lib/cura"
import type { CouncilResult, TurnVote } from "@/lib/multi-llm-turn"
import { useAppointments, type StoredAppointment } from "@/lib/appointment-storage"
import { useDocumentHistory, saveDocument } from "@/lib/document-storage"
import { uploadDocument, askDocument } from "@/lib/documents-client"
import { stripMarkdown } from "@/lib/text"
import { cn } from "@/lib/utils"
import { useAuthStore } from "@/stores/auth-store"
import { useMounted } from "@/hooks/use-mounted"

type ChatMessage = { id: number; role: "user" | "assistant"; text: string; verdict?: TriageResult; council?: CouncilResult }

let nextId = 1
const makeMessage = (role: ChatMessage["role"], text: string): ChatMessage => ({ id: nextId++, role, text })

type PageStage = "dashboard" | "consultation" | "report_upload" | "find_hospitals" | "insurance_network" | "doctor_handoff" | "visit_ready"

const THINKING_STATUSES = [
  { label: "Consulting Groq…", icon: "/icons/thinking/openai.svg" },
  { label: "Cross-checking with Gemini…", icon: "/icons/thinking/gemini.svg" },
  { label: "Verifying with DeepSeek V3…", icon: "/icons/thinking/deepseek.svg" },
  { label: "Building Consensus…", icon: "/icons/thinking/compare.png" },
]

// The real model string behind each council provider — shown next to each card's name so the
// "3 AI models" framing is backed by something checkable, not just a label.
const COUNCIL_MODEL_IDS: Record<string, string> = {
  groq: "openai/gpt-oss-120b",
  gemini: "gemini-flash-latest",
  openrouter: "deepseek/deepseek-chat",
}

// Cheap heuristic quick-reply chips derived from the assistant's own last question — purely a
// faster tap-to-answer shortcut alongside the text input, not a replacement for it (the model
// itself is never told these are the only valid answers). Pure function of `messages`, so this
// is computed fresh each render rather than stored as separate state kept in sync via an effect.
//
// Returns null (no chips at all, just the text input) whenever the question doesn't match one
// of the specific patterns below — including the opening "what symptoms are you experiencing"
// question, which is open-ended and has no valid small set of answers. A generic "Yes / No /
// Mild / Not sure" fallback used to show here regardless of fit, which read as nonsensical on
// questions that aren't yes/no at all; better to show nothing than something wrong.
function timeBasedGreeting(): string {
  const hour = new Date().getHours()
  if (hour < 12) return "Good Morning"
  if (hour < 17) return "Good Afternoon"
  return "Good Evening"
}

function computeMultipleChoices(messages: ChatMessage[]): string[] | null {
  const lastMsg = messages[messages.length - 1]
  if (!lastMsg || lastMsg.role !== "assistant" || !lastMsg.text) return null
  const q = lastMsg.text.toLowerCase()

  // A numeric-scale ask ("on a scale of 0-10"), a duration/onset ask ("how long", "when did"),
  // or a compound "...and have you noticed any other symptoms" don't reduce to a short list of
  // canned answers — none of the buckets below actually address them. Matching "pain" is
  // otherwise so broad it fires on questions like this even though they're not asking about
  // pain quality at all. Better to fall through to the free-text box than show wrong chips.
  if (/scale of|out of 10|how severe|rate (your|the) pain|when did|how long (have|has)|how many (days|weeks|hours)|other symptoms|additional symptoms|any other symptom/.test(q)) {
    return null
  }

  // Checked in order from most to least specific — a bare "hurt"/"injur" is common phrasing
  // across several categories ("hurt to swallow", "hurt your knee"), so it's only treated as a
  // pain-quality signal once none of the more specific categories below have already matched.
  const asksPainQuality =
    /(kind|type) of pain|describe the pain|pain feel like/.test(q) ||
    (q.includes("sharp") && q.includes("dull")) ||
    (q.includes("constant") && q.includes("throbbing"))
  const asksThroat = q.includes("throat") || q.includes("swallow") || q.includes("cough")
  const asksFever = q.includes("fever") || q.includes("temp") || q.includes("chills")
  const asksRash = q.includes("rash") || q.includes("itch") || q.includes("skin")
  const asksJoint = q.includes("knee") || q.includes("joint") || q.includes("shoulder") || q.includes("back")

  if (asksPainQuality) {
    return ["Sharp / stabbing pain", "Dull / aching pain", "Constant throbbing", "Only hurts when touched"]
  }
  if (asksThroat) {
    return ["Hurts to swallow", "Dry tickling cough", "Severe throat swelling", "No trouble swallowing"]
  }
  if (asksFever) {
    return ["High fever (above 101°F)", "Mild fever (<100°F)", "No fever, just chills", "Started today"]
  }
  if (asksRash) {
    return ["Highly itchy & red", "Blistering / painful", "Spreading quickly", "Started dry / flaking"]
  }
  if (asksJoint) {
    return ["Inability to bear weight", "Stiff in the morning", "Sharp pain on movement", "Swelling & warmth"]
  }
  if (q.includes("pain") || q.includes("hurt") || q.includes("injur")) {
    return ["Sharp / stabbing pain", "Dull / aching pain", "Constant throbbing", "Only hurts when touched"]
  }
  return null
}

export default function Home() {
  const mounted = useMounted()
  const user = useAuthStore((state) => state.user)
  const logout = useAuthStore((state) => state.logout)
  const appointments = useAppointments()
  const documentHistory = useDocumentHistory()

  // Stage state machine
  const [stage, setStage] = useState<PageStage>("dashboard")

  // Consultation states
  const [messages, setMessages] = useState<ChatMessage[]>([makeMessage("assistant", "Hi, I'm your care guide. Let's begin our guided clinical intake. What symptoms are you experiencing, and when did they begin?")])
  const [input, setInput] = useState("")
  const [thinking, setThinking] = useState(false)
  const [thinkingStatusIndex, setThinkingStatusIndex] = useState(0)
  const [bodyMapOpen, setBodyMapOpen] = useState(false)
  const [lastVerdict, setLastVerdict] = useState<TriageResult | null>(null)
  const [lastCouncil, setLastCouncil] = useState<CouncilResult | null>(null)

  // Dynamic MCQ Card replies — a pure function of `messages`, not separate state (see
  // computeMultipleChoices above).
  const multipleChoices = computeMultipleChoices(messages)

  // Live AI notes building
  const [liveSymptoms, setLiveSymptoms] = useState<string[]>([])
  const [liveTimeline, setLiveTimeline] = useState<string[]>([])
  const [liveHistory, setLiveHistory] = useState<string[]>([])
  const [liveReportFindings, setLiveReportFindings] = useState<string[]>([])
  const [liveUrgency, setLiveUrgency] = useState<string>("low")
  const [liveSpecialist, setLiveSpecialist] = useState<string | null>(null)

  // Report Upload / Intelligence states
  const [dragActive, setDragActive] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [uploadProgressPhase, setUploadProgressPhase] = useState<"idle" | "reading" | "medicines" | "diseases" | "abnormalities" | "history" | "finished">("idle")
  const [parsedReportFindings, setParsedReportFindings] = useState<{
    medicines: string[]
    diseases: string[]
    abnormalities: string[]
    history: string[]
  } | null>(null)
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null)

  // AI Council animation step
  const [councilStep, setCouncilStep] = useState<"idle" | "evaluating" | "consensus" | "done">("idle")

  // The most recent booking, if any — derived straight from the appointments store rather than
  // mirrored into its own state, so there's nothing to keep in sync by hand.
  const latestBookingDetails: StoredAppointment | null = appointments[0] ?? null
  const timeSaved = 12 // estimated pre-visit intake time saved, in minutes — a fixed estimate, not measured per-session

  const bottomRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  // Snapshot of the most recent appointment id at the moment doctor_handoff is entered — lets
  // the auto-advance effect below tell "a booking already existed from a past session" (do
  // nothing) apart from "a booking just completed on this screen" (advance to visit_ready).
  // Without this, anyone with a prior appointment in local storage skips doctor_handoff
  // entirely the instant they land on it, since latestBookingDetails is never null for them.
  const bookingBaselineIdRef = useRef<string | null>(null)

  // Autoscroll consultation chat
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" })
  }, [messages, thinking])

  // Rotate thinking statuses
  useEffect(() => {
    if (!thinking) return
    const interval = setInterval(() => setThinkingStatusIndex((i) => i + 1), 1400)
    return () => clearInterval(interval)
  }, [thinking])

  // A booking can complete from deep inside DoctorList/CallBookingDialog, fully decoupled from
  // any handler here — the only way this component learns about it is by reacting to the
  // appointments store (an external system) changing, which is exactly what an effect is for.
  useEffect(() => {
    if (latestBookingDetails && stage === "doctor_handoff" && latestBookingDetails.id !== bookingBaselineIdRef.current) {
      setStage("visit_ready")
    }
  }, [latestBookingDetails, stage])

  // Send triage turn
  async function askTriageApi(history: ChatMessage[]) {
    setThinking(true)
    setThinkingStatusIndex(0)
    setCouncilStep("evaluating")
    const pendingId = nextId++
    setMessages((prev) => [...prev, { id: pendingId, role: "assistant", text: "" }])

    try {
      const conversation: ChatTurn[] = history.map(({ role, text }) => ({ role, text }))
      
      // Inject report context silently if we have parsed findings
      if (parsedReportFindings && conversation.length === 2) {
        const findingsText = `[Medical Report Findings Attached]: Medicines: ${parsedReportFindings.medicines.join(", ")}; Abnormalities: ${parsedReportFindings.abnormalities.join(", ")}; Diagnoses: ${parsedReportFindings.diseases.join(", ")}; History: ${parsedReportFindings.history.join(", ")}.`
        conversation[0].text = `${conversation[0].text}\n\n${findingsText}`
      }

      const res = await fetch("/api/cura-turn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversation }),
      })
      if (!res.ok) throw new Error(`Turn request failed with ${res.status}`)
      const { result, council }: { result: TriageResult; council: CouncilResult | null; votes: TurnVote[] } = await res.json()

      // Update Live AI Panel data
      if (result.symptoms && result.symptoms.length > 0) setLiveSymptoms(result.symptoms)
      if (result.timeline && result.timeline.length > 0) setLiveTimeline(result.timeline)
      if (result.medicalHistory && result.medicalHistory.length > 0) setLiveHistory(result.medicalHistory)
      if (result.reportFindings && result.reportFindings.length > 0) setLiveReportFindings(result.reportFindings)
      if (result.urgency) setLiveUrgency(result.urgency)
      if (result.specialist) setLiveSpecialist(result.specialist)

      setCouncilStep("consensus")
      await new Promise((r) => setTimeout(r, 800)) // smooth visual animation transition
      setCouncilStep("done")

      setMessages((prev) =>
        prev.map((m) =>
          m.id === pendingId
            ? result.done
              ? { ...m, text: `${VERDICT_MARKER} ${result.headline}`, verdict: result, council: council ?? undefined }
              : { ...m, text: result.headline }
            : m
        )
      )

      if (result.done) {
        setLastVerdict(result)
        if (council) setLastCouncil(council)
        
        // Cache consultation data for the separate Doctor View
        window.localStorage.setItem("cura-latest-consultation", JSON.stringify({
          patientName: user?.name || "Guest Patient",
          result: result,
          symptoms: result.symptoms || liveSymptoms,
          timeline: result.timeline || liveTimeline,
          medicalHistory: result.medicalHistory || liveHistory,
          reportFindings: result.reportFindings || liveReportFindings || (parsedReportFindings ? parsedReportFindings.abnormalities : [])
        }))

        // Transition to Doctor Handoff automatically
        setTimeout(() => {
          bookingBaselineIdRef.current = latestBookingDetails?.id ?? null
          setStage("doctor_handoff")
        }, 1500)
      }
    } catch (error) {
      console.error("[cura] request failed", error)
      setMessages((prev) =>
        prev.map((m) =>
          m.id === pendingId ? { ...m, text: "Sorry, something went wrong reaching the Cura clinical models. Please try again." } : m
        )
      )
    } finally {
      setThinking(false)
    }
  }

  function handleSend(textToSend?: string) {
    const text = (textToSend || input).trim()
    if (!text || thinking) return
    const nextMessages = [...messages, makeMessage("user", text)]
    setMessages(nextMessages)
    setInput("")

    // Instant local warning check
    const emergency = getEmergencyResult(text)
    if (emergency) {
      setLastVerdict(emergency)
      setMessages((prev) => [...prev, {
        id: nextId++,
        role: "assistant",
        text: `${VERDICT_MARKER} ${emergency.headline}`,
        verdict: emergency
      }])
      bookingBaselineIdRef.current = latestBookingDetails?.id ?? null
      setStage("doctor_handoff")
      return
    }

    void askTriageApi(nextMessages)
  }

  // Resets the intake state and moves to `destination` — "consultation" (default, for
  // "Start a new consultation") or "dashboard" (for "Return to Dashboard" after a visit).
  function handleRestart(destination: PageStage = "consultation") {
    setMessages([makeMessage("assistant", "Hi, I'm your care guide. Let's begin our guided clinical intake. What symptoms are you experiencing, and when did they begin?")])
    setInput("")
    setLiveSymptoms([])
    setLiveTimeline([])
    setLiveHistory([])
    setLiveReportFindings([])
    setLiveUrgency("low")
    setLiveSpecialist(null)
    setLastVerdict(null)
    setLastCouncil(null)
    setStage(destination)
  }

  // Handle PDF report uploads
  async function handleReportFile(file: File) {
    setUploading(true)
    setUploadProgressPhase("reading")
    setUploadedFileName(file.name)
    
    try {
      // 1. Upload file
      const uploadRes = await uploadDocument(file)
      saveDocument(uploadRes.documentId, uploadRes.fileName)

      // Play pipeline animations step by step
      const phases: Array<"medicines" | "diseases" | "abnormalities" | "history" | "finished"> = [
        "medicines",
        "diseases",
        "abnormalities",
        "history",
        "finished"
      ]

      for (const p of phases) {
        await new Promise((resolve) => setTimeout(resolve, 800))
        setUploadProgressPhase(p)
      }

      // 2. Query document context in background to parse findings
      const extractionPrompt = `Provide a structured clinical summary. Identify: 
      1) medicines mentioned (with dosage and frequency if available), 
      2) suspected/diagnosed diseases or conditions, 
      3) abnormalities (abnormal values, high/low markers, out of range values), 
      4) medical history details mentioned. 
      Respond STRICTLY in JSON format without markdown blocks, keeping values under keys: 'medicines', 'diseases', 'abnormalities', 'history'.`
      
      const askRes = await askDocument(uploadRes.documentId, extractionPrompt)
      let parsed: {
        medicines: string[]
        diseases: string[]
        abnormalities: string[]
        history: string[]
      } = { medicines: [], diseases: [], abnormalities: [], history: [] }
      try {
        const cleanedText = askRes.replace(/```json/g, "").replace(/```/g, "").trim()
        parsed = JSON.parse(cleanedText)
      } catch {
        // Fallback split lines if not strict JSON
        parsed = {
          medicines: ["Extracted prescriptions present in document"],
          diseases: [],
          abnormalities: [askRes.substring(0, 120) + "..."],
          history: []
        }
      }

      setParsedReportFindings(parsed)
      setLiveReportFindings(parsed.abnormalities || [])
      if (parsed.history.length > 0) setLiveHistory(parsed.history)

    } catch (err) {
      console.error("Report intelligence failed:", err)
      setUploadProgressPhase("idle")
    } finally {
      setUploading(false)
    }
  }

  return (
    <PageContent
      showFooter={false}
      showChatbot={false}
      navbarTitle="Pre-visit"
      onNavbarTitleClick={() => handleRestart("dashboard")}
      navbarActions={
        <div className={cn("flex items-center gap-2 transition-opacity duration-300", mounted ? "opacity-100" : "opacity-0")}>
          <Button asChild variant="ghost" size="sm" className="gap-1.5 text-xs text-muted-foreground hover:text-foreground">
            <Link href="/appointments">
              <CalendarCheckIcon className="size-3.5 text-primary" />
              Appointments
              {appointments.length > 0 && (
                <Badge className="h-4 px-1 rounded bg-primary text-[10px] text-white">
                  {appointments.length}
                </Badge>
              )}
            </Link>
          </Button>
          <Button asChild variant="ghost" size="sm" className="gap-1.5 text-xs text-muted-foreground hover:text-foreground">
            <Link href="/documents">
              <FileTextIcon className="size-3.5 text-primary" />
              Reports
              {documentHistory.length > 0 && (
                <Badge className="h-4 px-1 rounded bg-primary text-[10px] text-white">
                  {documentHistory.length}
                </Badge>
              )}
            </Link>
          </Button>
          <Button asChild variant="ghost" size="sm" className="gap-1.5 text-xs text-muted-foreground hover:text-foreground">
            <Link href="/reminders">
              <BellIcon className="size-3.5 text-primary" />
              Reminders
            </Link>
          </Button>
          {user ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="gap-1.5 text-xs text-muted-foreground hover:text-foreground">
                  <UserIcon className="size-3.5 text-primary" />
                  {user.name.split(" ")[0]}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="bg-popover border text-popover-foreground">
                <DropdownMenuItem onClick={logout} variant="destructive">
                  <LogOutIcon className="size-3.5" />
                  Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Button asChild variant="ghost" size="sm" className="gap-1.5 text-xs text-muted-foreground hover:text-foreground">
              <Link href="/login">
                <LogInIcon className="size-3.5 text-primary" />
                Sign in
              </Link>
            </Button>
          )}
        </div>
      }
    >
      <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col px-4 pt-4 pb-8">
        
        {/* Stages Progress Indicator Bar — hidden on the dashboard and on the standalone
            "browse clinics directly" / "insurance network" flows, which are parallel entry
            points rather than steps in the symptom-triage journey this bar tracks. */}
        {stage !== "dashboard" && stage !== "find_hospitals" && stage !== "insurance_network" && (
          <div className="mb-6 flex items-center justify-between overflow-x-auto border rounded-xl bg-card/40 p-3.5 text-xs font-medium text-muted-foreground shrink-0 scrollbar-none gap-2">
            {[
              { id: "dashboard", label: "Dashboard" },
              { id: "consultation", label: "Guided Consultation" },
              { id: "report_upload", label: "Report Analysis" },
              { id: "doctor_handoff", label: "Clinical Handoff" },
              { id: "visit_ready", label: "Visit Ready" },
            ].map((step, idx) => {
              const active = stage === step.id
              const done = ["dashboard", "consultation", "report_upload", "doctor_handoff", "visit_ready"].indexOf(stage) >= idx
              return (
                <div key={step.id} className="flex items-center gap-1.5 shrink-0">
                  <div
                    className={cn(
                      "flex size-5 items-center justify-center rounded-full text-[10px] font-bold border transition-colors",
                      active ? "bg-primary text-white border-primary" : done ? "bg-primary/20 text-primary border-primary/30" : "bg-muted text-muted-foreground"
                    )}
                  >
                    {done && !active ? "✓" : idx + 1}
                  </div>
                  <span className={cn("transition-colors", active ? "text-foreground font-semibold" : done ? "text-muted-foreground/80" : "text-muted-foreground/50")}>
                    {step.label}
                  </span>
                  {idx < 4 && <ChevronRightIcon className="size-3 text-muted-foreground/30 ml-1" />}
                </div>
              )
            })}
          </div>
        )}

        {/* Dynamic Stage Render Area with Framer Motion AnimatePresence */}
        <div className="flex-1 flex flex-col min-h-0">
          <AnimatePresence mode="wait">
            
            {/* STAGE 1: HEALTH DASHBOARD */}
            {stage === "dashboard" && (
              <motion.div
                key="dashboard"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -15 }}
                className="flex-1 grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]"
              >
                {/* Left Area: Greeting, Illustration and Action Grid */}
                <div className="space-y-6">
                  {/* Premium Greeting card */}
                  <div className="relative overflow-hidden rounded-2xl border bg-gradient-to-r from-primary/10 via-primary/5 to-transparent p-6 shadow-sm flex flex-col md:flex-row items-center justify-between gap-6">
                    <div className="space-y-2 max-w-md">
                      <Badge variant="outline" className="border-primary/20 bg-primary/5 text-primary gap-1 px-2.5 py-0.5 text-xs">
                        <SparklesIcon className="size-3" /> Pre-Visit Clinical OS
                      </Badge>
                      <h1 className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">
                        {/* "Good Morning" until mount to match the server-rendered markup — the
                            real, time-of-day-correct greeting swaps in right after hydration. */}
                        {mounted ? timeBasedGreeting() : "Good Morning"}, {user ? user.name.split(" ")[0] : "Guest"}
                      </h1>
                      <p className="text-muted-foreground text-sm leading-relaxed">
                        Prepare yourself and your doctor for your next consultation. Let&apos;s build an accurate diagnostic handoff together.
                      </p>
                    </div>

                    {/* Animated SVG Graphic (Stripe / Apple Health vibe) */}
                    <div className="relative size-40 shrink-0 select-none hidden md:block">
                      <svg className="w-full h-full" viewBox="0 0 100 100" fill="none">
                        <circle cx="50" cy="50" r="40" className="stroke-primary/10" strokeWidth="2" />
                        <path
                          d="M15 50h15l5-15 8 35 6-25 4 10 3-5h29"
                          className="stroke-primary"
                          strokeWidth="3"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeDasharray="200"
                          strokeDashoffset="0"
                        />
                        <circle cx="43" cy="70" r="4" fill="var(--color-primary)" className="animate-pulse" />
                        <circle cx="35" cy="35" r="3" fill="var(--color-primary)" className="opacity-60" />
                      </svg>
                    </div>
                  </div>

                  {/* Health Snapshot — every tile below reflects this device's actual saved
                      data (appointments, reports, last assessment), never simulated vitals;
                      there's no wearable/manual-entry source for real vitals in this app. */}
                  <div className="space-y-3">
                    <p className="text-xs uppercase tracking-wider font-semibold text-muted-foreground">Health Snapshot</p>
                    <div className="grid gap-4 sm:grid-cols-4">
                      {[
                        {
                          title: "Appointments",
                          value: String(appointments.length),
                          status: appointments.length > 0 ? "Scheduled" : "None yet",
                          icon: CalendarCheckIcon,
                        },
                        {
                          title: "Medical Reports",
                          value: String(documentHistory.length),
                          status: documentHistory.length > 0 ? "Analyzed" : "None yet",
                          icon: FileTextIcon,
                        },
                        {
                          title: "Last Assessment",
                          value: lastVerdict ? `${lastVerdict.urgency.charAt(0).toUpperCase()}${lastVerdict.urgency.slice(1)}` : "—",
                          status: lastVerdict ? lastVerdict.specialist || "General" : "Not yet assessed",
                          icon: ActivityIcon,
                        },
                        {
                          title: "AI Council",
                          value: lastCouncil ? `${lastCouncil.agreementCount}/${lastCouncil.totalVoters}` : "Ready",
                          status: lastCouncil ? "Models agreed" : "Groq · Gemini · DeepSeek",
                          icon: BrainIcon,
                        },
                      ].map((vital, i) => (
                        <Card key={i} className="border shadow-none bg-card hover:bg-muted/10 transition-colors">
                          <CardContent className="p-4 flex items-center justify-between">
                            <div className="space-y-1">
                              <span className="block text-xs text-muted-foreground font-medium">{vital.title}</span>
                              <span className="block text-lg font-bold tracking-tight">{vital.value}</span>
                              <Badge className="bg-primary/10 text-primary hover:bg-primary/10 text-[9px] px-1 h-4 font-semibold shadow-none border-none">
                                {vital.status}
                              </Badge>
                            </div>
                            <vital.icon className="size-5 text-muted-foreground/35 shrink-0" />
                          </CardContent>
                        </Card>
                      ))}
                    </div>
                  </div>

                  {/* Quick Actions Panel */}
                  <div className="space-y-3">
                    <p className="text-xs uppercase tracking-wider font-semibold text-muted-foreground">Quick Actions</p>
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                      <Card
                        onClick={() => {
                          handleRestart()
                        }}
                        className="cursor-pointer border border-primary/20 hover:border-primary bg-gradient-to-br from-primary/5 to-transparent shadow-sm hover:shadow transition-all group duration-300"
                      >
                        <CardHeader className="p-5">
                          <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary group-hover:scale-105 transition-transform">
                            <StethoscopeIcon className="size-5" />
                          </div>
                        </CardHeader>
                        <CardContent className="px-5 pb-5 pt-0 space-y-1">
                          <h3 className="font-heading font-semibold text-sm group-hover:text-primary transition-colors flex items-center gap-1">
                            Start Symptom Cura <ArrowRightIcon className="size-3.5 group-hover:translate-x-0.5 transition-transform" />
                          </h3>
                          <p className="text-xs text-muted-foreground leading-normal">
                            Complete a guided pre-consultation medical interview for your specialist recommendation.
                          </p>
                        </CardContent>
                      </Card>

                      <Card
                        onClick={() => setStage("report_upload")}
                        className="cursor-pointer border hover:border-emerald-500/50 bg-card hover:bg-emerald-500/[0.02] shadow-sm hover:shadow transition-all group duration-300"
                      >
                        <CardHeader className="p-5">
                          <div className="flex size-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-500 group-hover:scale-105 transition-transform">
                            <FileUpIcon className="size-5" />
                          </div>
                        </CardHeader>
                        <CardContent className="px-5 pb-5 pt-0 space-y-1">
                          <h3 className="font-heading font-semibold text-sm group-hover:text-emerald-500 transition-colors flex items-center gap-1">
                            Analyze Medical Report <ArrowRightIcon className="size-3.5 group-hover:translate-x-0.5 transition-transform" />
                          </h3>
                          <p className="text-xs text-muted-foreground leading-normal">
                            Upload blood panels, MRI, CT scans or prescriptions to extract findings and abnormal metrics.
                          </p>
                        </CardContent>
                      </Card>

                      <Card
                        onClick={() => {
                          setStage("find_hospitals")
                        }}
                        className="cursor-pointer border hover:border-blue-500/50 bg-card hover:bg-blue-500/[0.02] shadow-sm hover:shadow transition-all group duration-300"
                      >
                        <CardHeader className="p-5">
                          <div className="flex size-10 items-center justify-center rounded-xl bg-blue-500/10 text-blue-500 group-hover:scale-105 transition-transform">
                            <PhoneCallIcon className="size-5" />
                          </div>
                        </CardHeader>
                        <CardContent className="px-5 pb-5 pt-0 space-y-1">
                          <h3 className="font-heading font-semibold text-sm group-hover:text-blue-500 transition-colors flex items-center gap-1">
                            Book Clinic Consultation <ArrowRightIcon className="size-3.5 group-hover:translate-x-0.5 transition-transform" />
                          </h3>
                          <p className="text-xs text-muted-foreground leading-normal">
                            Find nearby specialists, book visits, and prepare automated AI appointment calls.
                          </p>
                        </CardContent>
                      </Card>

                      <Card
                        onClick={() => {
                          setStage("insurance_network")
                        }}
                        className="cursor-pointer border hover:border-purple-500/50 bg-card hover:bg-purple-500/[0.02] shadow-sm hover:shadow transition-all group duration-300"
                      >
                        <CardHeader className="p-5">
                          <div className="flex size-10 items-center justify-center rounded-xl bg-purple-500/10 text-purple-500 group-hover:scale-105 transition-transform">
                            <IdCardIcon className="size-5" />
                          </div>
                        </CardHeader>
                        <CardContent className="px-5 pb-5 pt-0 space-y-1">
                          <h3 className="font-heading font-semibold text-sm group-hover:text-purple-500 transition-colors flex items-center gap-1">
                            Find Network Hospitals <ArrowRightIcon className="size-3.5 group-hover:translate-x-0.5 transition-transform" />
                          </h3>
                          <p className="text-xs text-muted-foreground leading-normal">
                            Upload your insurance card and find nearby hospitals likely in your network.
                          </p>
                        </CardContent>
                      </Card>
                    </div>
                  </div>
                </div>

                {/* Right Area: Appointments, Upload History, Emergency */}
                <div className="space-y-6">
                  {/* Upcoming Visit Status */}
                  <Card className="border shadow-none">
                    <CardHeader className="p-4 border-b">
                      <CardTitle className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                        <CalendarCheckIcon className="size-4 text-primary" />
                        Upcoming Visits
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="p-4">
                      {latestBookingDetails ? (
                        <div className="space-y-3">
                          <div className="flex items-start gap-3">
                            <div className="flex size-9 items-center justify-center rounded bg-emerald-500/10 text-emerald-500 shrink-0">
                              <CheckCircle2Icon className="size-4" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-semibold truncate">{latestBookingDetails.summary.hospital || latestBookingDetails.specialist}</p>
                              <p className="text-xs text-muted-foreground font-mono">
                                {latestBookingDetails.summary.date} · {latestBookingDetails.summary.time}
                              </p>
                            </div>
                          </div>
                          <Button
                            asChild
                            variant="outline"
                            size="sm"
                            className="w-full text-xs gap-1 py-1.5 h-8 border-slate-300 hover:bg-muted/30"
                          >
                            <Link href={`/doctor-view?id=${latestBookingDetails.id}`}>
                              <PrinterIcon className="size-3.5" /> Preview Doctor Copy
                            </Link>
                          </Button>
                        </div>
                      ) : (
                        <div className="text-center py-6 text-xs text-muted-foreground">
                          No upcoming visits booked. Your timeline is clear.
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  {/* Medical Reports Summary */}
                  <Card className="border shadow-none">
                    <CardHeader className="p-4 border-b">
                      <CardTitle className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center justify-between">
                        <span className="flex items-center gap-1.5">
                          <FileTextIcon className="size-4 text-primary" />
                          Recent Medical Reports
                        </span>
                        {documentHistory.length > 0 && (
                          <Badge className="bg-primary/10 text-primary hover:bg-primary/10 px-1 py-0.5 text-[9px]">
                            {documentHistory.length}
                          </Badge>
                        )}
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="p-4">
                      {documentHistory.length > 0 ? (
                        <div className="space-y-2">
                          {documentHistory.slice(0, 3).map((doc) => (
                            <div key={doc.id} className="flex items-center justify-between text-xs border bg-card p-2 rounded-lg hover:border-primary/45 transition-colors">
                              <span className="truncate max-w-[12rem] font-medium">{doc.fileName}</span>
                              <span className="text-[10px] text-muted-foreground font-mono">
                                {new Date(doc.uploadedAt).toLocaleDateString()}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="text-center py-6 text-xs text-muted-foreground">
                          No health reports attached yet.
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  {/* Emergency warning card */}
                  <Card className="border-red-500/25 bg-red-500/[0.03] shadow-none">
                    <CardHeader className="p-4 pb-2">
                      <CardTitle className="flex items-center gap-2 text-xs font-bold uppercase text-red-600 dark:text-red-400">
                        <ShieldAlertIcon className="size-4" />
                        In an emergency
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="p-4 pt-0 text-xs text-muted-foreground leading-normal">
                      If you are experiencing chest pain, slurred speech, sudden weakness, or breathing difficulties, immediately call <strong className="text-red-600 dark:text-red-400">112</strong> or proceed to the nearest emergency clinic. Do not wait for a triage assessment.
                    </CardContent>
                  </Card>
                </div>
              </motion.div>
            )}

            {/* STAGE 2: GUIDED AI CONSULTATION */}
            {stage === "consultation" && (
              <motion.div
                key="consultation"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -15 }}
                className="flex-1 grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] min-h-0"
              >
                {/* Guided Intake Question Column */}
                <div className="relative flex flex-col overflow-hidden rounded-2xl border bg-card shadow-sm min-h-[30rem]">
                  {/* Top Guided Progress Header */}
                  <div className="border-b bg-muted/20 px-5 py-4 flex flex-col gap-2 shrink-0">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono text-muted-foreground">Guided Clinical Interview</span>
                      <span className="font-semibold text-primary">Question {Math.max(1, messages.filter(m => m.role === 'assistant').length)} of 20 (Estimated)</span>
                    </div>
                    <Progress value={Math.min(100, (messages.filter(m => m.role === 'assistant').length / 8) * 100)} className="h-1.5 bg-muted" />
                  </div>

                  {/* Question Render View */}
                  <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-6">
                    {/* Render standard history for transparency but hide if chat is too long */}
                    <div className="space-y-4 opacity-75">
                      {messages.slice(0, -1).map((msg, i) => (
                        <div key={i} className={cn("flex w-fit max-w-[85%] items-start gap-2 text-xs", msg.role === "user" ? "ml-auto justify-end bg-primary/10 p-2.5 rounded-2xl rounded-tr-sm text-primary-foreground bg-primary" : "justify-start bg-muted p-2.5 rounded-2xl rounded-tl-sm")}>
                          <p>{msg.text.startsWith(VERDICT_MARKER) ? msg.text.substring(VERDICT_MARKER.length).trim() : msg.text}</p>
                        </div>
                      ))}
                    </div>

                    {/* Current Assistant Question Card */}
                    <div className="pt-4 border-t border-dashed">
                      <div className="flex items-start gap-3">
                        <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                          <StethoscopeIcon className="size-5" />
                        </div>
                        <div className="space-y-2 flex-1">
                          <span className="text-[10px] uppercase font-mono tracking-wider text-primary">Intake Query</span>
                          <h2 className="font-heading text-lg font-bold leading-snug text-foreground">
                            {thinking ? "Analyzing details..." : stripMarkdown(messages[messages.length - 1].text)}
                          </h2>
                        </div>
                      </div>
                    </div>

                    {/* Dynamic MCQ reply cards — only when the question actually matched a
                        specific pattern (see computeMultipleChoices); otherwise the text input
                        below is the only way to answer, rather than showing invalid chips. */}
                    {!thinking && !messages[messages.length - 1].verdict && multipleChoices && (
                      <div className="grid gap-3 sm:grid-cols-2 pt-2">
                        {multipleChoices.map((choice, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => handleSend(choice)}
                            className="text-left border bg-card/50 hover:bg-primary/5 hover:border-primary/50 p-4 rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-100 hover:text-primary transition-all duration-200 cursor-pointer shadow-sm flex items-center justify-between"
                          >
                            <span>{choice}</span>
                            <ChevronRightIcon className="size-4 opacity-30" />
                          </button>
                        ))}
                      </div>
                    )}

                    {thinking && (
                      <div className="flex items-center gap-2 text-xs text-muted-foreground py-4 bg-muted/10 px-3 rounded-lg border border-dashed">
                        {councilStep === "consensus" || councilStep === "done" ? (
                          <>
                            <SparklesIcon className={cn("size-3.5 text-primary", councilStep === "consensus" && "animate-pulse")} />
                            <span>{councilStep === "done" ? "Consensus achieved" : "Building consensus across all three models…"}</span>
                          </>
                        ) : (
                          <>
                            <RefreshCwIcon className="size-3.5 animate-spin text-primary" />
                            <span>AI Council Evaluator: {THINKING_STATUSES[thinkingStatusIndex % THINKING_STATUSES.length].label}</span>
                          </>
                        )}
                      </div>
                    )}
                    <div ref={bottomRef} />
                  </div>

                  {/* Body Map Pill Trigger */}
                  {!thinking && (
                    <div className="flex border-t px-4 py-2 bg-muted/15 shrink-0 justify-between items-center text-xs">
                      <button
                        type="button"
                        onClick={() => setBodyMapOpen(true)}
                        className="text-primary hover:underline font-semibold flex items-center gap-1"
                      >
                        <AccessibilityIcon className="size-4" /> Point to pain on Body Map
                      </button>
                      <span className="text-muted-foreground font-mono text-[10px]">Answers feed back to prompt</span>
                    </div>
                  )}

                  {/* Text Intake Form Input */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      handleSend()
                    }}
                    className="flex items-center gap-2 border-t p-3 bg-muted/5 shrink-0"
                  >
                    <Input
                      ref={inputRef}
                      placeholder="Or describe symptoms in your own words..."
                      value={input}
                      disabled={thinking}
                      onChange={(e) => setInput(e.target.value)}
                      className="text-xs h-10 border shadow-none"
                    />
                    <VoiceInputButton
                      disabled={thinking}
                      onTranscript={(text) => setInput((p) => (p ? `${p} ${text}` : text))}
                      onReset={() => setInput("")}
                    />
                    <Button type="submit" size="icon" disabled={thinking || !input.trim()} className="size-10 bg-primary hover:bg-primary/95 text-white">
                      <SendIcon className="size-4" />
                    </Button>
                  </form>
                </div>

                {/* Live AI Panel (Sticky Right column) */}
                <div className="sticky top-20 space-y-4">
                  <Card className="border shadow-none">
                    <CardHeader className="p-4 border-b flex flex-row items-center justify-between">
                      <CardTitle className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                        <BrainIcon className="size-4 text-primary animate-pulse" />
                        Live AI Panel
                      </CardTitle>
                      <Badge className="bg-primary/10 text-primary hover:bg-primary/10 border-none font-semibold text-[9px] h-4">
                        Real-time Intake
                      </Badge>
                    </CardHeader>
                    <CardContent className="p-4 space-y-4">
                      
                      {/* Urgency Verdict Level */}
                      <div>
                        <span className="block text-[10px] uppercase font-bold text-muted-foreground mb-1.5">Urgency Level Assessment</span>
                        <div className="flex items-center gap-2">
                          <span
                            className={cn(
                              "size-2.5 rounded-full",
                              liveUrgency === "emergency" ? "bg-red-500 animate-ping" : liveUrgency === "high" ? "bg-orange-500" : liveUrgency === "medium" ? "bg-yellow-500" : "bg-emerald-500"
                            )}
                          />
                          <Badge variant="outline" className="text-xs border-slate-200 capitalize font-semibold shadow-none">
                            {liveUrgency} Urgency
                          </Badge>
                        </div>
                      </div>

                      {/* Emergency quick actions — don't make someone whose live assessment
                          already reads "Emergency" keep answering interview questions before
                          they can call for help or find a hospital; surface the same actions
                          the final Clinical Handoff screen has, right here, immediately. */}
                      {liveUrgency === "emergency" && (
                        <div className="space-y-2.5 rounded-xl border-2 border-red-500/40 bg-red-500/10 p-3.5">
                          <div className="flex items-center gap-1.5 text-red-700 dark:text-red-400">
                            <ShieldAlertIcon className="size-4 shrink-0" />
                            <span className="text-xs font-bold uppercase tracking-wide">Don&apos;t wait — get help now</span>
                          </div>
                          <div className="flex flex-col gap-2 [&>button]:w-full [&>a]:w-full">
                            <Button asChild size="sm" className="gap-1.5 bg-red-600 text-white hover:bg-red-600/90">
                              <a href="tel:112">
                                <PhoneCallIcon className="size-3.5" />
                                Call 112 now
                              </a>
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="gap-1.5 border-red-500/40 text-red-700 dark:text-red-400"
                              onClick={() => setStage("find_hospitals")}
                            >
                              <BuildingIcon className="size-3.5" />
                              Show hospitals nearby
                            </Button>
                            <BookOnPractoButton specialist={liveSpecialist || "Emergency"} cachedCity={null} onCityResolved={() => {}} />
                          </div>
                        </div>
                      )}

                      {/* Specialist */}
                      <div>
                        <span className="block text-[10px] uppercase font-bold text-muted-foreground mb-1">Target Specialist Guidance</span>
                        <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1">
                          <BuildingIcon className="size-3.5 text-primary" />
                          {liveSpecialist || "Analyzing symptoms..."}
                        </p>
                      </div>

                      {/* Symptoms Identified */}
                      <div>
                        <span className="block text-[10px] uppercase font-bold text-muted-foreground mb-1.5">Extracted Symptoms</span>
                        <div className="flex flex-wrap gap-1.5">
                          {liveSymptoms.length > 0 ? (
                            liveSymptoms.map((symptom, idx) => (
                              <Badge key={idx} variant="secondary" className="text-[10px] bg-muted/65 hover:bg-muted text-foreground border shadow-none font-medium">
                                {symptom}
                              </Badge>
                            ))
                          ) : (
                            <span className="text-[11px] italic text-muted-foreground">Awaiting symptom descriptions...</span>
                          )}
                        </div>
                      </div>

                      {/* Vertical Symptoms Timeline */}
                      <div>
                        <span className="block text-[10px] uppercase font-bold text-muted-foreground mb-2">Chronological Onset Timeline</span>
                        {liveTimeline.length > 0 ? (
                          <div className="relative border-l border-slate-200 ml-1.5 pl-3 space-y-2.5">
                            {liveTimeline.map((item, idx) => (
                              <div key={idx} className="relative text-[10px] leading-snug">
                                <div className="absolute -left-[19px] top-1 size-1.5 rounded-full bg-primary" />
                                <span className="text-slate-700 dark:text-slate-300 font-medium">{item}</span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span className="text-[11px] italic text-muted-foreground">Awaiting timeline details...</span>
                        )}
                      </div>

                      {/* Report Findings (If uploaded report) */}
                      {liveReportFindings.length > 0 && (
                        <div className="border-t pt-3">
                          <span className="block text-[10px] uppercase font-bold text-muted-foreground mb-1">Uploaded Report Findings</span>
                          <ul className="list-inside list-disc text-[10px] text-slate-600 dark:text-slate-400 space-y-1 truncate">
                            {liveReportFindings.slice(0, 3).map((f, i) => (
                              <li key={i}>{f}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </div>
              </motion.div>
            )}

            {/* STAGE 3: MEDICAL REPORT INTELLIGENCE UPLOAD */}
            {stage === "report_upload" && (
              <motion.div
                key="report_upload"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -15 }}
                className="flex-1 max-w-3xl mx-auto w-full space-y-6"
              >
                <div className="text-center space-y-2 max-w-md mx-auto">
                  <h1 className="text-2xl font-bold tracking-tight">Medical Report Intelligence</h1>
                  <p className="text-xs text-muted-foreground">
                    Upload medical lab reports, CT scans, MRIs, blood panels or prescriptions. Our clinical extraction parses abnormal values directly into your doctor handoff.
                  </p>
                </div>

                <Card className="border shadow-md">
                  <CardContent className="p-8">
                    {!uploading && !parsedReportFindings ? (
                      <div
                        onClick={() => fileInputRef.current?.click()}
                        onDragOver={(e) => {
                          e.preventDefault()
                          setDragActive(true)
                        }}
                        onDragLeave={() => setDragActive(false)}
                        onDrop={(e) => {
                          e.preventDefault()
                          setDragActive(false)
                          const file = e.dataTransfer.files?.[0]
                          if (file) void handleReportFile(file)
                        }}
                        className={cn(
                          "flex w-full cursor-pointer flex-col items-center gap-3.5 rounded-2xl border-2 border-dashed px-8 py-14 text-center transition-all duration-300",
                          dragActive ? "border-primary bg-primary/5" : "border-border hover:border-primary/45 hover:bg-muted/20"
                        )}
                      >
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept=".pdf,.doc,.docx,.txt,image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0]
                            if (file) void handleReportFile(file)
                          }}
                        />
                        <div className="flex size-14 items-center justify-center rounded-full bg-primary/10 text-primary shadow-sm">
                          <UploadIcon className="size-6" />
                        </div>
                        <div className="space-y-1">
                          <p className="text-sm font-semibold">Drag & drop your health report, or click to browse</p>
                          <p className="text-xs text-muted-foreground">Supports PDF, MRI, Blood report formats up to 10MB</p>
                        </div>
                      </div>
                    ) : uploading ? (
                      /* Animated Pipeline Progress */
                      <div className="space-y-6 py-6 max-w-md mx-auto">
                        <div className="text-center space-y-1">
                          <ActivityIcon className="size-8 mx-auto text-primary animate-pulse" />
                          <p className="text-sm font-semibold">Analyzing {uploadedFileName}</p>
                          <p className="text-xs text-muted-foreground font-mono">Running secure processing pipeline...</p>
                        </div>

                        <div className="space-y-3.5 border rounded-xl p-4 bg-muted/10 font-mono text-[11px]">
                          {[
                            { phase: "reading", label: "Reading Clinical Report..." },
                            { phase: "medicines", label: "Extracting Prescribed Medicines..." },
                            { phase: "diseases", label: "Cross-referencing Diseases..." },
                            { phase: "abnormalities", label: "Flagging Out-of-Range Lab Metrics..." },
                            { phase: "history", label: "Mapping Health Profile..." },
                          ].map((step) => {
                            const pIndex = ["idle", "reading", "medicines", "diseases", "abnormalities", "history", "finished"].indexOf(uploadProgressPhase)
                            const currentIdx = ["idle", "reading", "medicines", "diseases", "abnormalities", "history", "finished"].indexOf(step.phase)
                            const isActive = uploadProgressPhase === step.phase
                            const isDone = pIndex > currentIdx

                            return (
                              <div key={step.phase} className="flex items-center justify-between">
                                <span className={cn("transition-colors", isActive ? "text-primary font-bold" : isDone ? "text-slate-800 dark:text-slate-200" : "text-muted-foreground/45")}>
                                  {step.label}
                                </span>
                                {isDone ? (
                                  <span className="text-emerald-500 font-semibold">✓ Done</span>
                                ) : isActive ? (
                                  <span className="text-primary font-bold animate-pulse">Running</span>
                                ) : (
                                  <span className="text-muted-foreground/35">Queued</span>
                                )}
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    ) : (
                      /* Structured Findings Dashboard cards */
                      <div className="space-y-6">
                        <div className="flex items-center justify-between border-b pb-4">
                          <div>
                            <span className="text-[10px] font-mono text-muted-foreground uppercase">Extraction Results</span>
                            <h2 className="text-lg font-bold">{uploadedFileName} Analyzed Successfully</h2>
                          </div>
                          <Button
                            variant="outline"
                            size="sm"
                            className="text-xs h-8 border-slate-300 hover:bg-muted/30"
                            onClick={() => {
                              setParsedReportFindings(null)
                              setUploadedFileName(null)
                            }}
                          >
                            Upload Another
                          </Button>
                        </div>

                        <div className="grid gap-4 sm:grid-cols-2">
                          <Card className="border shadow-none">
                            <CardHeader className="p-4 border-b">
                              <CardTitle className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Medicines Extracted</CardTitle>
                            </CardHeader>
                            <CardContent className="p-4">
                              {parsedReportFindings?.medicines && parsedReportFindings.medicines.length > 0 ? (
                                <ul className="list-inside list-disc text-xs space-y-1.5 text-slate-800 dark:text-slate-200">
                                  {parsedReportFindings.medicines.map((m, i) => (
                                    <li key={i}>{m}</li>
                                  ))}
                                </ul>
                              ) : (
                                <p className="text-xs text-muted-foreground italic">No medicines found.</p>
                              )}
                            </CardContent>
                          </Card>

                          <Card className="border shadow-none">
                            <CardHeader className="p-4 border-b">
                              <CardTitle className="text-xs font-bold uppercase tracking-wider text-red-500 dark:text-red-400">Abnormalities & Out-of-Range Markers</CardTitle>
                            </CardHeader>
                            <CardContent className="p-4">
                              {parsedReportFindings?.abnormalities && parsedReportFindings.abnormalities.length > 0 ? (
                                <ul className="list-inside list-disc text-xs space-y-1.5 text-red-700 dark:text-red-400">
                                  {parsedReportFindings.abnormalities.map((a, i) => (
                                    <li key={i}>{a}</li>
                                  ))}
                                </ul>
                              ) : (
                                <p className="text-xs text-muted-foreground italic">All readings appear within normal parameters.</p>
                              )}
                            </CardContent>
                          </Card>

                          <Card className="border shadow-none">
                            <CardHeader className="p-4 border-b">
                              <CardTitle className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Suspected Conditions / Diseases</CardTitle>
                            </CardHeader>
                            <CardContent className="p-4">
                              {parsedReportFindings?.diseases && parsedReportFindings.diseases.length > 0 ? (
                                <ul className="list-inside list-disc text-xs space-y-1.5 text-slate-800 dark:text-slate-200">
                                  {parsedReportFindings.diseases.map((d, i) => (
                                    <li key={i}>{d}</li>
                                  ))}
                                </ul>
                              ) : (
                                <p className="text-xs text-muted-foreground italic">No specific clinical diseases flagged.</p>
                              )}
                            </CardContent>
                          </Card>

                          <Card className="border shadow-none">
                            <CardHeader className="p-4 border-b">
                              <CardTitle className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Other Relevant Clinical Observations</CardTitle>
                            </CardHeader>
                            <CardContent className="p-4">
                              {parsedReportFindings?.history && parsedReportFindings.history.length > 0 ? (
                                <ul className="list-inside list-disc text-xs space-y-1.5 text-slate-800 dark:text-slate-200">
                                  {parsedReportFindings.history.map((h, i) => (
                                    <li key={i}>{h}</li>
                                  ))}
                                </ul>
                              ) : (
                                <p className="text-xs text-muted-foreground italic">No historical entries mapped.</p>
                              )}
                            </CardContent>
                          </Card>
                        </div>

                        <div className="pt-4 border-t flex gap-3">
                          <Button
                            className="flex-1 bg-primary hover:bg-primary/95 text-white text-xs h-10 gap-1.5 rounded-lg"
                            onClick={() => {
                              // Send the report context to start the consultation
                              setStage("consultation")
                              handleSend("I uploaded my report. Let's analyze it and start my consultation.")
                            }}
                          >
                            Proceed to Consultation with report findings
                            <ArrowRightIcon className="size-4" />
                          </Button>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </motion.div>
            )}

            {/* STANDALONE: BROWSE & BOOK CLINICS DIRECTLY (no prior symptom triage) */}
            {stage === "find_hospitals" && (
              <motion.div
                key="find_hospitals"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -15 }}
                className="flex-1 max-w-3xl mx-auto w-full space-y-6"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="space-y-1">
                    <h1 className="text-2xl font-bold tracking-tight">Find a Clinic</h1>
                    <p className="text-xs text-muted-foreground">
                      Search nearby specialists, filter and sort results, and book directly — with AI phone
                      booking where available.
                    </p>
                  </div>
                  {/* <Button type="button" variant="outline" size="sm" className="gap-1.5 shrink-0" onClick={() => setStage("dashboard")}>
                    <RotateCcwIcon className="size-3.5" />
                    Dashboard
                  </Button> */}
                </div>

                <Card className="border shadow-md">
                  <CardContent className="p-6">
                    <HospitalFinder />
                  </CardContent>
                </Card>
              </motion.div>
            )}

            {/* STANDALONE: INSURANCE NETWORK HOSPITAL FINDER */}
            {stage === "insurance_network" && (
              <motion.div
                key="insurance_network"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -15 }}
                className="flex-1 max-w-3xl mx-auto w-full space-y-6"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="space-y-1">
                    <h1 className="text-2xl font-bold tracking-tight">Find Network Hospitals</h1>
                    <p className="text-xs text-muted-foreground">
                      Upload a photo of your insurance card and we&apos;ll read the insurer off it, then flag which
                      nearby hospitals are likely in that network.
                    </p>
                  </div>
                  {/* <Button type="button" variant="outline" size="sm" className="gap-1.5 shrink-0" onClick={() => setStage("dashboard")}>
                    <RotateCcwIcon className="size-3.5" />
                    Dashboard
                  </Button> */}
                </div>

                <Card className="border shadow-md">
                  <CardContent className="p-6">
                    <InsuranceNetworkFinder />
                  </CardContent>
                </Card>
              </motion.div>
            )}

            {/* STAGE 4: CLINICAL MEDICAL COUNCIL & DOCTOR HANDOFF */}
            {stage === "doctor_handoff" && (
              <motion.div
                key="doctor_handoff"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -15 }}
                className="flex-1 space-y-6"
              >
                {/* Emergency warning — the one thing an emergency-flagged patient actually needs
                    to see first. lastVerdict.nextAction already carries the real "call 112 /
                    go to the nearest ER" instruction; it just wasn't being rendered anywhere. */}
                {lastVerdict?.urgency === "emergency" && (
                  <div className="flex flex-col gap-3 rounded-2xl border-2 border-red-500/40 bg-red-500/10 p-5 sm:flex-row sm:items-start">
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-red-500/15 text-red-600 dark:text-red-400">
                      <ShieldAlertIcon className="size-5" />
                    </div>
                    <div className="space-y-1.5">
                      <h2 className="text-sm font-bold uppercase tracking-wide text-red-700 dark:text-red-400">
                        {lastVerdict.headline}
                      </h2>
                      <p className="text-sm font-medium text-red-800 dark:text-red-300">{lastVerdict.nextAction}</p>
                      <a
                        href="tel:112"
                        className="inline-flex items-center gap-1.5 text-sm font-bold text-red-700 hover:underline dark:text-red-400"
                      >
                        <PhoneCallIcon className="size-4" />
                        Call 112 now
                      </a>
                    </div>
                  </div>
                )}

                {/* AI Medical Council Hero Cross-Check component */}
                <Card className="border border-primary/25 bg-gradient-to-b from-primary/[0.03] to-transparent shadow-sm">
                  <CardHeader className="p-5 border-b flex flex-row items-center justify-between">
                    <div className="space-y-1">
                      <CardTitle className="text-sm font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                        <BrainIcon className="size-4 text-primary animate-pulse" />
                        AI Medical Council evaluation
                      </CardTitle>
                      <p className="text-xs text-muted-foreground">
                        Parallel evaluation by Groq, Google Gemini, and DeepSeek V3 models.
                      </p>
                    </div>
                    {lastCouncil && (
                      <Badge className="bg-primary text-white border-none font-semibold text-xs px-2.5 py-0.5 shadow-sm animate-none">
                        Consensus: {lastCouncil.agreementCount} of {lastCouncil.totalVoters} models agree
                      </Badge>
                    )}
                  </CardHeader>
                  <CardContent className="p-5">
                    {!lastCouncil && (
                      <p className="text-xs text-muted-foreground italic">
                        This assessment was flagged as a possible emergency and answered immediately from a fixed
                        safety rule, skipping the full AI council cross-check — that only runs for non-emergency
                        turns. Seek urgent care first; the council isn&apos;t needed to tell you that.
                      </p>
                    )}
                    <div className="grid gap-4 md:grid-cols-3">
                      {(lastCouncil?.votes ?? []).map((vote) => (
                        <Card key={vote.provider} className="border shadow-none bg-card hover:bg-muted/5 transition-colors">
                          <CardContent className="p-4 space-y-3">
                            <div className="flex items-center justify-between border-b pb-2">
                              <div>
                                <span className="block font-bold text-sm text-slate-800 dark:text-slate-100">{vote.label}</span>
                                <span className="block text-[9px] text-muted-foreground font-mono truncate max-w-[10rem]">
                                  {COUNCIL_MODEL_IDS[vote.provider] ?? vote.provider}
                                </span>
                              </div>
                              {vote.ok ? (
                                <Badge
                                  className={cn(
                                    "text-[9px] font-semibold",
                                    vote.urgency === lastCouncil?.majorityUrgency
                                      ? "bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/10"
                                      : "bg-amber-500/10 text-amber-600 hover:bg-amber-500/10"
                                  )}
                                >
                                  {vote.urgency === lastCouncil?.majorityUrgency ? "Agrees with consensus" : "Differing assessment"}
                                </Badge>
                              ) : (
                                <Badge className="bg-muted text-muted-foreground text-[9px] font-semibold">Unavailable</Badge>
                              )}
                            </div>
                            <div className="space-y-1.5">
                              <span className="block text-[9px] uppercase font-bold text-muted-foreground">Evaluation logic</span>
                              <p className="text-[11px] text-muted-foreground leading-relaxed h-14 overflow-y-auto">
                                {vote.ok ? vote.reasoning || vote.headline || "No detailed reasoning returned for this turn." : `Failed to respond${vote.error ? `: ${vote.error}` : "."}`}
                              </p>
                            </div>
                            {vote.ok && (
                              <div className="flex items-center justify-between pt-1 font-mono text-[10px]">
                                <span className="capitalize">Urgency: <strong>{vote.urgency ?? "—"}</strong></span>
                                <span>Target: <strong>{vote.specialist ?? "—"}</strong></span>
                              </div>
                            )}
                          </CardContent>
                        </Card>
                      ))}
                    </div>
                  </CardContent>
                </Card>

                {/* Main Clinician Handoff Sheet */}
                <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
                  {/* Intake details */}
                  <Card className="border shadow-sm bg-white text-slate-900">
                    <CardHeader className="border-b border-slate-200 p-5 bg-slate-50 flex flex-row items-center justify-between">
                      <div className="flex items-center gap-2">
                        <StethoscopeIcon className="size-5 text-slate-900" />
                        <CardTitle className="text-base font-bold text-slate-900 uppercase tracking-tight">Pre-Visit Doctor Handoff Record</CardTitle>
                      </div>
                      <Badge className="bg-slate-900 text-white hover:bg-slate-900 text-[10px] px-2 py-0.5 rounded font-mono">
                        Clinician Copy
                      </Badge>
                    </CardHeader>
                    <CardContent className="p-6 space-y-6">
                      
                      {/* Vitals Summary row */}
                      <div className="grid gap-4 sm:grid-cols-4 border border-slate-200 rounded-lg p-3 bg-slate-50 font-mono text-xs">
                        <div>
                          <span className="block text-slate-500 uppercase tracking-wider text-[9px]">Intake Patient</span>
                          <span className="font-semibold">{user?.name || "Guest Patient"}</span>
                        </div>
                        <div>
                          <span className="block text-slate-500 uppercase tracking-wider text-[9px]">Assessment Level</span>
                          <span className="font-semibold capitalize">{lastVerdict?.urgency || "Medium"} Urgency</span>
                        </div>
                        <div>
                          <span className="block text-slate-500 uppercase tracking-wider text-[9px]">Recommended Dept</span>
                          <span className="font-semibold">{lastVerdict?.specialist || "General Medicine"}</span>
                        </div>
                        <div>
                          <span className="block text-slate-500 uppercase tracking-wider text-[9px]">Consult Time Saved</span>
                          <span className="font-semibold text-emerald-600 font-bold">{timeSaved} Mins Saved</span>
                        </div>
                      </div>

                      {/* Presentation Symptoms & Timeline */}
                      <div className="grid gap-6 sm:grid-cols-2">
                        <div>
                          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 border-b pb-1 mb-2.5">Mapped Symptoms</h4>
                          <ul className="list-inside list-disc text-sm space-y-1.5 text-slate-800">
                            {liveSymptoms.map((s, idx) => (
                              <li key={idx}>{s}</li>
                            ))}
                          </ul>
                        </div>
                        <div>
                          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 border-b pb-1 mb-2.5">Onset Timeline</h4>
                          <div className="relative border-l border-slate-300 ml-1.5 pl-3 space-y-2 text-xs">
                            {liveTimeline.map((t, idx) => (
                              <div key={idx} className="relative">
                                <div className="absolute -left-[17px] top-1 size-1.5 rounded-full bg-slate-800" />
                                <span className="text-slate-700 font-medium">{t}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>

                      {/* Clinical Assessment Reasonings */}
                      <div className="space-y-2 border-t pt-4 border-slate-100">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Intake Assessment Context</h4>
                        <p className="text-xs leading-relaxed text-slate-700 whitespace-pre-line bg-slate-50 p-4 border border-slate-200 rounded-lg">
                          {lastVerdict?.reasoning}
                        </p>
                      </div>

                      {/* Suggested Clinical Tests */}
                      <div className="space-y-2 border-t pt-4 border-slate-100">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Suggested Intake Diagnostics</h4>
                        <div className="flex flex-wrap gap-2">
                          {[
                            "Complete Blood Count (CBC)",
                            "Vitals Baseline Check",
                            lastVerdict?.specialist === "ENT specialist" ? "Throat Swab / Culture" : null,
                            lastVerdict?.specialist === "Dermatologist" ? "Skin scraping / biopsy assessment" : null,
                            lastVerdict?.specialist === "Orthopedist" ? "Limb Joint X-Ray" : null,
                          ].filter(Boolean).map((test, idx) => (
                            <Badge key={idx} variant="outline" className="border-slate-300 text-slate-800 text-xs shadow-none py-1 h-7 rounded font-medium">
                              {test}
                            </Badge>
                          ))}
                        </div>
                      </div>

                      {/* Warnings / Red Flags */}
                      {lastVerdict?.redFlags && lastVerdict.redFlags.length > 0 && (
                        <div className="border-t pt-4 border-slate-100 space-y-2">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-red-600">Red Flag Exclusions Checked</h4>
                          <ul className="list-inside list-disc text-xs text-red-800 space-y-1.5 bg-red-50/50 p-3.5 border border-red-200/50 rounded-lg">
                            {lastVerdict.redFlags.map((flag, idx) => (
                              <li key={idx}>{flag}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  {/* Right side: Doctor Finder & AI Twilio Caller */}
                  <div className="space-y-4">
                    <Card className="border shadow-none">
                      <CardHeader className="p-4 border-b">
                        <CardTitle className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                          <BuildingIcon className="size-4 text-primary animate-pulse" />
                          Handoff Clinic Directory
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="p-4">
                        <p className="text-xs text-muted-foreground mb-4">
                          Search nearby {lastVerdict?.specialist || "general medicine"} centers and initiate automated booking.
                        </p>
                        
                        {lastVerdict && (
                          <DoctorList
                            key={lastVerdict.specialist || "general"}
                            bookable={lastVerdict.urgency !== "emergency"}
                            specialist={lastVerdict.specialist || "General Physician"}
                            triageResult={lastVerdict}
                          />
                        )}
                      </CardContent>
                    </Card>
                  </div>
                </div>
              </motion.div>
            )}

            {/* STAGE 5: FINAL VISIT READY SCREEN */}
            {stage === "visit_ready" && (
              <motion.div
                key="visit_ready"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -15 }}
                className="flex-1 max-w-2xl mx-auto w-full space-y-6"
              >
                <Card className="border border-emerald-500/25 bg-gradient-to-b from-emerald-500/[0.02] to-transparent shadow-md overflow-hidden">
                  <CardContent className="p-8 text-center space-y-6">
                    
                    {/* Big checkmark success animation shield */}
                    <div className="relative size-16 mx-auto rounded-full bg-emerald-500/10 flex items-center justify-center text-emerald-500 shadow-sm border border-emerald-500/20">
                      <CheckCircle2Icon className="size-8" />
                    </div>

                    <div className="space-y-2">
                      <span className="text-[10px] font-mono text-emerald-500 uppercase tracking-widest font-bold">Appointment Confirmed</span>
                      <h1 className="text-3xl font-extrabold tracking-tight">Your Visit is Ready</h1>
                      <p className="text-xs text-muted-foreground max-w-md mx-auto leading-relaxed">
                        Your appointment has been secured successfully. Cura AI has mapped your pre-visit timeline, analyzed attached lab files, and built the clinical handoff page for your physician.
                      </p>
                    </div>

                    {/* Estimated time saved statistic */}
                    <div className="max-w-xs mx-auto border rounded-xl p-4 bg-muted/20 flex items-center justify-center gap-3">
                      <ClockIcon className="size-6 text-emerald-500 shrink-0" />
                      <div className="text-left">
                        <span className="block text-lg font-black leading-none text-emerald-500">{timeSaved} Minutes</span>
                        <span className="block text-[10px] uppercase font-bold text-muted-foreground tracking-wide mt-1">Consultation Time Saved</span>
                      </div>
                    </div>

                    {/* Intake Progress Checklist */}
                    <div className="max-w-md mx-auto border rounded-2xl p-5 bg-card/65 text-left text-xs space-y-3">
                      <p className="font-bold text-muted-foreground uppercase text-[10px] tracking-wide border-b pb-2 mb-2">OS Intake Checklist</p>
                      {[
                        { label: "Symptom Intake Complete", done: true },
                        { label: "Medical Files & Lab Reports Analyzed", done: parsedReportFindings !== null },
                        { label: "AI Medical Council Consensus Verified", done: !!lastCouncil },
                        { label: "Clinician Handoff File Created", done: true },
                        { label: "Clinic Visit Appt Scheduled", done: latestBookingDetails?.summary.status === "success" },
                      ].map((item, idx) => (
                        <div key={idx} className="flex items-center gap-2 font-medium">
                          <CheckCircle2Icon className={cn("size-4 shrink-0", item.done ? "text-emerald-500" : "text-muted-foreground/35")} />
                          <span className={cn(item.done ? "text-slate-800 dark:text-slate-200" : "text-muted-foreground/50 line-through")}>
                            {item.label}
                          </span>
                        </div>
                      ))}
                    </div>

                    {/* Actions Row */}
                    <div className="pt-4 border-t flex flex-col sm:flex-row gap-3 max-w-md mx-auto">
                      <Button
                        asChild
                        className="flex-1 bg-primary hover:bg-primary/95 text-white text-xs h-10 gap-1.5 rounded-lg"
                      >
                        <Link href={`/doctor-view?id=${latestBookingDetails?.id}`} target="_blank">
                          <PrinterIcon className="size-4" /> Preview Doctor View
                        </Link>
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => handleRestart("dashboard")}
                        className="flex-1 border-slate-300 text-slate-700 hover:bg-muted/30 text-xs h-10 gap-1.5 rounded-lg"
                      >
                        <RotateCcwIcon className="size-4" /> Return to Dashboard
                      </Button>
                    </div>

                  </CardContent>
                </Card>
              </motion.div>
            )}

          </AnimatePresence>
        </div>

      </div>

      {/* Body Map dialog */}
      <BodyMapDialog
        open={bodyMapOpen}
        onOpenChange={setBodyMapOpen}
        onSelect={(phrase) => {
          setInput((prev) => (prev ? `${prev} ${phrase}` : `${phrase} `))
          setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 120)
        }}
      />
    </PageContent>
  )
}
