import { NextResponse } from "next/server";
import twilio from "twilio";

import { generateAgentTurn, getCallState } from "@/lib/appointment-call";

const { VoiceResponse } = twilio.twiml;

// Twilio hits this webhook twice per turn of the call: once when the call first connects (no
// SpeechResult yet — deliver the opening line), and once after every <Gather> finishes, with
// whatever it transcribed from the clinic's side. Each hit is a fresh, stateless POST — Twilio
// keeps no memory of the call for us, hence looking the conversation up by `callId` every time.
export async function POST(request: Request) {
  const url = new URL(request.url);
  const callId = url.searchParams.get("callId");
  const form = await request.formData();
  const speechResult = form.get("SpeechResult");
  const clinicUtterance = typeof speechResult === "string" ? speechResult : null;

  const state = callId ? getCallState(callId) : undefined;
  const twiml = new VoiceResponse();

  if (!state) {
    console.error(`[appointment-call/voice] unknown callId=${callId}`);
    twiml.say("Sorry, something went wrong on our end. Goodbye.");
    twiml.hangup();
    return xmlResponse(twiml.toString());
  }

  try {
    const { say, done } = await generateAgentTurn(state, state.transcript.length === 0 ? null : clinicUtterance);
    twiml.say({ voice: "Polly.Joanna" }, say);

    if (done) {
      twiml.hangup();
    } else {
      // Deliberately PUBLIC_BASE_URL, not `url.origin` — behind ngrok (or any reverse proxy),
      // `request.url` reconstructs from the actual bind address (localhost:3001 in dev), not
      // the Host header the client actually connected through. That produced an action URL
      // Twilio could never reach, which is exactly why the first call never made it past the
      // opening line: Twilio's <Gather> callback silently failed against "https://localhost:...".
      twiml.gather({
        input: ["speech"],
        speechTimeout: "auto",
        language: "en-IN",
        action: `${process.env.PUBLIC_BASE_URL}/api/appointment-call/voice?callId=${callId}`,
        method: "POST",
      });
    }
  } catch (error) {
    console.error(`[appointment-call/voice] turn generation failed, callId=${callId}`, error);
    twiml.say("I'm having trouble hearing you clearly — I'll try calling back another time. Goodbye.");
    twiml.hangup();
  }

  return xmlResponse(twiml.toString());
}

function xmlResponse(body: string) {
  return new NextResponse(body, { headers: { "Content-Type": "text/xml" } });
}
