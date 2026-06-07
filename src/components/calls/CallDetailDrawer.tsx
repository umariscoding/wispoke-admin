"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icons } from "@/components/ui";
import { companyApi } from "@/utils/company/api";
import type { CallLog, CallOutcome, TranscriptEntry } from "@/app/(dashboard)/calls/page";

const OUTCOME_STYLES: Record<CallOutcome, { label: string; cls: string }> = {
  booked: {
    label: "Booked",
    cls: "bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-100 dark:border-emerald-500/20",
  },
  no_booking: {
    label: "No booking",
    cls: "bg-slate-50 dark:bg-white/[0.04] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/[0.06]",
  },
  handoff: {
    label: "Handoff",
    cls: "bg-violet-50 dark:bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-100 dark:border-violet-500/20",
  },
  failed: {
    label: "Failed",
    cls: "bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-100 dark:border-rose-500/20",
  },
  aborted: {
    label: "Aborted",
    cls: "bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-100 dark:border-amber-500/20",
  },
};

interface Props {
  log: CallLog | null;
  onClose: () => void;
  onViewAppointment: (appointmentId: string) => void;
}

const fmtFull = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

const fmtDuration = (s: number | null) => {
  if (!s && s !== 0) return "—";
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m > 0 ? `${m}m ${String(r).padStart(2, "0")}s` : `${r}s`;
};

const fmtOffset = (t: number | undefined) => {
  if (t === undefined || t === null) return "";
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
};

const callerLabel = (log: CallLog): string => {
  if (log.caller_ref && log.caller_ref.startsWith("+")) return log.caller_ref;
  const first = log.transcript.find(
    (t) => t.role === "user" && t.content && t.content.length < 80
  );
  if (first) return first.content;
  return log.source === "phone" ? "Phone caller" : "Browser test";
};

const roleStyle = (role: TranscriptEntry["role"]) => {
  if (role === "user") return "user";
  if (role === "assistant") return "assistant";
  return "system";
};

