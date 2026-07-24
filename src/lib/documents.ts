import { z } from "zod"

// Mirrors the Java backend's two document endpoints exactly (see
// src/app/api/documents/{upload,ask}/route.ts, which proxy to it) — confirmed by calling the
// live backend directly, since it exposes no OpenAPI/Swagger docs:
//   POST /api/v1/documents/upload  multipart/form-data, field "file" -> {documentId, fileName}
//   POST /api/v1/chat              {documentId, question} -> {answer}
// The backend has no chat-history table (only `documents` and `users`), so each question is
// answered fresh against the document's extracted text alone — there's no server-side memory
// of prior questions to lean on.
export const uploadResponseSchema = z.object({
  documentId: z.number(),
  fileName: z.string(),
})
export type UploadResponse = z.infer<typeof uploadResponseSchema>

export const askRequestSchema = z.object({
  documentId: z.number(),
  question: z.string().min(1, "Ask a question."),
})

export const askResponseSchema = z.object({
  answer: z.string(),
})
