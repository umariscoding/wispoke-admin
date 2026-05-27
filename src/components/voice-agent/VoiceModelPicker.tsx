"use client";

import React from "react";
import { Icons } from "@/components/ui";

export interface VoiceOption {
  /** ElevenLabs voice_id — stored in voice_agent_settings.voice_model. */
  value: string;
  name: string;
  gender: "Male" | "Female" | "Neutral";
  accent: string;
}

// MUST stay in lockstep with wispoke-voice/src/wispoke_voice/prompts/voices.py.
// ElevenLabs refreshes their premade catalog periodically; when that happens,
// hit GET /v1/voices and resync both lists. A voice_id not in BOTH lists will
// silently fall back to the catalog default when the worker picks up the call.
const VOICES: VoiceOption[] = [
  { value: "EXAVITQu4vr4xnSDxMaL", name: "Sarah", gender: "Female", accent: "Mature, Reassuring" },
  { value: "FGY2WhTYpPnrIDTdsKH5", name: "Laura", gender: "Female", accent: "Quirky, Enthusiast" },
  { value: "SAz9YHcvj6GT2YYXdXww", name: "River", gender: "Neutral", accent: "Relaxed, Informative" },
  { value: "JBFqnCBsd6RMkjVDRZzb", name: "George", gender: "Male", accent: "Warm Storyteller" },
  { value: "IKne3meq5aSn9XLyUdCD", name: "Charlie", gender: "Male", accent: "Deep, Confident" },
  { value: "CwhRBWXzGAHq8TQ4Fs17", name: "Roger", gender: "Male", accent: "Laid-Back, Casual" },
];

interface Props {
  value: string;
  onChange: (value: string) => void;
}

function VoiceModelPicker({ value, onChange }: Props) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 mb-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          ElevenLabs Flash v2.5
        </p>
        <p className="text-[11px] text-slate-400 dark:text-slate-500">
          ~75ms model latency · English + Danish
        </p>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
        {VOICES.map((v) => {
          const selected = v.value === value;
          return (
            <button
              key={v.value}
              type="button"
              onClick={() => onChange(v.value)}
              className={`group relative rounded-xl border text-left transition-all px-3 py-3 pr-9 ${
                selected
                  ? "border-primary-500 bg-primary-50/60 dark:bg-primary-900/20 shadow-sm shadow-primary-500/10"
                  : "border-neutral-200 bg-white dark:bg-white/[0.02] hover:border-slate-300 dark:border-white/[0.10] dark:hover:border-white/[0.10]"
              }`}
              aria-label={`Select ${v.name}`}
            >
              <div className="flex items-center gap-2">
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 ${
                    selected
                      ? "bg-primary-600"
                      : "bg-neutral-100 group-hover:bg-slate-200 dark:bg-white/[0.06] dark:group-hover:bg-white/[0.04]"
                  }`}
                >
                  <Icons.Mic
                    className={`h-3.5 w-3.5 ${selected ? "text-white" : "text-slate-500 dark:text-slate-400"}`}
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <p
                    className={`text-sm font-semibold truncate ${
                      selected ? "text-primary-900" : "text-slate-900 dark:text-white"
                    }`}
                  >
                    {v.name}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {v.gender} · {v.accent}
                  </p>
                </div>
              </div>
              {selected && (
                <Icons.CheckCircle className="absolute top-1/2 -translate-y-1/2 right-2 h-3.5 w-3.5 text-primary-600 dark:text-primary-400" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default VoiceModelPicker;
