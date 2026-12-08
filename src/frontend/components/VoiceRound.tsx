"use client";

/* ---------------------------------------------------------------------------
   VoiceRound — the spoken interview on the Tell Me About Yourself
   screen (PM design 2026-12-08, canvas "voice-onboarding-design").

   The conversation happens HERE, on the same screen the person types
   on: Ally recaps the five answers given before the mic (name, city,
   moved_from, is_new, arrived_on), introduces itself, asks consent, and
   then walks HER decision tree by voice. Every line Ally speaks is also
   ON SCREEN as text - the transcript is the record, so a noisy street
   or a missing TTS key loses nothing. Every captured answer is stored
   as the person's VERBATIM words, exactly like a typed answer, and a
   question the voice round could not capture (unclear, refused, STT
   failure) is never dropped: the flow returns to the typed screen for
   it, the way it always was.

   Split of labour (PM design 2026-12-08): /api/onboarding/voice talks,
   the existing /api/clarify reads each captured answer, and
   /api/tts + /api/stt (Deepgram Aura-2 and Nova-3, one console) carry
   the audio. Nothing is invented anywhere: no stand-in audio, no
   stand-in words, no deterministic layer (PM rule 2026-12-04).
   --------------------------------------------------------------------------- */

import { useEffect, useRef, useState } from "react";
import { ANCHOR_QUESTIONS, voiceRemainingQuestions, type VoiceTurn } from "@/lib/voiceRound";
import type { Answers } from "@/lib/onboarding";

interface HistoryEntry {
  key: string;
  question: string;
  answer: string;
}

interface Props {
  answers: Answers;
  /** The person's verbatim captured answer for a question, stored by the
      page exactly like a typed answer. */
  onCapture: (key: string, verbatim: string) => void;
  /** The voice round is over (closed, stopped, declined or failed): the
      page returns to the typed flow at the first unanswered question. */
  onDone: () => void;
}

type Phase = "starting" | "speaking" | "listening" | "thinking" | "ending" | "error";

