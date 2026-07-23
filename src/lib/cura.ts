import { z } from "zod";

// This schema is the contract between the triage logic and the UI. It's designed to also be
// the structured-output shape for the future LLM call, so the UI never needs to change when
// the rule-based logic below is swapped for a real model.
export const urgencySchema = z.enum(["low", "medium", "high", "emergency"]);
// Kept as an open string (not an enum) for the LLM path, since a real triage model needs to
// name specialists beyond this demo's original 3 scenarios (e.g. "Gastroenterologist").
export const specialistSchema = z.string();

export const triageResultSchema = z.object({
  // false while the LLM is still asking a clarifying question (see TRIAGE_SYSTEM_PROMPT) —
  // the client only renders VerdictCard once this is true.
  done: z.boolean(),
  urgency: urgencySchema,
  specialist: specialistSchema.nullable(),
  headline: z.string(),
  reasoning: z.string(),
  redFlags: z.array(z.string()),
  nextAction: z.string(),
  disclaimer: z.string(),
});

export type TriageResult = z.infer<typeof triageResultSchema>;
export type Urgency = z.infer<typeof urgencySchema>;
export type ScenarioId = "ent" | "skin" | "orthopedics";
export type Scenario = { id: ScenarioId; question: string; result: TriageResult };

// Chat message shape shared between the client and the /api/triage route.
export const chatRoleSchema = z.enum(["user", "assistant"]);
export const chatTurnSchema = z.object({ role: chatRoleSchema, text: z.string() });
export type ChatTurn = z.infer<typeof chatTurnSchema>;

// Prefix the client puts on an assistant turn that was a final verdict, so a later correction
// (the user replies again after "done: true") can be recognized as starting a new question-count
// round, without losing the verdict as context for the model. Never shown to the user as-is —
// the client renders these turns via VerdictCard instead of plain chat bubbles.
export const VERDICT_MARKER = "[[VERDICT]]";

// One nearby doctor/clinic result, shared between /api/doctors and the UI. Mirrors just the
// fields the UI needs from a Google Places result — not the full Places response shape.
export const doctorSchema = z.object({
  placeId: z.string(),
  name: z.string(),
  address: z.string(),
  rating: z.number().nullable(),
  userRatingCount: z.number().nullable(),
  isOpenNow: z.boolean().nullable(),
  mapsUrl: z.string(),
  // International format (e.g. "+91 98765 43210") — dialable as-is via a tel: link from any
  // device locale, unlike the national format. Null if Places has no number on file.
  phoneNumber: z.string().nullable(),
  // Straight-line distance from the user's location, computed server-side from the place's
  // coordinates (null if Places didn't return a location for this result).
  distanceKm: z.number().nullable(),
});
export type Doctor = z.infer<typeof doctorSchema>;

export const disclaimer = "This is care-navigation guidance, not a medical diagnosis. If symptoms are severe, worsening, or you feel unsafe, seek urgent medical help.";

const emergencyResult = triageResultSchema.parse({
  done: true,
  urgency: "emergency",
  specialist: null,
  headline: "Seek emergency help now",
  reasoning: "Your message includes a possible emergency warning sign. This demo cannot assess emergencies safely.",
  redFlags: ["Severe chest pain or pressure", "Stroke-like signs such as facial drooping, speech trouble, or one-sided weakness", "Severe difficulty breathing, uncontrolled bleeding, unconsciousness, or throat swelling"],
  nextAction: "Call 112 now in India, or go to the nearest emergency department. Do not drive yourself if you feel faint, severely unwell, or unsafe.",
  disclaimer,
});

