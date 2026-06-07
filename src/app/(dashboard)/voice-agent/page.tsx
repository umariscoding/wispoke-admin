"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { companyApi } from "@/utils/company/api";
import Toggle from "@/components/ui/Toggle";
import { Icons, IOSContentLoader} from "@/components/ui";
import IOSLoader from "@/components/ui/IOSLoader";
import VoiceModelPicker, {
  TtsProvider,
  TTS_VOICES,
  DEFAULT_VOICE_BY_PROVIDER,
} from "@/components/voice-agent/VoiceModelPicker";
import ModelPicker from "@/components/voice-agent/ModelPicker";
import AppointmentFieldsBuilder from "@/components/voice-agent/AppointmentFieldsBuilder";
import TestCallPanel from "@/components/voice-agent/TestCallPanel";
import UpgradeNudge from "@/components/billing/UpgradeNudge";
import ProBadge from "@/components/billing/ProBadge";
import { usePlan } from "@/hooks/usePlan";

type LlmProvider = "openai" | "anthropic";
type Language = "en" | "da";

interface PhoneNumber {
  id: string;
  e164: string;
  country: string;
  region_label: string | null;
  assigned_at: string | null;
}

// US-style display: +1 (760) 824-3715. Non-US: returned as-is.
const formatE164 = (e164: string): string => {
  // US: +1 (NXX) NXX-XXXX
  const us = e164.match(/^\+1(\d{3})(\d{3})(\d{4})$/);
  if (us) return `+1 (${us[1]}) ${us[2]}-${us[3]}`;
  // DK: +45 XX XX XX XX (8 digits, grouped in pairs)
  const dk = e164.match(/^\+45(\d{2})(\d{2})(\d{2})(\d{2})$/);
  if (dk) return `+45 ${dk[1]} ${dk[2]} ${dk[3]} ${dk[4]}`;
  // FR: +33 X XX XX XX XX (9 national digits)
  const fr = e164.match(/^\+33(\d)(\d{2})(\d{2})(\d{2})(\d{2})$/);
  if (fr) return `+33 ${fr[1]} ${fr[2]} ${fr[3]} ${fr[4]} ${fr[5]}`;
  return e164;
};

interface VoiceSettings {
  is_enabled: boolean;
  greeting_message: string;
  business_name: string | null;
  business_type: string | null;
  business_phone: string | null;
  appointment_duration_min: number;
  voice_model: string;
  tts_provider: TtsProvider;
  llm_model: string;
  llm_provider: LlmProvider;
  language: Language;
  timezone: string;
  system_prompt: string | null;
  appointment_fields: string[];
}

const DEFAULT_OPENAI_MODEL = "gpt-4o";
const DEFAULT_ANTHROPIC_MODEL = "claude-sonnet-4-5";

// Is `voiceId` a valid voice for the given TTS provider's catalog?
const isVoiceValidForProvider = (voiceId: string | undefined, provider: TtsProvider): boolean =>
  !!voiceId && TTS_VOICES[provider].some((v) => v.value === voiceId);

// Detect the browser's IANA timezone (e.g. "Asia/Karachi"). Falls back to
// "Europe/Copenhagen" — the same value the DB defaults to — if the runtime
// is too old to support `Intl.DateTimeFormat().resolvedOptions().timeZone`
// (which is essentially universal but not strictly guaranteed by spec).
const detectBrowserTimezone = (): string => {
  if (typeof window === "undefined") return "Europe/Copenhagen";
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Copenhagen";
  } catch {
    return "Europe/Copenhagen";
  }
};

