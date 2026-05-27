"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Icons } from "@/components/ui";

export type LlmProvider = "openai" | "anthropic";

export interface ModelOption {
  value: string;
  name: string;
  provider: LlmProvider;
  tag: "Recommended" | "Cheap tier" | "Strict-flow";
  blurb: string;
  // Token pricing (per 1M tokens, USD). Source: provider pricing pages.
  inputPerMillion: number;
  outputPerMillion: number;
}

// Catalog stays in lockstep with wispoke-voice/providers/llm.py
// (_OPENAI_MODELS + _ANTHROPIC_MODELS). Keep these two in sync.
const MODELS: ModelOption[] = [
  {
    value: "gpt-4o",
    name: "GPT-4o",
    provider: "openai",
    tag: "Recommended",
    blurb: "Production default. Strong tool-calling, multilingual (en + da), ~300-500ms TTFT.",
    inputPerMillion: 2.5,
    outputPerMillion: 10.0,
  },
  {
    value: "gpt-4o-mini",
    name: "GPT-4o mini",
    provider: "openai",
    tag: "Cheap tier",
    blurb: "Use for utterance classification / cheap turns. Lower nuance on Danish.",
    inputPerMillion: 0.15,
    outputPerMillion: 0.6,
  },
  {
    value: "claude-sonnet-4-5",
    name: "Claude Sonnet 4.5",
    provider: "anthropic",
    tag: "Strict-flow",
    blurb: "Best at following hierarchical instructions (\"never invent times, always confirm\").",
    inputPerMillion: 3.0,
    outputPerMillion: 15.0,
  },
  {
    value: "claude-haiku-4-5",
    name: "Claude Haiku 4.5",
    provider: "anthropic",
    tag: "Cheap tier",
    blurb: "Fast Anthropic fallback. Lower TTFT than Sonnet at the cost of nuance.",
    inputPerMillion: 1.0,
    outputPerMillion: 5.0,
  },
];

interface Props {
  /** Selected provider — filters the visible model list. */
  provider: LlmProvider;
  /** Selected model id (must belong to `provider`). */
  value: string;
  onChange: (value: string) => void;
}

const TAG_STYLES: Record<ModelOption["tag"], string> = {
  Recommended:
    "bg-primary-100 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300",
  "Cheap tier":
    "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300",
  "Strict-flow":
    "bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300",
};

function formatPrice(n: number) {
  return `$${n.toFixed(2)}`;
}

function ModelPicker({ provider, value, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  // Click-outside to close.
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  // Models visible for the current provider only — switching provider in the
  // parent narrows this list.
  const visible = useMemo(() => MODELS.filter((m) => m.provider === provider), [provider]);

  // Resolve the current model; if the stored value belongs to the OTHER
  // provider (stale state after a provider switch), fall back to the first
  // model of the active provider so the picker label stays consistent.
  const current = visible.find((m) => m.value === value) ?? visible[0];

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center gap-3 px-4 py-3 rounded-xl border border-neutral-200 bg-white dark:bg-white/[0.02] dark:border-white/[0.10] hover:border-slate-300 dark:hover:border-white/[0.20] transition-colors text-left"
      >
        <div className="w-8 h-8 rounded-full bg-neutral-100 dark:bg-white/[0.06] flex items-center justify-center flex-shrink-0">
          <Icons.Bot className="h-4 w-4 text-slate-500 dark:text-slate-400" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-0.5">
            <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
              {current?.name ?? "Pick a model"}
            </p>
            {current && (
              <span
                className={`text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded ${TAG_STYLES[current.tag]}`}
              >
                {current.tag}
              </span>
            )}
          </div>
          {current && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {provider === "openai" ? "OpenAI" : "Anthropic"} · in {formatPrice(current.inputPerMillion)}/M · out{" "}
              {formatPrice(current.outputPerMillion)}/M
            </p>
          )}
        </div>
        <Icons.ChevronDown
          className={`h-4 w-4 text-slate-400 transition-transform flex-shrink-0 ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div className="absolute z-20 mt-2 w-full rounded-xl border border-neutral-200 bg-white dark:bg-[#0a1414] dark:border-white/[0.10] shadow-xl overflow-hidden">
          {visible.map((m) => {
            const selected = m.value === current?.value;
            return (
              <button
                key={m.value}
                type="button"
                onClick={() => {
                  onChange(m.value);
                  setOpen(false);
                }}
                className={`w-full text-left px-4 py-3 border-b last:border-b-0 border-neutral-100 dark:border-white/[0.06] transition-colors ${
                  selected
                    ? "bg-primary-50/60 dark:bg-primary-900/15"
                    : "hover:bg-neutral-50 dark:hover:bg-white/[0.03]"
                }`}
              >
                <div className="flex items-start gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">
                        {m.name}
                      </p>
                      <span
                        className={`text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded ${TAG_STYLES[m.tag]}`}
                      >
                        {m.tag}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mb-1.5 leading-relaxed">
                      {m.blurb}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      in {formatPrice(m.inputPerMillion)}/M · out {formatPrice(m.outputPerMillion)}/M tokens
                    </p>
                    <p className="text-[10px] text-slate-400 dark:text-slate-500 font-mono mt-1">
                      {m.value}
                    </p>
                  </div>
                  {selected && (
                    <Icons.CheckCircle className="h-4 w-4 text-primary-600 dark:text-primary-400 flex-shrink-0 mt-1" />
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default ModelPicker;