export default function CallDetailDrawer({ log, onClose, onViewAppointment }: Props) {
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  // Recordings live in a private bucket — `log.recording_url` is just the
  // object key. We fetch a short-lived signed URL when the drawer opens.
  const [recordingUrl, setRecordingUrl] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    setRecordingUrl(null);
    if (!log || !log.recording_url) return;
    let cancelled = false;
    companyApi
      .get<{ url: string }>(`/voice-agent/call-logs/${log.call_log_id}/recording`)
      .then((r) => {
        if (!cancelled) setRecordingUrl(r.data.url);
      })
      .catch((err) => console.error("failed to load recording url", err));
    return () => {
      cancelled = true;
    };
  }, [log]);

  useEffect(() => {
    if (log) {
      requestAnimationFrame(() => setOpen(true));
    } else {
      setOpen(false);
    }
  }, [log]);

  useEffect(() => {
    if (!log) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [log, onClose]);

  const visible = useMemo(() => {
    if (!log) return [];
    return log.transcript.filter(
      (t) => t.role === "user" || t.role === "assistant" || t.role === "system"
    );
  }, [log]);

  const seek = (t: number | undefined) => {
    if (t === undefined || t === null || !audioRef.current) return;
    try {
      audioRef.current.currentTime = t;
      audioRef.current.play().catch(() => {
        /* autoplay may be blocked — ignore */
      });
    } catch {
      /* ignore */
    }
  };

  if (!mounted || !log) return null;

  const caller = callerLabel(log);

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end" onClick={onClose}>
      <div
        className={`absolute inset-0 bg-black/40 dark:bg-black/70 transition-opacity duration-200 ${
          open ? "opacity-100" : "opacity-0"
        }`}
      />

      <aside
        onClick={(e) => e.stopPropagation()}
        className={`relative h-full w-full max-w-xl bg-white dark:bg-sidebar-bg shadow-2xl shadow-slate-900/10 dark:shadow-black/60 border-l border-slate-200 dark:border-white/[0.06] flex flex-col transform transition-transform duration-200 ease-out ${
          open ? "translate-x-0" : "translate-x-full"
        }`}
      >
        {/* Header */}
        <div className="flex items-start justify-between px-6 pt-5 pb-4 border-b border-slate-100 dark:border-white/[0.06] flex-shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 ${
                log.source === "phone"
                  ? "bg-primary-50 dark:bg-primary-900/20 ring-1 ring-inset ring-primary-200 dark:ring-primary-500/20"
                  : "bg-slate-100 dark:bg-white/[0.04] ring-1 ring-inset ring-slate-200 dark:ring-white/[0.06]"
              }`}
            >
              <Icons.Phone
                className={`h-4 w-4 ${
                  log.source === "phone"
                    ? "text-primary-600 dark:text-primary-400"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white truncate max-w-[260px]">
                  {caller}
                </h2>
                <span
                  className={`inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider border ${
                    log.source === "phone"
                      ? "bg-primary-50 dark:bg-primary-900/20 text-primary-700 dark:text-primary-300 border-primary-100 dark:border-primary-500/30"
                      : "bg-slate-100 dark:bg-white/[0.04] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/[0.06]"
                  }`}
                >
                  {log.source === "phone" ? "Phone" : "Browser"}
                </span>
                {log.outcome && (
                  <span
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider border ${OUTCOME_STYLES[log.outcome].cls}`}
                  >
                    {log.outcome === "booked" && <Icons.CheckCircle className="h-2.5 w-2.5" />}
                    {OUTCOME_STYLES[log.outcome].label}
                  </span>
                )}
                {log.language && log.language !== "en" && (
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider bg-slate-100 dark:bg-white/[0.04] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-white/[0.06]">
                    {log.language}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {fmtFull(log.started_at)}
              </p>
              {log.caller_ref && (
                <p className="text-[11px] text-slate-400 dark:text-slate-400 font-mono mt-1 truncate">
                  {log.caller_ref}
                </p>
              )}
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-white/[0.04] transition-colors flex-shrink-0 ml-2"
            title="Close"
          >
            <Icons.Close className="h-4 w-4 text-slate-400 dark:text-slate-400" />
          </button>
        </div>

        {/* Stats strip */}
        <div className="grid grid-cols-3 border-b border-slate-100 dark:border-white/[0.06] flex-shrink-0">
          <DrawerStat label="Duration" value={fmtDuration(log.duration_sec)} mono />
          <DrawerStat label="Messages" value={visible.length.toString()} />
          <DrawerStat
            label="Model"
            value={log.llm_model || "—"}
            mono
          />
        </div>

        {/* Recording player */}
        {log.recording_url && (
          <div className="px-6 py-3 border-b border-slate-100 dark:border-white/[0.06] flex-shrink-0 bg-slate-50/60 dark:bg-black/20">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-2">
              Recording
            </p>
            {recordingUrl ? (
              <audio
                ref={audioRef}
                src={recordingUrl}
                controls
                preload="metadata"
                className="w-full h-10"
              />
            ) : (
              <div className="h-10 flex items-center text-xs text-slate-400 dark:text-slate-500">
                Loading recording…
              </div>
            )}
          </div>
        )}

        {/* Body — transcript */}
        <div className="flex-1 overflow-y-auto px-6 py-5 bg-slate-50/60 dark:bg-black/20">
          {visible.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center">
              <div className="h-10 w-10 rounded-full bg-slate-100 dark:bg-white/[0.04] flex items-center justify-center mb-3">
                <Icons.MessageCircle className="h-5 w-5 text-slate-400 dark:text-slate-400" />
              </div>
              <p className="text-sm text-slate-500 dark:text-slate-400">No transcript captured</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {visible.map((m, i) => {
                const kind = roleStyle(m.role);
                if (kind === "system") {
                  return (
                    <div key={i} className="self-center max-w-[80%]">
                      <div className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.06] text-[11px] text-slate-500 dark:text-slate-400 text-center">
                        {m.content}
                      </div>
                    </div>
                  );
                }
                const isUser = kind === "user";
                const offsetLabel = fmtOffset(m.t);
                const seekable = recordingUrl && m.t !== undefined && m.t !== null;
                return (
                  <div
                    key={i}
                    className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
                  >
                    <span
                      className={`flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider mb-1 ${
                        isUser ? "text-teal-600 dark:text-teal-400" : "text-slate-400 dark:text-slate-500"
                      }`}
                    >
                      {isUser ? "Caller" : "Agent"}
                      {offsetLabel && (
                        <button
                          type="button"
                          onClick={() => seekable && seek(m.t)}
                          disabled={!seekable}
                          title={seekable ? "Seek to this moment" : "No recording to seek"}
                          className={`font-mono ${
                            seekable
                              ? "hover:text-primary-600 dark:hover:text-primary-300 cursor-pointer"
                              : "cursor-default opacity-60"
                          }`}
                        >
                          {offsetLabel}
                        </button>
                      )}
                    </span>
                    <div
                      className={`max-w-[78%] px-3.5 py-2 text-sm leading-relaxed whitespace-pre-wrap ${
                        isUser
                          ? "bg-slate-900 text-white dark:bg-teal-500/15 dark:text-teal-100 dark:border dark:border-teal-500/25 rounded-2xl rounded-br-md"
                          : "bg-white dark:bg-white/[0.04] text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-white/[0.06] rounded-2xl rounded-bl-md"
                      }`}
                    >
                      {m.content}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer — view appointment */}
        {log.appointment_id && (
          <div className="px-6 py-3 border-t border-slate-100 dark:border-white/[0.06] flex-shrink-0 flex justify-end">
            <button
              onClick={() => onViewAppointment(log.appointment_id!)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-primary-600 hover:bg-primary-500 rounded-full transition-colors"
            >
              <Icons.Calendar className="h-3.5 w-3.5" />
              View appointment
              <Icons.ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </aside>
    </div>,
    document.body
  );
}

function DrawerStat({
  label,
  value,
  mono,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="px-5 py-3 border-r border-slate-100 dark:border-white/[0.06] last:border-r-0">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
        {label}
      </p>
      <p
        className={`text-sm font-semibold mt-0.5 text-slate-900 dark:text-white ${
          mono ? "font-mono" : ""
        }`}
      >
        {value}
      </p>
    </div>
  );
}