export function VoiceRound({ answers, onCapture, onDone }: Props) {
  const [phase, setPhase] = useState<Phase>("starting");
  const [error, setError] = useState<string | null>(null);
  const [currentKey, setCurrentKey] = useState<string | null>(null);
  const [currentPrompt, setCurrentPrompt] = useState<string>("");
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  /* The live transcript of what Ally is saying and what was just said. */
  const [allyLine, setAllyLine] = useState("");
  const [myLine, setMyLine] = useState("");
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);

  /* Never leave a recording running against a screen that no longer
     exists (the same cleanup rule as MicButton). */
  useEffect(() => {
    return () => {
      const rec = recorder.current;
      if (rec && rec.state !== "inactive") {
        try { rec.stop(); } catch { /* already stopped */ }
      }
      recorder.current?.stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  /** Speak a line: the audio from /api/tts when Deepgram answers, the
      text alone when it cannot. The line is ALWAYS on screen as text,
      so the honest fallback costs nothing but silence. */
  async function speak(line: string) {
    setAllyLine(line);
    if (!line) return;
    try {
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: line }),
      });
      if (res.ok) {
        const blob = await res.blob();
        if (blob.size > 0) {
          const audio = new Audio(URL.createObjectURL(blob));
          try { await audio.play(); } catch { /* autoplay refused: the line is on screen */ }
        }
      }
      /* A 503 means the voice is not configured or Deepgram failed: the
         words stay on screen, and nothing is faked. */
    } catch {
      /* Same honest state: the line is already on screen. */
    }
  }

  /** One converser turn: send the state, get the next thing to say. */
  async function converse(
    transcript: string,
    askedKey: string | null,
    historyNow: HistoryEntry[],
  ): Promise<VoiceTurn | null> {
    try {
      const res = await fetch("/api/onboarding/voice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          answers,
          transcript,
          askedKey,
          history: historyNow,
        }),
      });
      if (!res.ok) return null;
      const turn = (await res.json()) as VoiceTurn;
      return turn?.said_aloud !== undefined ? turn : null;
    } catch {
      return null;
    }
  }

  /** The prompt text for a question key, from the same tree the route
      sends the model: the catalogue's prompt for catalogue questions,
      the anchor wording for anchor questions. */
  function promptFor(key: string): string {
    const anchor = ANCHOR_QUESTIONS.find((a) => a.key === key);
    if (anchor) return anchor.prompt;
    const found = voiceRemainingQuestions(answers).find((q) => q.key === key);
    return found?.prompt ?? "";
  }

  async function start() {
    setPhase("starting");
    const turn = await converse("", null, []);
    if (!turn || turn.next === "stop" || turn.declined) {
      setError(
        "Ally's voice interview is not available right now - you can carry on typing, nothing is lost.",
      );
      setPhase("error");
      return;
    }
    await speak(turn.said_aloud);
    if (turn.next === "close") { setPhase("ending"); onDone(); return; }
    setCurrentKey(turn.question_key);
    setCurrentPrompt(turn.question_key ? promptFor(turn.question_key) : "");
    setPhase("listening");
  }

  useEffect(() => { void start(); /* eslint-disable-line react-hooks/exhaustive-deps */ }, []);

  async function startRecording() {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("This browser cannot record audio - you can carry on typing.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      chunks.current = [];
      const rec = new MediaRecorder(stream);
      rec.ondataavailable = (e) => { if (e.data.size > 0) chunks.current.push(e.data); };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setPhase("thinking");
        try {
          const blob = new Blob(chunks.current, { type: rec.mimeType || "audio/webm" });
          const stt = await fetch("/api/stt", {
            method: "POST",
            headers: { "Content-Type": blob.type },
            body: blob,
          });
          const data = (await stt.json()) as { text?: string; error?: string };
          if (!stt.ok || !data.text) {
            /* STT failed: this turn is honestly lost, the question stays
               on screen as a typed question. Keep the conversation going
               rather than dropping the whole round. */
            setMyLine("(that did not come through - the question stays on the screen)");
            await nextTurn("", null);
            return;
          }
          setMyLine(data.text);
          await nextTurn(data.text, currentKey);
        } catch {
          setMyLine("(that did not come through - the question stays on the screen)");
          await nextTurn("", null);
        }
      };
      rec.start();
      recorder.current = rec;
      setPhase("listening");
    } catch {
      setError("Microphone access was blocked - allow the mic, or carry on typing.");
    }
  }

  /** Send her transcript in, play the reply, store what was captured. */
  async function nextTurn(transcript: string, askedKey: string | null) {
    const historyNow = [...history];
    const turn = await converse(transcript, askedKey, historyNow);
    if (!turn || turn.next === "stop" || turn.declined) {
      if (turn?.declined) {
        await speak(turn.said_aloud || "No problem at all - thanks for your time.");
      }
      setPhase("ending");
      onDone();
      return;
    }
    /* Her answer was captured: store the VERBATIM words, exactly like a
       typed answer, and remember the pair for the transcript on screen. */
    if (turn.captured && askedKey && !turn.unclear) {
      onCapture(askedKey, turn.captured);
      setHistory((h) => [
        ...h,
        { key: askedKey, question: promptFor(askedKey), answer: turn.captured! },
      ]);
    }
    if (turn.next === "close") {
      await speak(turn.said_aloud);
      setPhase("ending");
      onDone();
      return;
    }
    await speak(turn.said_aloud);
    setCurrentKey(turn.question_key);
    setCurrentPrompt(turn.question_key ? promptFor(turn.question_key) : "");
    setMyLine("");
    setPhase("listening");
  }

  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14, padding: 20 }}>
      <div className="row" style={{ alignItems: "flex-start", gap: 10 }}>
        <h1 className="h1" style={{ fontSize: 22 }}>Talking with Ally</h1>
        <span className="pill pill-neutral">Voice</span>
      </div>
      <span className="muted" style={{ fontSize: 13, lineHeight: 1.55 }}>
        Everything Ally says is written here too - the words on screen are the record. Anything
        the voice round cannot capture stays on screen as a typed question afterwards.
      </span>

      {/* The running transcript: exactly what was asked, exactly how the
          person answered - nothing added, nothing reworded. */}
      {allyLine && (
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, padding: "8px 12px", borderRadius: 10, background: "var(--accent-soft)", color: "var(--accent-ink)" }}>
          <strong>Ally:</strong> {allyLine}
        </p>
      )}
      {myLine && (
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, padding: "8px 12px", borderRadius: 10, background: "var(--border)", }}>
          <strong>You:</strong> {myLine}
        </p>
      )}
      {currentPrompt && (
        <p style={{ margin: 0, fontSize: 13 }} className="muted">
          Current question: {currentPrompt}
        </p>
      )}
      {history.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 200, overflowY: "auto" }}>
          {history.map((h, idx) => (
            <p key={h.key + idx} style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5 }} className="muted">
              {h.question} - {h.answer}
            </p>
          ))}
        </div>
      )}

      {error && (
        <span className="notice notice-warn" role="alert" style={{ padding: "8px 12px", fontSize: 13 }}>
          {error}
        </span>
      )}

      <div className="row" style={{ gap: 8 }}>
        {(phase === "listening") ? (
          <button type="button" className="btn" style={{ flex: 1.4 }} onClick={() => recorder.current?.stop()}>
            🎙 Listening - tap when you finish
          </button>
        ) : (
          <button
            type="button"
            className="btn2"
            style={{ flex: 1.4 }}
            disabled={phase === "starting" || phase === "thinking" || phase === "ending"}
            onClick={() => void startRecording()}
          >
            {phase === "starting"
              ? "Starting…"
              : phase === "thinking"
                ? "Thinking…"
                : "🎙 Tap to speak"}
          </button>
        )}
        <button type="button" className="btn2" style={{ flex: 1 }} onClick={onDone}>
          Stop and type instead
        </button>
      </div>
      <span className="muted" style={{ fontSize: 12 }}>
        {phase === "thinking" ? "Ally is listening back to what you said…" : "English only for now."}
      </span>
    </div>
  );
}
