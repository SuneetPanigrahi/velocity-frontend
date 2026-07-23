import { NextResponse } from "next/server";
import twilio from "twilio";
import { z } from "zod";

import { attachCallSid, createCallState } from "@/lib/appointment-call";

const requestSchema = z.object({
  patientName: z.string().min(1),
  symptoms: z.string().min(1),
  diagnosis: z.string().min(1),
  severity: z.string().min(1),
  specialist: z.string().min(1),
  preferredDate: z.string(),
  preferredTime: z.string(),
  clinicName: z.string().min(1),
  clinicPhoneNumber: z.string().min(1),
});

export async function POST(request: Request) {
  const body = requestSchema.safeParse(await request.json());
  if (!body.success) {
    console.error("[appointment-call/start] invalid request body", body.error.flatten());
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const { accountSid, authToken, fromNumber, baseUrl } = readTwilioConfig();
  if (!accountSid || !authToken || !fromNumber || !baseUrl) {
    const missing = [
      !accountSid && "TWILIO_ACCOUNT_SID",
      !authToken && "TWILIO_AUTH_TOKEN",
      !fromNumber && "TWILIO_PHONE_NUMBER",
      !baseUrl && "PUBLIC_BASE_URL",
    ].filter((name): name is string => Boolean(name));
    console.error(`[appointment-call/start] missing env vars: ${missing.join(", ")}`);
    return NextResponse.json({ error: `Calling isn't configured yet — missing: ${missing.join(", ")}.` }, { status: 503 });
  }

  const { clinicPhoneNumber, ...agentInput } = body.data;
  const callId = crypto.randomUUID();
  createCallState(callId, agentInput);

  // Demo safety valve: with this set, every call rings the same number regardless of which
  // doctor was clicked — so a demo never actually dials a real clinic. The agent still talks
  // as if it's calling the real clinic (agentInput.clinicName is untouched); only where the
  // phone actually rings is redirected.
  const demoOverrideNumber = process.env.DEMO_CALL_OVERRIDE_NUMBER;
  const to = demoOverrideNumber || clinicPhoneNumber;
  if (demoOverrideNumber) {
    console.log(`[appointment-call/start] DEMO_CALL_OVERRIDE_NUMBER set — dialing ${demoOverrideNumber} instead of ${clinicPhoneNumber}`);
  }

  try {
    const client = twilio(accountSid, authToken);
    const call = await client.calls.create({
      to,
      from: fromNumber,
      url: `${baseUrl}/api/appointment-call/voice?callId=${callId}`,
      statusCallback: `${baseUrl}/api/appointment-call/status-callback?callId=${callId}`,
      statusCallbackEvent: ["initiated", "ringing", "answered", "completed"],
      statusCallbackMethod: "POST",
    });
    attachCallSid(callId, call.sid);
    console.log(`[appointment-call/start] call placed, callId=${callId} sid=${call.sid}`);
    return NextResponse.json({ callId });
  } catch (error) {
    console.error("[appointment-call/start] Twilio call creation failed", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: `Could not place the call: ${message}` }, { status: 502 });
  }
}

function readTwilioConfig() {
  return {
    accountSid: process.env.TWILIO_ACCOUNT_SID,
    authToken: process.env.TWILIO_AUTH_TOKEN,
    fromNumber: process.env.TWILIO_PHONE_NUMBER,
    // Twilio calls back into these webhooks over the public internet — in local dev this has
    // to be a tunnel URL (e.g. ngrok), not localhost.
    baseUrl: process.env.PUBLIC_BASE_URL,
  };
}
