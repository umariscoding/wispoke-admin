"use client";

import React from "react";
import { Icons } from "@/components/ui";

export type TtsProvider = "deepgram" | "openai";

export interface VoiceOption {
  /** Provider-specific voice id (Deepgram model name or OpenAI voice name). */
  value: string;
  name: string;
  gender: "Male" | "Female" | "Neutral";
  accent: string;
}

// Catalogs MUST stay in lockstep with
// wispoke-voice/src/wispoke_voice/prompts/voices.py.
// A voice not in the worker's catalog falls back to that provider's default.
const DEEPGRAM_VOICES: VoiceOption[] = [
  { value: "aura-2-thalia-en", name: "Thalia", gender: "Female", accent: "Clear, friendly" },
  { value: "aura-2-andromeda-en", name: "Andromeda", gender: "Female", accent: "Warm, casual" },
  { value: "aura-2-helena-en", name: "Helena", gender: "Female", accent: "Calm, professional" },
  { value: "aura-2-apollo-en", name: "Apollo", gender: "Male", accent: "Confident, friendly" },
  { value: "aura-2-arcas-en", name: "Arcas", gender: "Male", accent: "Natural, smooth" },
  { value: "aura-2-orion-en", name: "Orion", gender: "Male", accent: "Deep, approachable" },
];

const OPENAI_VOICES: VoiceOption[] = [
  { value: "alloy", name: "Alloy", gender: "Neutral", accent: "Balanced, professional" },
  { value: "nova", name: "Nova", gender: "Female", accent: "Warm, friendly" },
  { value: "shimmer", name: "Shimmer", gender: "Female", accent: "Gentle, calm" },
  { value: "coral", name: "Coral", gender: "Female", accent: "Bright, upbeat" },
  { value: "ash", name: "Ash", gender: "Male", accent: "Clear, confident" },
  { value: "onyx", name: "Onyx", gender: "Male", accent: "Deep, authoritative" },
];

export const TTS_VOICES: Record<TtsProvider, VoiceOption[]> = {
  deepgram: DEEPGRAM_VOICES,
  openai: OPENAI_VOICES,
};

export const DEFAULT_VOICE_BY_PROVIDER: Record<TtsProvider, string> = {
  deepgram: "aura-2-thalia-en",
  openai: "alloy",
};

const PROVIDER_BLURB: Record<TtsProvider, string> = {
  deepgram: "Deepgram Aura-2 · lowest latency · English",
  openai: "OpenAI gpt-4o-mini-tts · English (Danish supported)",
};

interface Props {
  provider: TtsProvider;
  value: string;
  onChange: (value: string) => void;
}

function VoiceModelPicker({ provider, value, onChange }: Props) {
  const voices = TTS_VOICES[provider] ?? DEEPGRAM_VOICES;

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 mb-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Voice
        </p>
        <p className="text-[11px] text-slate-400 dark:text-slate-500">{PROVIDER_BLURB[provider]}</p>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
        {voices.map((v) => {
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