// Apply UI defaults so the saved baseline matches what the form actually
// renders — otherwise the snapshot diff would flag default-fallbacks as
// "unsaved changes" the moment the page loads.
const normalizeSettings = (raw: Partial<VoiceSettings>): VoiceSettings => {
  const provider = (raw.llm_provider as LlmProvider) || "openai";
  // If the saved llm_model belongs to the OTHER provider (stale state after a
  // provider switch), reset to the provider's default so the picker has a
  // valid selection from the start.
  const isOpenAI = provider === "openai";
  const validModel =
    raw.llm_model && (isOpenAI ? raw.llm_model.startsWith("gpt-") : raw.llm_model.startsWith("claude-"))
      ? raw.llm_model
      : isOpenAI
        ? DEFAULT_OPENAI_MODEL
        : DEFAULT_ANTHROPIC_MODEL;
  // Same idea for TTS: if the saved voice doesn't belong to the saved
  // provider's catalog (stale state after a provider switch), reset to that
  // provider's default so the picker always has a valid selection.
  const ttsProvider = (raw.tts_provider as TtsProvider) || "deepgram";
  const validVoice = isVoiceValidForProvider(raw.voice_model, ttsProvider)
    ? (raw.voice_model as string)
    : DEFAULT_VOICE_BY_PROVIDER[ttsProvider];
  return {
    is_enabled: raw.is_enabled ?? false,
    greeting_message: raw.greeting_message ?? "Hello! Thank you for calling. How can I help you today?",
    business_name: raw.business_name ?? null,
    business_type: raw.business_type ?? null,
    business_phone: raw.business_phone ?? null,
    appointment_duration_min: raw.appointment_duration_min ?? 30,
    voice_model: validVoice,
    tts_provider: ttsProvider,
    llm_model: validModel,
    llm_provider: provider,
    language: (raw.language as Language) || "en",
    // Prefer the persisted value; if nothing's saved yet, fall back to the
    // browser's actual timezone instead of a hardcoded one. This means a
    // brand-new tenant in Karachi sees "Asia/Karachi" without ever opening
    // the settings page — and the agent reads back times in their TZ.
    timezone: raw.timezone || detectBrowserTimezone(),
    system_prompt: raw.system_prompt ?? null,
    appointment_fields:
      raw.appointment_fields && raw.appointment_fields.length > 0
        ? raw.appointment_fields
        : ["name", "phone"],
  };
};

const SECTIONS = [
  { id: "agent", label: "Agent", icon: Icons.Bot },
  { id: "voice", label: "Voice", icon: Icons.Mic },
  { id: "fields", label: "Booking fields", icon: Icons.FileText },
] as const;

type SectionId = (typeof SECTIONS)[number]["id"];

const inputCls =
  "w-full rounded-lg border border-neutral-200 dark:border-white/[0.06] bg-white dark:bg-white/[0.02] text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-400 transition-colors";
const labelCls = "text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1.5 block";

