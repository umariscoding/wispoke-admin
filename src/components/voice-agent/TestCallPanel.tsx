"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ConnectionState,
  RemoteParticipant,
  RemoteTrack,
  RemoteTrackPublication,
  Room,
  RoomEvent,
  Track,
  TranscriptionSegment,
} from "livekit-client";
import { companyApi } from "@/utils/company/api";
import Button from "@/components/ui/Button";
import { Icons } from "@/components/ui";
import { usePlan } from "@/hooks/usePlan";
import UpgradePrompt from "@/components/billing/UpgradePrompt";

// ─── Types ─────────────────────────────────────────────────────────────────

interface TranscriptEntry {
  id: string;
  role: "agent" | "user" | "system";
  text: string;
  /** True until the transcription is marked final by LiveKit; the bubble
   * shows a subtle pulsing border while interim. */
  interim?: boolean;
}

type CallState = "idle" | "connecting" | "active" | "ended" | "error";

interface LivekitTokenResponse {
  token: string;
  url: string;
  room_name: string;
  identity: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
}

const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

// LiveKit emits transcriptions per participant; we map identity → role so
// segments coming from the agent render on the left and the user on the right.
const isAgentIdentity = (identity: string | undefined): boolean => {
  if (!identity) return false;
  // The worker registers itself as agent_name=wispoke-booking-agent; identity
  // usually starts with that. Dashboard identities start with "dashboard:".
  return identity.startsWith("wispoke-booking-agent") || identity.startsWith("agent-");
};

// ─── Component ─────────────────────────────────────────────────────────────

