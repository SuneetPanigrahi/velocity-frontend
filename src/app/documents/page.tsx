"use client"

import { useRef, useState } from "react"
import Link from "next/link"
import {
  ArrowLeftIcon,
  FileTextIcon,
  ScanTextIcon,
  SendIcon,
  SparklesIcon,
  Trash2Icon,
  UploadCloudIcon,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { PageContent } from "@/components/page-content"
import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/lib/utils"
import { askDocument, uploadDocument, DocumentApiError } from "@/lib/documents-client"
import { removeDocument, saveDocument, useDocumentHistory, type StoredDocument } from "@/lib/document-storage"

type ChatTurn = { role: "user" | "assistant"; text: string }

// Client-side guidance only — no server-side limit was found when probing the backend
// (a 5MB plain-text file uploaded fine), but an unbounded picker is still bad UX.
const MAX_FILE_SIZE = 10 * 1024 * 1024
const ACCEPTED_TYPES = ".pdf,.doc,.docx,.txt,.rtf,image/*"

type ActiveDocument = { documentId: number; fileName: string }

export default function DocumentsPage() {
  const history = useDocumentHistory()
  const [active, setActive] = useState<ActiveDocument | null>(null)
  const [messages, setMessages] = useState<ChatTurn[]>([])
  const [input, setInput] = useState("")
  const [uploading, setUploading] = useState(false)
  const [asking, setAsking] = useState(false)
  const [dragActive, setDragActive] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const bottomRef = useRef<HTMLDivElement>(null)

  async function handleFile(file: File) {
    setError(null)
    if (file.size > MAX_FILE_SIZE) {
      setError("That file is larger than 10MB — try a smaller one.")
      return
    }
    setUploading(true)
    try {
      const result = await uploadDocument(file)
      saveDocument(result.documentId, result.fileName)
      setActive({ documentId: result.documentId, fileName: result.fileName })
      setMessages([])
    } catch (err) {
      if (err instanceof DocumentApiError) {
        // The backend's parser errors are genuine (e.g. a corrupted PDF) but read as a raw
        // stack trace — keep the real detail in the console for debugging, show a human
        // sentence in the UI instead of "TIKA-198: Illegal IOException from ...".
        console.error("[documents] upload failed:", err.message)
        setError(/^Failed to process file/.test(err.message) ? "We couldn't read that file — try a clearer scan or a different format." : err.message)
      } else {
        setError("Could not upload that file. Please try again.")
      }
    } finally {
      setUploading(false)
    }
  }

  async function handleAsk() {
    const question = input.trim()
    if (!question || !active || asking) return
    setInput("")
    setError(null)
    setMessages((prev) => [...prev, { role: "user", text: question }])
    setAsking(true)
    try {
      const answer = await askDocument(active.documentId, question)
      setMessages((prev) => [...prev, { role: "assistant", text: answer }])
    } catch (err) {
      setError(err instanceof DocumentApiError ? err.message : "Could not get an answer. Please try again.")
    } finally {
      setAsking(false)
      bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" })
    }
  }

  function openDocument(document: StoredDocument) {
    setActive({ documentId: document.documentId, fileName: document.fileName })
    setMessages([])
    setError(null)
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
      <div className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 [background:radial-gradient(120%_60%_at_50%_-10%,color-mix(in_oklch,var(--primary)_7%,transparent),transparent_60%)]">
        <div className="mb-6 flex flex-col gap-1">
          <div className="mb-1 inline-flex w-fit items-center gap-1.5 rounded-full border border-primary/20 bg-primary/5 px-3 py-1 text-xs font-medium text-primary">
            <ScanTextIcon className="size-3.5" />
            Ask about your reports
          </div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Upload a report, ask it anything</h1>
          <p className="text-sm text-muted-foreground">
            Lab results, prescriptions, discharge summaries — upload one and ask plain-English questions about it.
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_16rem] lg:items-start">
          {/* Main column */}
          <div className="relative flex min-h-[28rem] flex-col overflow-hidden rounded-2xl border bg-card shadow-lg shadow-primary/5 ring-1 ring-primary/5 before:absolute before:inset-x-0 before:top-0 before:z-10 before:h-1 before:bg-gradient-to-r before:from-primary before:via-primary/60 before:to-primary/20">
            {!active ? (
              <div className="flex flex-1 flex-col items-center justify-center p-8">
                <div
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(event) => {
                    event.preventDefault()
                    setDragActive(true)
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(event) => {
                    event.preventDefault()
                    setDragActive(false)
                    const file = event.dataTransfer.files?.[0]
                    if (file) void handleFile(file)
                  }}
                  className={cn(
                    "flex w-full max-w-md cursor-pointer flex-col items-center gap-3 rounded-2xl border-2 border-dashed px-8 py-12 text-center transition-colors",
                    dragActive ? "border-primary bg-primary/5" : "border-border hover:border-primary/40 hover:bg-muted/30"
                  )}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={ACCEPTED_TYPES}
                    className="hidden"
                    onChange={(event) => {
                      const file = event.target.files?.[0]
                      if (file) void handleFile(file)
                      event.target.value = ""
                    }}
                  />
                  <div className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
                    {uploading ? <Spinner className="size-5" /> : <UploadCloudIcon className="size-6" />}
                  </div>
                  {uploading ? (
                    <p className="text-sm font-medium">Uploading & reading document…</p>
                  ) : (
                    <>
                      <p className="text-sm font-medium">Drag & drop a report, or click to browse</p>
                      <p className="text-xs text-muted-foreground">PDF, Word, text, or a photo of a report — up to 10MB</p>
                    </>
                  )}
                </div>
                {error && <p className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
              </div>
            ) : (
              <>
                <div className="flex shrink-0 items-center gap-3 border-b bg-gradient-to-b from-primary/[0.04] to-transparent px-4 py-3.5 sm:px-5">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary/20 to-primary/5 text-primary ring-4 ring-primary/5">
                    <FileTextIcon className="size-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-heading text-sm font-semibold">{active.fileName}</p>
                    <p className="text-xs text-muted-foreground">Ask anything about this document</p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="shrink-0 gap-1.5 text-muted-foreground"
                    onClick={() => {
                      setActive(null)
                      setMessages([])
                      setError(null)
                    }}
                  >
                    <UploadCloudIcon className="size-3.5" />
                    New document
                  </Button>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
                  <div className="flex flex-col gap-3">
                    {messages.length === 0 && (
                      <div className="flex items-start gap-2">
                        <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                          <SparklesIcon className="size-4" />
                        </div>
                        <div className="max-w-[82%] rounded-2xl rounded-tl-sm border bg-muted/50 px-3.5 py-2 text-sm shadow-sm">
                          Document ready. Ask me anything about it — e.g. &quot;What medication was prescribed?&quot; or
                          &quot;What was the hemoglobin level?&quot;
                        </div>
                      </div>
                    )}
                    {messages.map((message, index) => (
                      <div key={index} className={cn("flex items-start gap-2", message.role === "user" ? "justify-end" : "justify-start")}>
                        {message.role === "assistant" && (
                          <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                            <SparklesIcon className="size-4" />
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
                          <p className="whitespace-pre-line">{message.text}</p>
                        </div>
                      </div>
                    ))}
                    {asking && (
                      <div className="flex items-start gap-2">
                        <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                          <SparklesIcon className="size-4" />
                        </div>
                        <div className="flex items-center gap-1 rounded-2xl rounded-tl-sm border bg-muted/50 px-3.5 py-2.5 text-sm shadow-sm">
                          <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.3s]" />
                          <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.15s]" />
                          <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground" />
                        </div>
                      </div>
                    )}
                    <div ref={bottomRef} />
                  </div>
                </div>

                {error && <p className="shrink-0 px-4 pb-1 text-sm text-red-600 dark:text-red-400 sm:px-5">{error}</p>}

                <form
                  onSubmit={(event) => {
                    event.preventDefault()
                    void handleAsk()
                  }}
                  className="flex shrink-0 items-center gap-1.5 border-t p-3"
                >
                  <Input
                    placeholder="Ask a question about this document…"
                    value={input}
                    disabled={asking}
                    onChange={(event) => setInput(event.target.value)}
                    aria-label="Ask a question about this document"
                  />
                  <Button type="submit" size="icon" aria-label="Send question" disabled={asking || !input.trim()}>
                    <SendIcon />
                  </Button>
                </form>
              </>
            )}
          </div>

          {/* Sidebar */}
          <div className="flex flex-col gap-2">
            <p className="px-1 text-xs font-semibold text-muted-foreground uppercase tracking-wide">My reports</p>
            {history.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border bg-card/60 px-3 py-4 text-center text-xs text-muted-foreground">
                Reports you upload will show up here for quick access later.
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {history.map((document) => (
                  <div
                    key={document.id}
                    className={cn(
                      "group flex items-center gap-2 rounded-lg border bg-card p-2.5 text-left transition-colors hover:border-primary/40",
                      active?.documentId === document.documentId && "border-primary/50 bg-primary/5"
                    )}
                  >
                    <button type="button" onClick={() => openDocument(document)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
                      <FileTextIcon className="size-4 shrink-0 text-primary" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-medium">{document.fileName}</span>
                        <span className="block text-[11px] text-muted-foreground">
                          {new Date(document.uploadedAt).toLocaleDateString()}
                        </span>
                      </span>
                    </button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      className="shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-red-600 dark:hover:text-red-400"
                      aria-label="Remove from history"
                      onClick={() => removeDocument(document.id)}
                    >
                      <Trash2Icon className="size-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </PageContent>
  )
}