export default function VoiceAgentPage() {
  const { isFree } = usePlan();
  const [s, setS] = useState<VoiceSettings | null>(null);
  // Last-saved baseline. `hasChanges` is derived by diffing `s` against this.
  const [baseline, setBaseline] = useState<VoiceSettings | null>(null);
  const [phoneNumbers, setPhoneNumbers] = useState<PhoneNumber[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [activeSection, setActiveSection] = useState<SectionId>("agent");
  const [showTest, setShowTest] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const sectionRefs = useRef<Record<SectionId, HTMLElement | null>>({
    agent: null,
    voice: null,
    fields: null,
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // Fetch settings + phone numbers in parallel. Phone-number failure
        // is non-fatal — the settings UI still works without a number shown.
        const [settingsRes, phonesRes] = await Promise.all([
          companyApi.get("/voice-agent/settings"),
          companyApi.get("/voice-agent/phone-numbers").catch(() => null),
        ]);
        if (cancelled) return;
        const next = normalizeSettings(settingsRes.data);
        setS(next);
        setBaseline(next);
        if (phonesRes?.data?.phone_numbers) {
          setPhoneNumbers(phonesRes.data.phone_numbers);
        }
      } catch (err) {
        console.error(err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const update = useCallback(<K extends keyof VoiceSettings>(field: K, value: VoiceSettings[K]) => {
    setS((prev) => (prev ? { ...prev, [field]: value } : prev));
    setSaveSuccess(false);
  }, []);

  const discard = useCallback(() => {
    if (baseline) setS(baseline);
    setSaveSuccess(false);
  }, [baseline]);

  const save = async () => {
    if (!s) return;
    setSaving(true);
    try {
      await companyApi.put("/voice-agent/settings", s);
      setBaseline(s);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err) {
      console.error(err);
    } finally {
      setSaving(false);
    }
  };

  const hasChanges = useMemo(() => {
    if (!s || !baseline) return false;
    return JSON.stringify(s) !== JSON.stringify(baseline);
  }, [s, baseline]);

  // Scroll spy — observe each section, mark the topmost visible one active.
  useEffect(() => {
    if (!scrollRef.current || loading) return;
    const root = scrollRef.current;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) {
          const id = visible[0].target.getAttribute("data-section") as SectionId | null;
          if (id) setActiveSection(id);
        }
      },
      { root, rootMargin: "-10% 0px -70% 0px", threshold: 0 }
    );

    SECTIONS.forEach((sec) => {
      const el = sectionRefs.current[sec.id];
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, [loading]);

  const scrollToSection = (id: SectionId) => {
    setActiveSection(id);
    sectionRefs.current[id]?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  if (loading || !s) {
    return (
      <IOSContentLoader isLoading={true} message="Loading..." />
    );
  }

  return (
    // Fill the viewport below the dashboard header so only the inner column scrolls.
    <div
      className="flex flex-col -my-6 -mx-4 sm:-mx-6 lg:-mx-8"
      style={{ height: "calc(100vh - 64px)" }}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 lg:px-8 pt-6 pb-4 border-b border-slate-100 dark:border-white/[0.06] flex-shrink-0 bg-neutral-50 dark:bg-transparent">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">Voice Agent</h1>
            {isFree && <ProBadge />}
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            AI phone agent that answers calls and books appointments.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <StatusPill
            enabled={s.is_enabled}
            onToggle={(v) => update("is_enabled", v)}
            disabled={isFree}
          />
          <button
            onClick={() => !isFree && setShowTest(true)}
            disabled={isFree}
            title={isFree ? "Voice agent is a Pro feature" : "Test in your browser"}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 border border-neutral-200 dark:border-white/[0.06] bg-white dark:bg-white/[0.02] rounded-full transition-colors hover:bg-slate-100 dark:hover:bg-white/[0.06] disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-white dark:disabled:hover:bg-white/[0.02]"
          >
            <Icons.Phone className="h-3.5 w-3.5" /> Try it
          </button>
        </div>
      </div>

      {/* Body — sidebar + scrollable form */}
      <div className="flex-1 flex min-h-0 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8">
        <nav className="hidden md:block w-44 flex-shrink-0 pt-6 pr-4 sticky top-0 self-start">
          <ul className="space-y-1">
            {SECTIONS.map((sec) => {
              const Icon = sec.icon;
              const active = activeSection === sec.id;
              return (
                <li key={sec.id}>
                  <button
                    onClick={() => scrollToSection(sec.id)}
                    className={`w-full text-left flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                      active
                        ? "bg-primary-50 dark:bg-primary-900/20 text-primary-700 dark:text-primary-300"
                        : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:bg-white/[0.04]/70 dark:hover:bg-white/[0.04]"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {sec.label}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <div
          ref={scrollRef}
          className="flex-1 min-w-0 overflow-y-auto py-6 pb-32 space-y-6"
        >
          {isFree && <UpgradeNudge feature="Voice agent" />}
          <div
            className={
              isFree
                ? "space-y-6 opacity-50 pointer-events-none select-none"
                : "space-y-6"
            }
            aria-disabled={isFree}
          >
            <PhoneNumberCard
              numbers={phoneNumbers}
              onClaimed={(n) => setPhoneNumbers((prev) => [...prev, n])}
            />
            <AgentSection
              ref={(el) => {
                sectionRefs.current.agent = el;
              }}
              settings={s}
              onUpdate={update}
            />
            <VoiceSection
              ref={(el) => {
                sectionRefs.current.voice = el;
              }}
              voiceModel={s.voice_model}
              ttsProvider={s.tts_provider}
              llmProvider={s.llm_provider}
              llmModel={s.llm_model}
              onUpdate={update}
            />
            <FieldsSection
              ref={(el) => {
                sectionRefs.current.fields = el;
              }}
              fields={s.appointment_fields}
              onUpdate={update}
            />
          </div>
        </div>
      </div>

      {/* Sticky save bar — pinned to viewport bottom, only when there are changes. */}
      {hasChanges && !isFree && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 bg-[#0a1414] text-white rounded-full shadow-2xl shadow-black/30 flex items-center gap-3 pl-5 pr-2 py-2 border border-primary-500/20">
          <span className="text-xs font-medium">Unsaved changes</span>
          <button
            onClick={discard}
            className="text-xs font-medium text-white/60 hover:text-white px-2 py-1 rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/40"
          >
            Discard
          </button>
          <button
            onClick={save}
            disabled={saving}
            className="px-4 py-1.5 text-xs font-semibold text-white bg-primary-600 hover:bg-primary-500 rounded-full transition-colors disabled:opacity-50 flex items-center gap-1.5 min-w-[64px] justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/40 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0a1414]"
          >
            {saving ? <IOSLoader size="sm" color="white" /> : "Save"}
          </button>
        </div>
      )}

      {saveSuccess && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 bg-emerald-600 text-white rounded-full shadow-lg flex items-center gap-2 px-4 py-2">
          <Icons.CheckCircle className="h-4 w-4" />
          <span className="text-xs font-medium">Saved</span>
        </div>
      )}

      <TestCallPanel open={showTest} onClose={() => setShowTest(false)} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sections — each one only re-renders when its own slice of state changes.
// ---------------------------------------------------------------------------

const SectionCard = React.forwardRef<
  HTMLElement,
  { id: SectionId; title: string; subtitle: string; children: React.ReactNode }
>(function SectionCard({ id, title, subtitle, children }, ref) {
  return (
    <section
      ref={ref}
      data-section={id}
      className="bg-white dark:bg-white/[0.02] rounded-xl border border-neutral-200 dark:border-white/[0.06] overflow-hidden scroll-mt-4"
    >
      <div className="px-5 py-4 border-b border-slate-100 dark:border-white/[0.06]">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">{title}</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>
      </div>
      <div className="px-5 py-5">{children}</div>
    </section>
  );
});

interface UpdateFn {
  <K extends keyof VoiceSettings>(field: K, value: VoiceSettings[K]): void;
}

const StatusPill = React.memo(function StatusPill({
  enabled,
  onToggle,
  disabled = false,
}: {
  enabled: boolean;
  onToggle: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div
      className={`flex items-center gap-2.5 pl-3 pr-1 py-1 rounded-full border transition-colors ${
        enabled ? "border-primary-200 dark:border-primary-900/40 bg-primary-50 dark:bg-primary-900/20" : "border-neutral-200 dark:border-white/[0.06] bg-white dark:bg-white/[0.02]"
      } ${disabled ? "opacity-50 pointer-events-none" : ""}`}
      title={
        disabled
          ? "Voice agent is a Pro feature"
          : enabled
          ? "Active — agent answers incoming calls. Toggle off to pause."
          : "Inactive — agent will not answer calls. Toggle on to enable."
      }
    >
      <span
        className={`text-[10px] font-semibold uppercase tracking-wider ${
          enabled ? "text-primary-700 dark:text-primary-300" : "text-slate-400 dark:text-slate-400"
        }`}
      >
        {enabled ? "Active" : "Inactive"}
      </span>
      <Toggle checked={enabled} onChange={onToggle} variant="success" size="sm" />
    </div>
  );
});

// Modal: lists available Telnyx numbers and claims one for this tenant.
// First fetch shows whatever Telnyx's inventory returns; a country/type
// selector lets the user steer toward the region they want (DK, FR).
const COUNTRIES = [
  { code: "US", type: "local", label: "United States — local (+1)" },
  { code: "US", type: "toll_free", label: "United States — toll-free (+1 8xx)" },
  // DK/FR available once the regulatory bundle is approved on Telnyx — re-enable then:
  // { code: "DK", type: "local", label: "Denmark — local (+45)" },
  // { code: "FR", type: "local", label: "France — local (+33)" },
  // { code: "FR", type: "national", label: "France — national (+33 9)" },
];

function ClaimNumberModal({
  onClose,
  onClaimed,
}: {
  onClose: () => void;
  onClaimed: (n: PhoneNumber) => void;
}) {
  const [options, setOptions] = useState<AvailableNumber[]>([]);
  const [loading, setLoading] = useState(true);
  const [countryIdx, setCountryIdx] = useState(0);
  const country = COUNTRIES[countryIdx];
  const [claimingE164, setClaimingE164] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchOptions = useCallback(async (c: (typeof COUNTRIES)[number]) => {
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, string> = {
        country: c.code,
        phone_number_type: c.type,
        limit: "12",
      };
      const res = await companyApi.get("/voice-agent/available-numbers", { params });
      setOptions(res.data?.numbers ?? []);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ||
        "Couldn't load available numbers";
      setError(msg);
      setOptions([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchOptions(COUNTRIES[countryIdx]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [countryIdx]);

  // Close on Escape — standard modal behaviour, easy to add and people expect it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !claimingE164) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, claimingE164]);

  const handleClaim = useCallback(
    async (n: AvailableNumber) => {
      setClaimingE164(n.e164);
      setError(null);
      try {
        const body = {
          e164: n.e164,
          region_label: n.region_label,
          country: n.country,
          phone_number_type: n.type,
        };
        const res = await companyApi.post("/voice-agent/claim-number", body);
        const claimed: PhoneNumber = {
          id: res.data.id,
          e164: res.data.e164,
          country: n.country,
          region_label: res.data.region_label,
          assigned_at: res.data.assigned_at,
        };
        onClaimed(claimed);
      } catch (err: unknown) {
        const status = (err as { response?: { status?: number } })?.response?.status;
        const rawDetail = (
          err as { response?: { data?: { detail?: unknown } } }
        )?.response?.data?.detail;
        // FastAPI 422 returns `detail` as an array of error objects, not a string —
        // coerce to a readable string so React never tries to render the object.
        const detail =
          typeof rawDetail === "string"
            ? rawDetail
            : Array.isArray(rawDetail)
              ? rawDetail
                  .map((e) =>
                    typeof e === "object" && e && "msg" in e
                      ? (e as { msg?: string }).msg
                      : String(e)
                  )
                  .join("; ")
              : undefined;
        if (status === 402) {
          setError(detail || "Number quota reached — upgrade required.");
        } else if (status === 409) {
          setError("You already have a number assigned. Refresh the page.");
        } else if (status === 422) {
          setError(
            "That number can't be ordered on this Telnyx account level. Upgrade Telnyx to Level 2 to order numbers."
          );
        } else {
          setError(detail || "Couldn't claim that number — try another one.");
        }
        setClaimingE164(null);
      }
    },
    [onClaimed]
  );

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/70"
      onClick={() => !claimingE164 && onClose()}
    >
      <div
        className="bg-white dark:bg-[#0a1414] w-full max-w-2xl rounded-2xl shadow-2xl border border-neutral-200 dark:border-white/[0.06] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 dark:border-white/[0.06] flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Pick a phone number
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Inbound calls to this number will be answered by your agent.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={!!claimingE164}
            className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.06] disabled:opacity-50"
            aria-label="Close"
          >
            <Icons.Close className="h-4 w-4" />
          </button>
        </div>

        {/* Country / number-type selector */}
        <div className="px-6 py-3 border-b border-slate-100 dark:border-white/[0.06]">
          <label className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5 block">
            Country
          </label>
          <select
            value={countryIdx}
            onChange={(e) => setCountryIdx(Number(e.target.value))}
            disabled={loading || !!claimingE164}
            className={`${inputCls} disabled:opacity-50`}
          >
            {COUNTRIES.map((c, i) => (
              <option key={`${c.code}-${c.type}`} value={i}>
                {c.label}
              </option>
            ))}
          </select>
        </div>

        {/* List */}
        <div className="max-h-[60vh] overflow-y-auto px-2 py-2">
          {loading ? (
            <div className="flex items-center justify-center py-10">
              <IOSLoader size="md" />
            </div>
          ) : error ? (
            <div className="px-4 py-6 text-center">
              <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>
              <button
                type="button"
                onClick={() => fetchOptions(country)}
                className="mt-3 text-xs font-medium text-primary-600 dark:text-primary-300 hover:underline"
              >
                Try again
              </button>
            </div>
          ) : options.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No numbers available for this selection. Try another.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              {options.map((n) => {
                const isClaimingThis = claimingE164 === n.e164;
                const isDisabled = !!claimingE164;
                return (
                  <li
                    key={n.e164}
                    className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50 dark:hover:bg-white/[0.02] rounded-lg transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-mono text-base font-semibold text-slate-900 dark:text-white tracking-tight">
                        {formatE164(n.e164)}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {n.region_label ?? "—"}
                        {n.monthly_cost != null && (
                          <span className="ml-2">
                            ${n.monthly_cost} {n.currency}/mo
                          </span>
                        )}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleClaim(n)}
                      disabled={isDisabled}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-primary-600 hover:bg-primary-500 rounded-full transition-colors disabled:opacity-50 disabled:hover:bg-primary-600 flex items-center gap-1.5 min-w-[80px] justify-center"
                    >
                      {isClaimingThis ? (
                        <IOSLoader size="sm" color="white" />
                      ) : (
                        "Claim"
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

// Phone-number card: shown above all other sections. This is the "give this
// number to your customers" panel, so it's intentionally the first thing on
// the page and uses a larger, copyable display.
interface AvailableNumber {
  e164: string;
  type: string;
  country: string;
  region_label: string | null;
  monthly_cost: string | null;
  upfront_cost: string | null;
  currency: string | null;
  reservable: boolean;
}

const PhoneNumberCard = React.memo(function PhoneNumberCard({
  numbers,
  onClaimed,
}: {
  numbers: PhoneNumber[];
  onClaimed: (n: PhoneNumber) => void;
}) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showClaim, setShowClaim] = useState(false);

  useEffect(() => {
    if (!copiedId) return;
    const t = setTimeout(() => setCopiedId(null), 1600);
    return () => clearTimeout(t);
  }, [copiedId]);

  const handleCopy = useCallback(async (n: PhoneNumber) => {
    try {
      await navigator.clipboard.writeText(n.e164);
      setCopiedId(n.id);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = n.e164;
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
        setCopiedId(n.id);
      } finally {
        document.body.removeChild(ta);
      }
    }
  }, []);

  if (numbers.length === 0) {
    return (
      <>
        <section className="bg-white dark:bg-white/[0.02] rounded-xl border border-dashed border-neutral-200 dark:border-white/[0.06] px-5 py-5">
          <div className="flex items-start gap-4">
            <div className="h-10 w-10 rounded-full bg-slate-100 dark:bg-white/[0.04] flex items-center justify-center flex-shrink-0">
              <Icons.Phone className="h-4 w-4 text-slate-500 dark:text-slate-400" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-slate-900 dark:text-white">
                Claim a phone number
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Pick an inbound number — your agent answers calls to it.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowClaim(true)}
              className="px-4 py-2 text-xs font-semibold text-white bg-primary-600 hover:bg-primary-500 rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/40 flex-shrink-0"
            >
              Choose a number
            </button>
          </div>
        </section>
        {showClaim && (
          <ClaimNumberModal
            onClose={() => setShowClaim(false)}
            onClaimed={(n) => {
              onClaimed(n);
              setShowClaim(false);
            }}
          />
        )}
      </>
    );
  }

  return (
    <section
      data-section="phone"
      className="bg-white dark:bg-white/[0.02] rounded-xl border border-neutral-200 dark:border-white/[0.06] overflow-hidden"
    >
      <div className="px-5 py-4 border-b border-slate-100 dark:border-white/[0.06]">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
          {numbers.length === 1 ? "Your phone number" : "Your phone numbers"}
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Callers reach your agent at {numbers.length === 1 ? "this number" : "these numbers"}.
        </p>
      </div>
      <ul className="divide-y divide-slate-100 dark:divide-white/[0.06]">
        {numbers.map((n) => {
          const copied = copiedId === n.id;
          return (
            <li key={n.id} className="flex items-center gap-4 px-5 py-4">
              <div className="h-10 w-10 rounded-full bg-primary-50 dark:bg-primary-900/20 flex items-center justify-center flex-shrink-0">
                <Icons.Phone className="h-4 w-4 text-primary-600 dark:text-primary-300" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-mono text-lg font-semibold text-slate-900 dark:text-white tracking-tight">
                  {formatE164(n.e164)}
                </p>
                {n.region_label && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {n.region_label}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => handleCopy(n)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full border border-neutral-200 dark:border-white/[0.06] bg-white dark:bg-white/[0.02] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/40"
                aria-label={copied ? "Copied" : "Copy phone number"}
              >
                {copied ? (
                  <>
                    <Icons.CheckCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    Copied
                  </>
                ) : (
                  <>
                    <Icons.Copy className="h-3.5 w-3.5" />
                    Copy
                  </>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
});

const AgentSection = React.memo(
  React.forwardRef<HTMLElement, { settings: VoiceSettings; onUpdate: UpdateFn }>(
    function AgentSection({ settings: s, onUpdate }, ref) {
      return (
        <SectionCard
          ref={ref}
          id="agent"
          title="Agent"
          subtitle="Tell the agent who it is and how to greet callers."
        >
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className={labelCls}>Business Name</label>
                <input
                  type="text"
                  value={s.business_name || ""}
                  onChange={(e) => onUpdate("business_name", e.target.value)}
                  placeholder="Joe's Plumbing"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Business Type</label>
                <input
                  type="text"
                  value={s.business_type || ""}
                  onChange={(e) => onUpdate("business_type", e.target.value)}
                  placeholder="plumber, electrician..."
                  className={inputCls}
                />
              </div>
            </div>
            <div>
              <label className={labelCls}>Greeting</label>
              <textarea
                value={s.greeting_message}
                onChange={(e) => onUpdate("greeting_message", e.target.value)}
                rows={2}
                placeholder="Hello! Thanks for calling."
                className={`${inputCls} resize-none`}
              />
            </div>
            <div>
              <label className={labelCls}>Custom Instructions</label>
              <p className="text-xs text-slate-400 dark:text-slate-400 -mt-1 mb-1.5">
                Extra rules appended to the default agent prompt.
              </p>
              <textarea
                value={s.system_prompt || ""}
                onChange={(e) => onUpdate("system_prompt", e.target.value)}
                rows={4}
                placeholder="e.g., Always ask if it's an emergency first"
                className={`${inputCls} resize-y`}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className={labelCls}>Appointment Duration</label>
                <select
                  value={s.appointment_duration_min}
                  onChange={(e) => onUpdate("appointment_duration_min", parseInt(e.target.value))}
                  className={inputCls}
                >
                  {[15, 30, 45, 60, 90, 120].map((d) => (
                    <option key={d} value={d}>
                      {d} minutes
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>Language</label>
                <select
                  value={s.language}
                  onChange={(e) => onUpdate("language", e.target.value as Language)}
                  className={inputCls}
                >
                  <option value="en">English</option>
                  <option value="da">Danish (dansk)</option>
                </select>
              </div>
            </div>
            {/* Timezone is auto-detected from the browser at page load
                (see `normalizeSettings` -> Intl.DateTimeFormat) and persisted
                silently. We don't surface it as a user-facing field because
                most owners don't know what an IANA name is. */}
          </div>
        </SectionCard>
      );
    }
  )
);

const VoiceSection = React.memo(
  React.forwardRef<
    HTMLElement,
    {
      voiceModel: string;
      ttsProvider: TtsProvider;
      llmProvider: LlmProvider;
      llmModel: string;
      onUpdate: UpdateFn;
    }
  >(function VoiceSection({ voiceModel, ttsProvider, llmProvider, llmModel, onUpdate }, ref) {
    const handleVoiceChange = useMemo(
      () => (v: string) => onUpdate("voice_model", v),
      [onUpdate]
    );
    const handleModelChange = useMemo(
      () => (v: string) => onUpdate("llm_model", v),
      [onUpdate]
    );
    const handleProviderChange = (next: LlmProvider) => {
      // Switching providers also resets llm_model — the previous model id
      // belongs to the wrong provider and would otherwise be invalid.
      onUpdate("llm_provider", next);
      onUpdate(
        "llm_model",
        next === "openai" ? DEFAULT_OPENAI_MODEL : DEFAULT_ANTHROPIC_MODEL
      );
    };
    const handleTtsProviderChange = (next: TtsProvider) => {
      // Switching TTS provider resets voice_model — voice ids are provider-
      // specific (an Aura model name isn't a valid OpenAI voice and vice versa).
      onUpdate("tts_provider", next);
      onUpdate("voice_model", DEFAULT_VOICE_BY_PROVIDER[next]);
    };
    return (
      <SectionCard
        ref={ref}
        id="voice"
        title="Voice & Model"
        subtitle="Pick the AI model that powers the conversation and the voice your callers will hear."
      >
        <div className="space-y-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
              LLM Provider
            </p>
            <div className="inline-flex rounded-full border border-neutral-200 dark:border-white/[0.10] bg-white dark:bg-white/[0.02] p-1 gap-0.5">
              {(["openai", "anthropic"] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => handleProviderChange(p)}
                  className={`px-4 py-1.5 text-xs font-medium rounded-full transition-all ${
                    llmProvider === p
                      ? "bg-primary-600 text-white shadow-sm shadow-primary-600/25"
                      : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100"
                  }`}
                >
                  {p === "openai" ? "OpenAI" : "Anthropic"}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
              Model
            </p>
            <ModelPicker provider={llmProvider} value={llmModel} onChange={handleModelChange} />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
              Voice Provider
            </p>
            <div className="inline-flex rounded-full border border-neutral-200 dark:border-white/[0.10] bg-white dark:bg-white/[0.02] p-1 gap-0.5">
              {(["deepgram", "openai"] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => handleTtsProviderChange(p)}
                  className={`px-4 py-1.5 text-xs font-medium rounded-full transition-all ${
                    ttsProvider === p
                      ? "bg-primary-600 text-white shadow-sm shadow-primary-600/25"
                      : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100"
                  }`}
                >
                  {p === "deepgram" ? "Deepgram (fastest)" : "OpenAI"}
                </button>
              ))}
            </div>
          </div>
          <div>
            <VoiceModelPicker provider={ttsProvider} value={voiceModel} onChange={handleVoiceChange} />
          </div>
        </div>
      </SectionCard>
    );
  })
);

const FieldsSection = React.memo(
  React.forwardRef<HTMLElement, { fields: string[]; onUpdate: UpdateFn }>(
    function FieldsSection({ fields, onUpdate }, ref) {
      const handleChange = useMemo(
        () => (v: string[]) => onUpdate("appointment_fields", v),
        [onUpdate]
      );
      return (
        <SectionCard
          ref={ref}
          id="fields"
          title="Booking fields"
          subtitle="Information the agent collects before confirming a booking."
        >
          <AppointmentFieldsBuilder
            value={fields && fields.length > 0 ? fields : ["name", "phone"]}
            onChange={handleChange}
          />
        </SectionCard>
      );
    }
  )
);

