"use client";

/* ---------------------------------------------------------------------------
   MicButton - speak an onboarding answer instead of typing it.

   PM instruction 2026-12-08, verbatim: "SPEECH_TO_TEXT is added in
   .env.local to allow user to speak out his details during onboarding
   rather than type answers in 'tell me about yourself'. It will capture
   his speech to text and save in DB after analysis. Deepgram Nova-3 is
   used for this."

   It records with MediaRecorder (browser built-in, no SDK), posts the
   audio blob to /api/stt (the server holds the key), and hands the
   transcript back. The transcript lands in the SAME answer box, where
   the person can edit it before saving - the stored record is the
   transcript, and the existing /api/clarify review reads it like any
   typed answer. English only for now.
   --------------------------------------------------------------------------- */

import { useEffect, useRef, useState } from "react";

export type MicPhase = "idle" | "recording" | "transcribing" | "error";

interface Props {
  /** Called with the transcript once Deepgram answers. */
  onTranscript: (text: string) => void;
  /** Called with true while the mic is recording, so the answer box can
      say so. */
  onPhaseChange?: (phase: MicPhase) => void;
}

export function MicButton({ onTranscript, onPhaseChange }: Props) {
  const [phase, setPhase] = useState<MicPhase>("idle");
  const [error, setError] = useState("");
  const recorder = useRef<MediaRecorder | null>(null);
  /* Every phase change is reported, from ONE place.
     Before 2026-12-13 only "recording" and "transcribing" called back:
     the return to "idle" and all four error paths did not. A caller that
     paused itself while the mic was live would therefore have waited for
     an "idle" that never came. Driving it from the phase itself means a
     transition cannot be added later without being reported. */
  const notify = useRef(onPhaseChange);
  notify.current = onPhaseChange;
  useEffect(() => { notify.current?.(phase); }, [phase]);
  const chunks = useRef<Blob[]>([]);

  /* If the question advances while the mic is live (Next pressed mid-
     recording), stop the recorder and release the mic - never leave a
     recording running against a screen that no longer exists. */
  useEffect(() => {
    return () => {
      const rec = recorder.current;
      if (rec && rec.state !== "inactive") {
        try { rec.stop(); } catch { /* already stopped */ }
      }
      recorder.current?.stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  async function start() {
    setError("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setPhase("error");
      setError("This browser cannot record audio - please type your answer.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      chunks.current = [];
      const rec = new MediaRecorder(stream);
      rec.ondataavailable = (e) => { if (e.data.size > 0) chunks.current.push(e.data); };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setPhase("transcribing");
        try {
          const blob = new Blob(chunks.current, { type: rec.mimeType || "audio/webm" });
          const res = await fetch("/api/stt", {
            method: "POST",
            headers: { "Content-Type": blob.type },
            body: blob,
          });
          const data = (await res.json()) as { text?: string; error?: string };
          if (!res.ok || !data.text) {
            setPhase("error");
            setError(
              data?.error === "recording too long"
                ? "That recording was too long - please keep it under a few minutes, or type your answer."
                : "Speech-to-text is not available right now - please type your answer.",
            );
            return;
          }
          setPhase("idle");
          onTranscript(data.text);
        } catch {
          setPhase("error");
          setError("Speech-to-text is not available right now - please type your answer.");
        }
      };
      rec.start();
      recorder.current = rec;
      setPhase("recording");
    } catch {
      setPhase("error");
      setError("Microphone access was blocked - allow the mic, or type your answer.");
    }
  }

  function toggle() {
    if (phase === "recording") {
      recorder.current?.stop();
      return;
    }
    if (phase === "idle" || phase === "error") void start();
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <button type="button" className="btn2" onClick={toggle}>
        {/* "Stop listening" is the name the help line gives this button
            (PM 2026-12-21), and an instruction that names a control has
            to name the one on the screen. It also reads as the ACTION
            the press performs, which "Listening - tap to stop" did not. */}
        {phase === "recording"
          ? "⏹ Stop listening"
          : phase === "transcribing"
            ? "Transcribing…"
            : "🎙 Speak instead"}
      </button>
      {error && (
        <span className="notice notice-warn" role="alert" style={{ padding: "8px 12px", fontSize: 13 }}>
          {error}
        </span>
      )}
    </div>
  );
}
