"use client";

import * as React from "react";

// Minimal typing for the Web Speech API (not in the standard TS DOM lib).
type SpeechResult = { isFinal: boolean; 0: { transcript: string } };
type SpeechResultEvent = { resultIndex: number; results: { length: number } & Record<number, SpeechResult> };
type Recognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  abort?(): void;
  onresult: ((e: SpeechResultEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((e?: { error?: string }) => void) | null;
  onstart?: (() => void) | null;
};
type SpeechWindow = {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};

const MIME_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/aac"];
function recordingMimeType() {
  if (typeof MediaRecorder === "undefined") return "";
  return MIME_TYPES.find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
}

function browserLang(language: string) {
  if (language === "auto") return navigator.language || "en-US";
  return language === "he" ? "he-IL" : language;
}

function canDictate() {
  const w = window as unknown as SpeechWindow;
  const media = !!(navigator.mediaDevices && typeof MediaRecorder !== "undefined" && recordingMimeType());
  return media || !!(w.SpeechRecognition || w.webkitSpeechRecognition);
}
const never = () => () => {};

/** The phrases an event finished. */
export function newFinals(e: SpeechResultEvent) {
  let text = "";
  for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) text += ` ${e.results[i][0].transcript}`;
  return text.replace(/\s+/g, " ").trim();
}

function speechError(code?: string) {
  if (code === "aborted" || code === "no-speech") return "";
  if (code === "not-allowed" || code === "service-not-allowed") return "Allow the microphone to dictate";
  return "Dictation stopped. Try again.";
}

/** Foreground dictation: preferred path is server-side Whisper; Web Speech is fallback. */
export function useDictation(onText: (text: string) => void, language = "auto") {
  const [listening, setListening] = React.useState(false);
  // No mic in the server markup; decided once mounted.
  const supported = React.useSyncExternalStore(never, canDictate, () => false);
  const [status, setStatus] = React.useState("");
  const [serverConfigured, setServerConfigured] = React.useState(false);
  const recRef = React.useRef<Recognition | null>(null);
  const mediaRef = React.useRef<MediaRecorder | null>(null);
  const chunksRef = React.useRef<Blob[]>([]);
  /** Goes up on every start and stop, so a late microphone grant can tell it is no longer wanted. */
  const attempt = React.useRef(0);
  const onTextRef = React.useRef(onText);
  React.useEffect(() => {
    onTextRef.current = onText;
  }, [onText]);

  React.useEffect(() => {
    fetch("/api/dictation/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => setServerConfigured(Boolean(data?.configured)))
      .catch(() => setServerConfigured(false));
  }, []);

  const stopWebSpeech = React.useCallback(() => {
    const rec = recRef.current;
    recRef.current = null;
    setListening(false);
    if (!rec) return;
    rec.onresult = null;
    rec.onend = null;
    rec.onerror = null;
    rec.onstart = null;
    try { rec.abort?.(); } catch {}
    try { rec.stop(); } catch {}
  }, []);

  const startWebSpeech = React.useCallback(() => {
    const w = window as unknown as SpeechWindow;
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor || recRef.current) return;
    const rec = new Ctor();
    rec.continuous = true;
    // Only finished phrases: the caller appends what it gets, so a guess that
    // changes on the next event would be written again and again.
    rec.interimResults = false;
    rec.lang = browserLang(language);
    rec.onresult = (e) => {
      const text = newFinals(e);
      if (text) onTextRef.current(text);
    };
    rec.onstart = () => { setListening(true); setStatus("Listening…"); };
    // An error is followed by an end, which must leave its message up.
    let failed = "";
    rec.onerror = (e) => { failed = speechError(e?.error); };
    rec.onend = () => { recRef.current = null; setListening(false); setStatus(failed); };
    recRef.current = rec;
    try { rec.start(); setListening(true); } catch { recRef.current = null; setListening(false); }
  }, [language]);

  const transcribe = React.useCallback(async (blob: Blob) => {
    const form = new FormData();
    form.set("language", language);
    form.set("audio", blob, `dictation.${blob.type.includes("mp4") ? "mp4" : "webm"}`);
    setStatus("Transcribing…");
    const res = await fetch("/api/dictation/transcribe", { method: "POST", body: form });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error?.message || "Dictation failed");
    const text = String(data.text || "").trim();
    if (text) onTextRef.current(text);
    setStatus(text ? "" : "Didn't catch that. Try again.");
  }, [language]);

  const stopServer = React.useCallback(() => {
    const media = mediaRef.current;
    if (!media) return;
    setStatus("Transcribing…");
    try { media.stop(); } catch {}
  }, []);

  const startServer = React.useCallback(async () => {
    if (!serverConfigured || mediaRef.current) return false;
    const mine = ++attempt.current;
    const mimeType = recordingMimeType();
    if (!mimeType) return false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // Stopped, or left the page, while the browser was asking.
      if (mine !== attempt.current) {
        stream.getTracks().forEach((t) => t.stop());
        return true;
      }
      chunksRef.current = [];
      const media = new MediaRecorder(stream, { mimeType });
      mediaRef.current = media;
      media.ondataavailable = (e) => { if (e.data.size) chunksRef.current.push(e.data); };
      media.onstop = () => {
        mediaRef.current = null;
        setListening(false);
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mimeType });
        chunksRef.current = [];
        void transcribe(blob).catch((e) => setStatus(e instanceof Error ? e.message : "Dictation failed"));
      };
      media.start();
      setListening(true);
      setStatus("Recording. Tap again to finish.");
      return true;
    } catch (e) {
      setStatus(e instanceof DOMException && e.name === "NotAllowedError" ? "Allow the microphone to dictate" : "Microphone unavailable");
      mediaRef.current = null;
      setListening(false);
      return true;
    }
  }, [serverConfigured, transcribe]);

  const stop = React.useCallback(() => {
    attempt.current++;
    if (mediaRef.current) stopServer();
    stopWebSpeech();
  }, [stopServer, stopWebSpeech]);

  const start = React.useCallback(async () => {
    setStatus("");
    if (await startServer()) return;
    startWebSpeech();
  }, [startServer, startWebSpeech]);

  const toggle = React.useCallback(() => {
    if (recRef.current || mediaRef.current) stop();
    else void start();
  }, [start, stop]);

  React.useEffect(() => () => stop(), [stop]);

  return { listening, supported, status, toggle };
}