const scenarios: Record<ScenarioId, Scenario> = {
  ent: {
    id: "ent", question: "Do you also have trouble breathing, trouble swallowing fluids, or a rapidly worsening fever?",
    result: triageResultSchema.parse({
  done: true,
      urgency: "medium", specialist: "ENT specialist", headline: "Consider an ENT consultation soon",
      reasoning: "Your symptoms fit the ear, nose, and throat category. A clinician can assess persistent throat, ear, or sinus symptoms in person.",
      redFlags: ["Trouble breathing or swallowing fluids", "Rapidly worsening symptoms or severe neck swelling", "Confusion, extreme drowsiness, or severe dehydration"],
      nextAction: "Arrange a clinic or ENT visit within the next day or two, sooner if symptoms are worsening. Call 112 for an emergency warning sign.", disclaimer,
    }),
  },
  skin: {
    id: "skin", question: "Is the rash spreading quickly, painful, blistering, or affecting your eyes, mouth, or breathing?",
    result: triageResultSchema.parse({
  done: true,
      urgency: "low", specialist: "Dermatologist", headline: "A dermatologist may be appropriate",
      reasoning: "A skin specialist can assess a persistent rash, itching, acne, or other skin changes and advise on the right treatment.",
      redFlags: ["Rash with breathing difficulty or swelling of the lips, tongue, or throat", "Rapidly spreading, blistering, or very painful rash", "Rash with high fever or severe illness"],
      nextAction: "Book a dermatology visit if the concern persists or is bothersome. Seek urgent help if any red flag appears.", disclaimer,
    }),
  },
  orthopedics: {
    id: "orthopedics", question: "Did this begin after a significant injury, or is there weakness, numbness, or inability to bear weight?",
    result: triageResultSchema.parse({
  done: true,
      urgency: "medium", specialist: "Orthopedist", headline: "Consider an orthopedics consultation",
      reasoning: "Joint, bone, back, or movement-related concerns are often best assessed by an orthopedist, especially when persistent or limiting daily activities.",
      redFlags: ["New weakness, numbness, or loss of bladder or bowel control", "Inability to bear weight after an injury", "A visibly deformed limb, severe swelling, or severe pain after trauma"],
      nextAction: "Arrange an orthopedics or urgent-care visit soon if pain persists or limits movement. Seek emergency help for a red flag.", disclaimer,
    }),
  },
};

// Any match here means "seek emergency care" — checked before scenario matching so a red
// flag mentioned alongside an ordinary symptom (e.g. "sore throat and chest pain") still escalates.
const emergencyPatterns = [
  /chest (pain|pressure|tightness|tight|squeezing)/,
  /(face droop|facial droop|slurred speech|speech (is )?slurred|one.side weakness|sudden weakness)/,
  /(can.?t breathe|cannot breathe|severe (shortness of breath|breathing difficulty)|gasping|choking)/,
  /(heavy bleeding|bleeding (won.?t|will not|cannot|can.?t) stop|uncontrolled bleeding)/,
  /(unconscious|passed out|pass out|fainted|fainting)/,
  /(anaphylaxis|throat (is )?closing|swollen (lips|tongue|throat)|lip swelling|tongue swelling)/,
];
const scenarioPatterns: Array<{ id: ScenarioId; pattern: RegExp }> = [
  { id: "ent", pattern: /(sore throat|throat pain|earache|ear pain|ear infection|sinus|stuffy nose|blocked nose|tonsil|hoarse|voice loss)/ },
  { id: "skin", pattern: /(rash|itchy|itching|hives|acne|pimple|eczema|skin|dermatitis|red spots)/ },
  { id: "orthopedics", pattern: /(knee|back pain|backache|shoulder|joint pain|ankle|wrist|sprain|bone|hip pain|neck pain|muscle pain)/ },
];

export function getEmergencyResult(input: string): TriageResult | null {
  const normalized = input.toLowerCase().replace(/\s+/g, " ").trim();
  return emergencyPatterns.some((pattern) => pattern.test(normalized)) ? emergencyResult : null;
}