export default function TestCallPanel({ open, onClose }: Props) {
  const { isFree } = usePlan();
  const [callState, setCallState] = useState<CallState>("idle");
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [duration, setDuration] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);

  const roomRef = useRef<Room | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  // ─── Lifecycle ─────────────────────────────────────────────────────────

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [transcript]);

  // Call duration ticker.
  useEffect(() => {
    if (callState !== "active") return;
    timerRef.current = setInterval(() => setDuration((d) => d + 1), 1000);
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [callState]);

  // ─── Transcript helpers ────────────────────────────────────────────────

  const upsertSegment = useCallback(
    (segment: TranscriptionSegment, role: TranscriptEntry["role"]) => {
      setTranscript((prev) => {
        const idx = prev.findIndex((e) => e.id === segment.id);
        const entry: TranscriptEntry = {
          id: segment.id,
          role,
          text: segment.text,
          interim: !segment.final,
        };
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = entry;
          return next;
        }
        return [...prev, entry];
      });
    },
    []
  );

  const addSystem = useCallback((text: string) => {
    setTranscript((prev) => [
      ...prev,
      {
        id: `sys-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        role: "system",
        text,
      },
    ]);
  }, []);

  // ─── Teardown ──────────────────────────────────────────────────────────

  const teardown = useCallback(async () => {
    const room = roomRef.current;
    roomRef.current = null;
    if (room) {
      try {
        await room.disconnect();
      } catch {
        /* ignore */
      }
    }
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.srcObject = null;
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  // Tear down on unmount.
  useEffect(() => () => void teardown(), [teardown]);

  // Tear down + reset whenever the panel closes.
  useEffect(() => {
    if (!open && callState !== "idle") {
      void teardown();
      setCallState("idle");
      setTranscript([]);
      setDuration(0);
      setErrorMsg(null);
    }
  }, [open, callState, teardown]);

  // ─── Start / end call ──────────────────────────────────────────────────

  const startCall = useCallback(async () => {
    setCallState("connecting");
    setTranscript([]);
    setDuration(0);
    setErrorMsg(null);

    let tokenRes: LivekitTokenResponse;
    try {
      const res = await companyApi.post<LivekitTokenResponse>("/voice-agent/livekit-token");
      tokenRes = res.data;
    } catch (err: unknown) {
      // Surface a useful message — the most common failure is missing
      // LIVEKIT_* env vars on the API (returns 503).
      const apiMsg =
        (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ||
        "Failed to fetch LiveKit token";
      setErrorMsg(apiMsg);
      setCallState("error");
      return;
    }

    const room = new Room({
      // Adaptive bitrate is on by default — fine for one-on-one voice.
      // We don't publish video; dynacast saves CPU on the SFU side.
      dynacast: true,
    });
    roomRef.current = room;

    // ── Event wiring ─────────────────────────────────────────────────────

    room.on(RoomEvent.ConnectionStateChanged, (state) => {
      if (state === ConnectionState.Connected) {
        setCallState("active");
      } else if (state === ConnectionState.Disconnected) {
        setCallState((prev) => (prev === "ended" ? prev : "ended"));
      }
    });

    room.on(RoomEvent.Disconnected, () => {
      addSystem("Call ended");
      setCallState("ended");
    });

    // The worker publishes its TTS as an audio track; attach it to our
    // hidden <audio> element so the caller actually hears the agent.
    room.on(
      RoomEvent.TrackSubscribed,
      (track: RemoteTrack, _pub: RemoteTrackPublication, participant: RemoteParticipant) => {
        if (track.kind !== Track.Kind.Audio) return;
        if (audioElRef.current) {
          track.attach(audioElRef.current);
          audioElRef.current.play().catch(() => {
            /* Autoplay may be blocked — the user's Start-button click should
             * count as a gesture, so this rarely fires in practice. */
          });
        }
        addSystem(`Connected to ${participant.identity || "agent"}`);
      }
    );

    room.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
      track.detach().forEach((el) => el.remove());
    });

    room.on(
      RoomEvent.TranscriptionReceived,
      (segments: TranscriptionSegment[], participant) => {
        const role: TranscriptEntry["role"] = isAgentIdentity(participant?.identity)
          ? "agent"
          : "user";
        for (const seg of segments) upsertSegment(seg, role);
      }
    );

    // ── Connect ──────────────────────────────────────────────────────────

    try {
      await room.connect(tokenRes.url, tokenRes.token);
      // Publish the mic AFTER connect so permissions prompt timing is
      // predictable. enableMicrophone returns a Promise that resolves once
      // the local track is published.
      await room.localParticipant.setMicrophoneEnabled(true);
      addSystem("You're live — speak naturally");
    } catch (err: unknown) {
      const message =
        (err as Error)?.message || "Couldn't connect to the voice service";
      setErrorMsg(message);
      setCallState("error");
      await teardown();
    }
  }, [addSystem, teardown, upsertSegment]);

  const endCall = useCallback(async () => {
    await teardown();
    setCallState("ended");
  }, [teardown]);

  // ─── Render ────────────────────────────────────────────────────────────

  if (!mounted || !open) return null;

  const canCloseBackdrop = callState !== "active" && callState !== "connecting";

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/40"
      onClick={() => {
        if (canCloseBackdrop) onClose();
      }}
    >
      <div
        className="bg-white dark:bg-[#0E1515] w-full max-w-md h-full flex flex-col shadow-2xl border-l border-neutral-200 dark:border-white/[0.06]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-white/[0.06]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-primary-50 dark:bg-primary-900/20 flex items-center justify-center">
              <Icons.Phone className="h-4 w-4 text-primary-600 dark:text-primary-400" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Test Call</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Talk to your agent in the browser
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              if (canCloseBackdrop) onClose();
            }}
            disabled={!canCloseBackdrop}
            className="p-1.5 hover:bg-slate-100 dark:hover:bg-white/[0.04] rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            title={canCloseBackdrop ? "Close" : "End call first"}
          >
            <Icons.Close className="h-4 w-4 text-slate-400 dark:text-slate-400" />
          </button>
        </div>

        {/* Pro gate */}
        {isFree ? (
          <div className="px-5 py-6 border-b border-slate-100 dark:border-white/[0.06]">
            <UpgradePrompt
              feature="Voice Agent"
              description="Upgrade to Pro to test calls in your browser."
            />
          </div>
        ) : (
          <div className="px-5 py-6 border-b border-slate-100 dark:border-white/[0.06] flex flex-col items-center">
            <div
              className={`relative w-20 h-20 rounded-full flex items-center justify-center mb-3 transition-all ${
                callState === "active"
                  ? "bg-primary-100 dark:bg-teal-500/15"
                  : callState === "connecting"
                    ? "bg-amber-100 dark:bg-amber-500/15"
                    : callState === "error"
                      ? "bg-rose-100 dark:bg-rose-500/15"
                      : "bg-neutral-100 dark:bg-white/[0.04]"
              }`}
            >
              {callState === "active" && (
                <span className="absolute inset-0 rounded-full bg-teal-500 dark:bg-teal-400 animate-ping opacity-20" />
              )}
              {callState === "active" ? (
                <Icons.Mic className="h-8 w-8 text-primary-600 dark:text-primary-400 relative z-10" />
              ) : callState === "connecting" ? (
                <div className="w-6 h-6 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
              ) : callState === "error" ? (
                <Icons.AlertTriangle className="h-8 w-8 text-rose-500" />
              ) : (
                <Icons.Phone className="h-8 w-8 text-slate-400 dark:text-slate-400" />
              )}
            </div>

            {(callState === "active" || callState === "ended") && (
              <p
                className={`text-2xl font-mono font-semibold mb-1 ${
                  callState === "active"
                    ? "text-primary-600 dark:text-primary-400"
                    : "text-slate-400 dark:text-slate-400"
                }`}
              >
                {fmtTime(duration)}
              </p>
            )}

            <p className="text-sm text-slate-500 dark:text-slate-400 mb-4">
              {callState === "idle" && "Ready to test"}
              {callState === "connecting" && "Connecting..."}
              {callState === "active" && "Call in progress"}
              {callState === "ended" && "Call ended"}
              {callState === "error" && (errorMsg || "Something went wrong")}
            </p>

            {callState === "active" ? (
              <button
                onClick={endCall}
                className="w-12 h-12 rounded-full bg-rose-500 hover:bg-rose-600 text-white flex items-center justify-center transition-colors active:scale-95"
                title="End call"
              >
                <Icons.Phone className="h-5 w-5 rotate-[135deg]" />
              </button>
            ) : (
              <Button onClick={startCall} size="md" disabled={callState === "connecting"}>
                <Icons.Phone className="h-3.5 w-3.5" />
                {callState === "ended" || callState === "error" ? "Try Again" : "Start Call"}
              </Button>
            )}
          </div>
        )}

        {/* Transcript */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-2">
          {transcript.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-slate-300 dark:text-slate-600">
              <Icons.MessageCircle className="h-8 w-8 mb-2" />
              <p className="text-sm">Start a call to see transcript</p>
            </div>
          ) : (
            transcript.map((e) => (
              <div
                key={e.id}
                className={`flex ${e.role === "user" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[85%] px-3 py-2 rounded-2xl text-sm ${
                    e.role === "user"
                      ? "bg-primary-600 text-white rounded-br-md"
                      : e.role === "agent"
                        ? "bg-neutral-100 dark:bg-white/[0.04] text-slate-800 dark:text-slate-100 rounded-bl-md"
                        : "bg-neutral-50 dark:bg-transparent text-slate-500 dark:text-slate-400 text-xs w-full text-center border border-slate-100 dark:border-white/[0.06]"
                  } ${e.interim ? "ring-1 ring-amber-300/40 dark:ring-amber-500/30 animate-pulse" : ""}`}
                >
                  {e.role !== "system" && (
                    <p
                      className={`text-[10px] font-medium mb-0.5 ${
                        e.role === "user" ? "text-primary-200" : "text-slate-400 dark:text-slate-400"
                      }`}
                    >
                      {e.role === "user" ? "You" : "Agent"}
                    </p>
                  )}
                  {e.text}
                </div>
              </div>
            ))
          )}
          <div ref={bottomRef} />
        </div>

        {/* Hidden audio sink — bot's voice plays here. */}
        <audio ref={audioElRef} autoPlay playsInline />
      </div>
    </div>,
    document.body
  );
}