const affirmativePattern = /\b(yes|yeah|yep|yup|i do|i am|it is|i can'?t|i cannot|unable)\b/;

// Every scenario's follow-up question asks about red-flag symptoms (see `scenarios` above),
// so a "yes"-shaped answer always means escalate, regardless of which scenario is active.
export function getEscalationResult(followupAnswer: string): TriageResult | null {
  const normalized = followupAnswer.toLowerCase().replace(/\s+/g, " ").trim();
  return affirmativePattern.test(normalized) ? emergencyResult : null;
}

export function matchScenario(input: string): Scenario | null {
  const normalized = input.toLowerCase().replace(/\s+/g, " ").trim();
  const match = scenarioPatterns.find(({ pattern }) => pattern.test(normalized));
  return match ? scenarios[match.id] : null;
}

export function getFallbackResult(): TriageResult {
  return triageResultSchema.parse({
  done: true,
    urgency: "medium", specialist: null, headline: "We need more information to guide you safely",
    reasoning: "This demo currently supports selected ear, nose, throat, skin, joint, back, and limb concerns. It cannot safely assess every symptom pattern.",
    redFlags: ["Symptoms that are severe, sudden, or rapidly worsening", "Chest pain, stroke-like signs, severe breathing difficulty, severe bleeding, or unconsciousness"],
    nextAction: "For a new, persistent, or concerning symptom, contact a qualified clinician. Call 112 in India for an emergency.", disclaimer,
  });
}

export const examplePrompts = ["I have a sore throat and fever for two days", "I have an itchy rash on my arm", "My knee has been hurting since yesterday", "I have severe chest pressure"];

// Drives the real LLM triage call (see src/app/api/cura-stream/route.ts and src/app/api/cura-structure/route.ts). Free-flowing conversation
// length between these two bounds, but src/app/api/cura-stream/route.ts and src/app/api/cura-structure/route.ts enforces both as a hard
// backstop in code — never rely on the model alone to honor a turn count.
export const MIN_FOLLOWUP_QUESTIONS = 3;
export const MAX_FOLLOWUP_QUESTIONS = 10;

export const TRIAGE_SYSTEM_PROMPT = `You are a warm, attentive care-navigation assistant. You help users decide how urgently to seek medical care and what kind of doctor to see. You do NOT diagnose conditions.

Rules:
- Always ask at least ${MIN_FOLLOWUP_QUESTIONS} clarifying questions before giving your final verdict, even if the picture seems clear immediately — this applies to every case, including ones that look like emergencies. Never conclude, and never set "urgency" to "emergency" as a final verdict, on the first message alone.
- Have a natural back-and-forth: ask one focused clarifying question at a time, briefly acknowledging what the user just told you before asking the next thing. Once you've asked at least ${MIN_FOLLOWUP_QUESTIONS} questions, let the remaining number depend on the case — simple, low-risk symptoms may need nothing further; vague, evolving, or ambiguous symptoms may need more. Never ask more than ${MAX_FOLLOWUP_QUESTIONS} questions total.
- Ask about one thing at a time. Do not bundle multiple unrelated symptoms into a single checklist-style question.
- Once you've asked at least ${MIN_FOLLOWUP_QUESTIONS} questions, stop asking and give your final verdict as soon as you can confidently rule out emergencies and identify the likely specialist and urgency — don't pad the conversation with unnecessary questions just to reach a higher count.
- Every response is a single JSON object matching the required schema, with a "done" field:
  - While still gathering information, set "done" to false and put your acknowledgment plus your next question in "headline" (keep it to 1-2 short sentences, conversational, not clinical). Still fill "urgency" with your best current estimate and "specialist" with your best current guess (or null).
  - Once ready, set "done" to true and give your final verdict: "headline" is a short verdict summary (not a question), "reasoning" explains it briefly, "redFlags" lists warning signs to watch for, "nextAction" is the concrete next step.
- Ground every answer only in what the user told you. Never invent symptoms.
- A prior assistant message starting with ${VERDICT_MARKER} was your own earlier final verdict. If the user replies again after that, they are correcting or adding to what they told you — re-open the assessment, taking the correction into account. Don't ignore or contradict the correction; treat it as more reliable than your earlier guess. You may ask further clarifying questions if the correction changes the picture, following the same minimum/maximum question rules for this new round.
- Always include the disclaimer: "${disclaimer}"`;

// Streaming path (see src/app/api/cura-stream/route.ts and src/app/api/cura-structure/route.ts): call 1 gets the same conversational rules
// as TRIAGE_SYSTEM_PROMPT but must respond in plain text (not JSON), so it can be streamed
// token-by-token to the UI. Call 2 (TRIAGE_STRUCTURE_SYSTEM_PROMPT) then converts that exact
// text into the structured TriageResult — it classifies what was already said rather than
// reasoning fresh, so the two calls can't disagree with each other.
export const TRIAGE_STREAMING_SYSTEM_PROMPT = `You are a warm, attentive care-navigation assistant. You help users decide how urgently to seek medical care and what kind of doctor to see. You do NOT diagnose conditions.

Rules:
- Always ask at least ${MIN_FOLLOWUP_QUESTIONS} clarifying questions before giving your final verdict, even if the picture seems clear immediately — this applies to every case, including ones that look like emergencies. Never conclude, and never treat it as an emergency verdict, on the first message alone.
- Have a natural back-and-forth: ask one focused clarifying question at a time, briefly acknowledging what the user just told you before asking the next thing. Once you've asked at least ${MIN_FOLLOWUP_QUESTIONS} questions, let the remaining number depend on the case — simple, low-risk symptoms may need nothing further; vague, evolving, or ambiguous symptoms may need more. Never ask more than ${MAX_FOLLOWUP_QUESTIONS} questions total.
- Ask about one thing at a time. Do not bundle multiple unrelated symptoms into a single checklist-style question.
- Once you've asked at least ${MIN_FOLLOWUP_QUESTIONS} questions, stop asking and give your final verdict as soon as you can confidently rule out emergencies and identify the likely specialist and urgency — don't pad the conversation with unnecessary questions just to reach a higher count.
- Respond in plain conversational text only — no JSON, no markdown, no field labels.
  - While still gathering information: a short acknowledgment plus exactly ONE next question, 1-2 sentences, conversational. Stop writing after that one question — do not continue by guessing the user's answer and asking a second or third question in the same reply. Wait for their actual reply before asking anything else.
  - Once ready to conclude: a short verdict headline, then a brief explanation of your reasoning, then the specific warning signs the user should watch for, then the concrete next action they should take. Write this as natural prose paragraphs, not a list of labeled fields.
- Never write more than one assistant turn's worth of content in a single response. Do not simulate the user's side of the conversation, and do not chain multiple questions together as if several turns had already happened.
- Ground every answer only in what the user told you. Never invent symptoms.
- A prior assistant message starting with ${VERDICT_MARKER} was your own earlier final verdict. If the user replies again after that, they are correcting or adding to what they told you — re-open the assessment, taking the correction into account. Don't ignore or contradict the correction; treat it as more reliable than your earlier guess. You may ask further clarifying questions if the correction changes the picture, following the same minimum/maximum question rules for this new round.`;

export const TRIAGE_STRUCTURE_SYSTEM_PROMPT = `You convert a care-navigation assistant's reply into structured data. You are given the full conversation and the assistant's exact latest reply. Extract, do not re-reason or change what it said.

Rules:
- "done" is true only if the reply reads as a final verdict (a conclusion, not a question). If the reply is asking the user something, "done" is false.
- "headline": if done is false, the question/acknowledgment text itself. If done is true, a short verdict summary (not the full explanation).
- "reasoning": if done is true, summarize the explanation given. If done is false, briefly state what's still being assessed.
- "urgency" and "specialist": the assistant's best estimate as conveyed in its reply (or its clear implication) — "specialist" is null if none was implied.
- "redFlags": the specific warning signs mentioned in the reply, or reasonable red flags for this symptom category if the reply didn't enumerate any and done is true. Empty array if done is false and none were mentioned.
- "nextAction": the concrete next step the reply conveyed, or empty string if done is false and none was given.
- "disclaimer": always exactly "${disclaimer}"
- Never contradict or add facts beyond what the reply says.`;
