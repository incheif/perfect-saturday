"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Coffee,
  Compass,
  ExternalLink,
  IndianRupee,
  Loader2,
  MapPin,
  Scale,
  ShieldCheck,
  Sparkles,
  Utensils,
} from "lucide-react";
import type {
  CrowdPreference,
  DietaryConstraint,
  PlanApiResponse,
  TraceEvent,
} from "@/lib/schemas";

const INTEREST_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "trekking", label: "Trekking & Trails" },
  { value: "books", label: "Bookstores" },
  { value: "art", label: "Art Galleries" },
  { value: "uncommon", label: "Uncommon Spots" },
  { value: "music", label: "Live Music" },
  { value: "heritage", label: "Heritage Sites" },
  { value: "workshops", label: "Workshops & Pottery" },
  { value: "street food", label: "Street Food" },
  { value: "markets", label: "Flea & Craft Markets" },
  { value: "hidden gems", label: "Hidden Gems" },
];

const DIETARY_OPTIONS: Array<{ value: DietaryConstraint; label: string }> = [
  { value: "none", label: "No restriction" },
  { value: "vegetarian", label: "Vegetarian" },
  { value: "vegan", label: "Vegan" },
  { value: "jain", label: "Jain" },
  { value: "eggetarian", label: "Eggetarian" },
  { value: "halal", label: "Halal" },
];

const CROWD_OPTIONS: Array<{ value: CrowdPreference; label: string }> = [
  { value: "any", label: "Any crowd" },
  { value: "quiet", label: "Quiet & calm" },
  { value: "moderate", label: "Moderate" },
  { value: "lively", label: "Lively" },
];

const MOOD_QUICK_OPTIONS = [
  "Tired but want something fun",
  "Chill & unhurried",
  "Artsy & curious",
  "Upbeat & social",
  "Offbeat & exploratory",
];

const MODIFY_QUICK_OPTIONS = [
  "Make it more budget-friendly",
  "Swap for quieter spots",
  "Add more food options",
  "Keep it shorter & lighter",
];

const TOOL_LABELS: Record<string, string> = {
  parseUserPreferences: "Understanding your preferences",
  getActivityOptions: "Discovering real activity spots",
  getFoodOptions: "Finding matching food options",
  generatePlan: "Composing your Saturday itinerary",
  estimateCost: "Calculating INR budget & travel",
  validatePlan: "Verifying schedule & constraints",
  repairPlan: "Refining plan to fit constraints",
  generateFallbackPlan: "Building fallback itinerary",
};

export default function PlannerDashboard() {
  const [city, setCity] = useState("");
  const [budgetInr, setBudgetInr] = useState("");
  const [availableHours, setAvailableHours] = useState("");
  const [startTime, setStartTime] = useState("");
  const [interests, setInterests] = useState<string[]>([]);
  const [customInterests, setCustomInterests] = useState<
    Array<{ value: string; label: string }>
  >([]);
  const [customInterestInput, setCustomInterestInput] = useState("");
  const [dietary, setDietary] = useState<DietaryConstraint>("none");
  const [crowdPreference, setCrowdPreference] =
    useState<CrowdPreference>("any");
  const [moodText, setMoodText] = useState("");
  const [inputMode, setInputMode] = useState<"form" | "freetext">("form");
  const [freeTextInput, setFreeTextInput] = useState("");

  const [clarifyingAnswers, setClarifyingAnswers] = useState<
    Record<string, string>
  >({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PlanApiResponse | null>(null);
  const [liveTrace, setLiveTrace] = useState<TraceEvent[]>([]);
  const [modifyInput, setModifyInput] = useState("");

  const fillExample = () => {
    setCity("Bengaluru");
    setBudgetInr("2500");
    setAvailableHours("6");
    setStartTime("10:00");
    setInterests(["books", "art", "street food"]);
    setDietary("vegetarian");
    setCrowdPreference("moderate");
    setMoodText("Tired but want something fun");
    setFreeTextInput(
      "Bengaluru, ₹2500, 6 hours, tired but want something fun with books, art, street food, vegetarian, moderate crowd"
    );
    setClarifyingAnswers({});
    setError(null);
  };

  const toggleInterest = (tag: string) => {
    setInterests((prev) =>
      prev.includes(tag) ? prev.filter((i) => i !== tag) : [...prev, tag]
    );
  };

  const addCustomInterest = () => {
    const trimmed = customInterestInput.trim();
    if (!trimmed) return;
    const value = trimmed.toLowerCase();
    const allOptions = [...INTEREST_OPTIONS, ...customInterests];
    if (!allOptions.some((o) => o.value === value)) {
      setCustomInterests((prev) => [...prev, { value, label: trimmed }]);
    }
    setInterests((prev) => (prev.includes(value) ? prev : [...prev, value]));
    setCustomInterestInput("");
  };

  const upsertTraceEvent = (ev: TraceEvent) => {
    setLiveTrace((prev) => {
      if (ev.status !== "running") {
        // Replace the matching running event for this tool if present
        const runningIdx = prev.findIndex(
          (p) => p.tool === ev.tool && p.status === "running"
        );
        if (runningIdx !== -1) {
          const next = [...prev];
          next[runningIdx] = ev;
          return next;
        }
      }
      return [...prev, ev];
    });
  };

  const handleSubmit = async (
    e?: React.FormEvent,
    overrideAnswers?: Record<string, string>,
    modifyInstruction?: string
  ) => {
    if (e) e.preventDefault();
    const prevPlan = modifyInstruction ? result?.plan : undefined;
    const prevPrefs = modifyInstruction ? result?.preferences : undefined;
    setLoading(true);
    setError(null);
    setResult(null);
    setLiveTrace([]);

    try {
      let payload: Record<string, unknown> = {
        city: prevPrefs?.city ?? city,
        budgetInr: prevPrefs?.budgetInr ?? budgetInr,
        availableHours: prevPrefs
          ? Math.round((prevPrefs.availableMinutes / 60) * 10) / 10
          : availableHours,
        startTime,
        mood: moodText || prevPrefs?.mood || "relaxed",
        interests: interests.length > 0 ? interests : prevPrefs?.interests ?? [],
        dietary: prevPrefs?.dietary ?? dietary,
        crowdPreference: prevPrefs?.crowdPreference ?? crowdPreference,
        notes: moodText || prevPrefs?.notes || "",
        clarifyingAnswers: overrideAnswers ?? clarifyingAnswers,
        ...(modifyInstruction
          ? { modifyInstruction, previousPlan: prevPlan }
          : {}),
      };

      if (inputMode === "freetext" && !modifyInstruction) {
        const trimmed = freeTextInput.trim();
        if (trimmed.startsWith("{")) {
          try {
            payload = {
              ...(JSON.parse(trimmed) as Record<string, unknown>),
              clarifyingAnswers: overrideAnswers ?? clarifyingAnswers,
            };
          } catch {
            payload = {
              freeText: trimmed,
              clarifyingAnswers: overrideAnswers ?? clarifyingAnswers,
            };
          }
        } else {
          payload = {
            freeText: trimmed,
            clarifyingAnswers: overrideAnswers ?? clarifyingAnswers,
          };
        }
      }

      const response = await fetch("/api/plan?stream=1", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok || !response.body) {
        const text = await response.text();
        throw new Error(text || "Failed to connect to planner stream.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split("\n\n");
        buffer = frames.pop() ?? "";

        for (const frame of frames) {
          const lines = frame.split("\n");
          let eventType = "message";
          let dataLine = "";
          for (const line of lines) {
            if (line.startsWith("event: ")) eventType = line.slice(7).trim();
            if (line.startsWith("data: ")) dataLine = line.slice(6);
          }
          if (!dataLine) continue;

          if (eventType === "trace") {
            const ev = JSON.parse(dataLine) as TraceEvent;
            upsertTraceEvent(ev);
          } else if (eventType === "result") {
            const data = JSON.parse(dataLine) as PlanApiResponse;
            if (data.status === "error") {
              setError(data.error || "Failed to generate your Saturday plan.");
            }
            setResult(data);
            if (data.trace?.length) {
              setLiveTrace(data.trace);
            }
          }
        }
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Network error while planning."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleClarifyingSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (clarifyingAnswers.city) setCity(clarifyingAnswers.city);
    if (clarifyingAnswers.budgetInr) setBudgetInr(clarifyingAnswers.budgetInr);
    if (clarifyingAnswers.availableHours)
      setAvailableHours(clarifyingAnswers.availableHours);
    void handleSubmit(undefined, clarifyingAnswers);
  };

  const plan = result?.plan;
  const cost = result?.cost;
  const validation = result?.validation;
  const displayedTrace = liveTrace.length > 0 ? liveTrace : result?.trace ?? [];
  const timeUtilPct =
    plan && result?.preferences
      ? Math.min(
          100,
          Math.round(
            (plan.totalDurationMinutes / result.preferences.availableMinutes) *
              100
          )
        )
      : 0;

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#1F1D1A]">
      <header className="border-b border-[#E6DEC8] bg-[#FFFDF9]">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#D96B27] text-white">
              <Compass className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight sm:text-xl">
                Perfect Saturday Planner
              </h1>
              <p className="text-xs text-[#6B6257]">
                Grounded in OpenStreetMap places, INR budget checks, and live
                streaming tool traces
              </p>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl grid-cols-1 gap-6 px-4 py-6 sm:px-6 lg:grid-cols-12">
        {/* Left column: Preference Form + Counter Questions */}
        <section className="space-y-5 lg:col-span-5">
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="space-y-5 rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9] p-5 shadow-sm"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Your Saturday Setup</h2>
              <div className="flex rounded-lg border border-[#E0D6C3] bg-[#FAF7F2] p-0.5 text-[11px] font-medium">
                <button
                  type="button"
                  onClick={() => setInputMode("form")}
                  className={`rounded-md px-2.5 py-1 ${
                    inputMode === "form"
                      ? "bg-white text-[#1F1D1A] shadow-sm"
                      : "text-[#6B6257]"
                  }`}
                >
                  Guided
                </button>
                <button
                  type="button"
                  onClick={() => setInputMode("freetext")}
                  className={`rounded-md px-2.5 py-1 ${
                    inputMode === "freetext"
                      ? "bg-white text-[#1F1D1A] shadow-sm"
                      : "text-[#6B6257]"
                  }`}
                >
                  Free Text
                </button>
              </div>
            </div>

            {inputMode === "freetext" ? (
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[#574F45]">
                  Describe your Saturday
                </span>
                <textarea
                  rows={5}
                  value={freeTextInput}
                  onChange={(e) => setFreeTextInput(e.target.value)}
                  placeholder="e.g., Bangalore, ₹2000, 4 hours, tired but want to do something fun with music, vegetarian, avoid crowded places"
                  className="w-full rounded-lg border border-[#DDD3C0] bg-white px-3 py-2 text-xs focus:border-[#D96B27] focus:outline-none"
                />
              </label>
            ) : (
              <>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[#574F45]">
                  City
                </span>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="e.g., Bengaluru, Jaipur, Kochi"
                  className="w-full rounded-lg border border-[#DDD3C0] bg-white px-3 py-2 text-sm focus:border-[#D96B27] focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[#574F45]">
                  Budget (INR)
                </span>
                <input
                  type="number"
                  min={0}
                  value={budgetInr}
                  onChange={(e) => setBudgetInr(e.target.value)}
                  placeholder="2500"
                  className="w-full rounded-lg border border-[#DDD3C0] bg-white px-3 py-2 text-sm focus:border-[#D96B27] focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[#574F45]">
                  Available Hours
                </span>
                <input
                  type="number"
                  min={1}
                  max={16}
                  step="0.5"
                  value={availableHours}
                  onChange={(e) => setAvailableHours(e.target.value)}
                  placeholder="6"
                  className="w-full rounded-lg border border-[#DDD3C0] bg-white px-3 py-2 text-sm focus:border-[#D96B27] focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[#574F45]">
                  Start Time
                </span>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full rounded-lg border border-[#DDD3C0] bg-white px-3 py-2 text-sm focus:border-[#D96B27] focus:outline-none"
                />
              </label>
            </div>

            <div className="rounded-xl border border-[#EDE5D4] bg-[#FAF7F2]/60 p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-[#1F1D1A]">
                  Interests (Places &amp; Activities)
                </span>
                <span className="text-[10px] font-medium text-[#2F6B55]">
                  Pick 1+
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[...INTEREST_OPTIONS, ...customInterests].map((opt) => {
                  const active = interests.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => toggleInterest(opt.value)}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                        active
                          ? "bg-[#2F6B55] text-white"
                          : "border border-[#E0D6C3] bg-white text-[#4A433B] hover:bg-[#F5EFE6]"
                      }`}
                    >
                      {active ? "✓ " : ""}
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <div className="mt-2.5 flex gap-2">
                <input
                  type="text"
                  value={customInterestInput}
                  onChange={(e) => setCustomInterestInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addCustomInterest();
                    }
                  }}
                  placeholder="Type your own interest & press Enter..."
                  className="w-full rounded-lg border border-[#DDD3C0] bg-white px-3 py-1.5 text-xs focus:border-[#2F6B55] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={addCustomInterest}
                  className="shrink-0 rounded-lg border border-[#2F6B55] bg-white px-3 py-1.5 text-xs font-medium text-[#2F6B55] hover:bg-[#2F6B55] hover:text-white"
                >
                  Add
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[#574F45]">
                  Dietary Constraint (Hard)
                </span>
                <select
                  value={dietary}
                  onChange={(e) =>
                    setDietary(e.target.value as DietaryConstraint)
                  }
                  className="w-full rounded-lg border border-[#DDD3C0] bg-white px-3 py-2 text-sm focus:border-[#D96B27] focus:outline-none"
                >
                  {DIETARY_OPTIONS.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[#574F45]">
                  Crowd Preference (Soft)
                </span>
                <select
                  value={crowdPreference}
                  onChange={(e) =>
                    setCrowdPreference(e.target.value as CrowdPreference)
                  }
                  className="w-full rounded-lg border border-[#DDD3C0] bg-white px-3 py-2 text-sm focus:border-[#D96B27] focus:outline-none"
                >
                  {CROWD_OPTIONS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="space-y-2">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[#574F45]">
                  Mood *
                </span>
                <textarea
                  rows={2}
                  required
                  minLength={3}
                  value={moodText}
                  onChange={(e) => setMoodText(e.target.value)}
                  placeholder="e.g., Tired but want to do something fun, unhurried pace..."
                  className="w-full rounded-lg border border-[#DDD3C0] bg-white px-3 py-2 text-sm focus:border-[#D96B27] focus:outline-none"
                />
              </label>
              <div className="flex flex-wrap gap-1.5">
                {MOOD_QUICK_OPTIONS.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setMoodText(opt)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      moodText === opt
                        ? "bg-[#D96B27] text-white"
                        : "border border-[#E0D6C3] bg-white text-[#574F45] hover:bg-[#F5EFE6]"
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>
              </>
            )}

            <div className="space-y-2.5">
              <button
                type="submit"
                disabled={loading}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#D96B27] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#C25C1D] disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Streaming Agent Pipeline...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    Generate Plan
                  </>
                )}
              </button>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px] text-[#6B6257]">
                <span>Want to try it quickly?</span>
                <button
                  type="button"
                  onClick={fillExample}
                  className="rounded-md border border-[#E0D6C3] bg-[#FAF7F2] px-2.5 py-1 font-medium text-[#4A433B] hover:bg-[#F3E9D7]"
                >
                  Fill with sample preferences
                </button>
              </div>
            </div>
          </form>

          {/* Counter / Clarifying Questions in Left Section (User Replies Here) */}
          {result?.status === "needs_clarification" &&
            result.questions &&
            result.questions.length > 0 && (
              <form
                onSubmit={handleClarifyingSubmit}
                className="space-y-4 rounded-2xl border border-amber-300 bg-amber-50/80 p-5 shadow-sm"
              >
                <div className="flex items-center gap-2 text-amber-900">
                  <AlertTriangle className="h-5 w-5 text-amber-600" />
                  <h3 className="text-base font-semibold">
                    Quick follow-up questions
                  </h3>
                </div>
                <p className="text-xs text-amber-800">
                  Your other preferences are saved. Reply below to continue:
                </p>

                {result.questions.map((q) => (
                  <div key={q.id} className="space-y-1.5">
                    <label className="block text-sm font-medium text-[#1F1D1A]">
                      {q.question}
                    </label>
                    <input
                      type="text"
                      required
                      value={clarifyingAnswers[q.field] ?? ""}
                      onChange={(e) =>
                        setClarifyingAnswers((prev) => ({
                          ...prev,
                          [q.field]: e.target.value,
                        }))
                      }
                      placeholder={q.placeholder}
                      className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm focus:border-[#D96B27] focus:outline-none"
                    />
                    {q.options && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {q.options.map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() =>
                              setClarifyingAnswers((prev) => ({
                                ...prev,
                                [q.field]: opt,
                              }))
                            }
                            className="rounded-md border border-amber-200 bg-white px-2.5 py-1 text-xs text-amber-900 hover:bg-amber-100"
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-xl bg-[#D96B27] px-4 py-2 text-sm font-semibold text-white hover:bg-[#C25C1D]"
                >
                  Continue &amp; Generate Plan
                </button>
              </form>
            )}

          {/* Modify This Itinerary (Follow-up Prompt in Left Section) */}
          {result?.status === "ok" && plan && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!modifyInput.trim()) return;
                const instruction = modifyInput.trim();
                setModifyInput("");
                void handleSubmit(undefined, undefined, instruction);
              }}
              className="space-y-3 rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9] p-5 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-[#1F1D1A]">
                  <Sparkles className="h-4 w-4 text-[#D96B27]" />
                  Modify This Itinerary
                </h3>
                <span className="text-[11px] text-[#6B6257]">
                  Follow-up prompt
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {MODIFY_QUICK_OPTIONS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => setModifyInput(chip)}
                    className="rounded-full border border-[#E0D6C3] bg-[#FAF7F2] px-2.5 py-1 text-[11px] font-medium text-[#4A433B] hover:bg-[#F3E9D7]"
                  >
                    {chip}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={modifyInput}
                  onChange={(e) => setModifyInput(e.target.value)}
                  placeholder="e.g., Swap the afternoon stop for something quieter or cheaper..."
                  className="w-full rounded-lg border border-[#DDD3C0] bg-white px-3 py-2 text-xs focus:border-[#D96B27] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={loading || !modifyInput.trim()}
                  className="shrink-0 rounded-xl bg-[#D96B27] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C25C1D] disabled:opacity-60"
                >
                  Update Plan
                </button>
              </div>
            </form>
          )}
        </section>

        {/* Right column: Live Thinking Tracker (while running), Itinerary, Utilisation, Trade-offs */}
        <section className="space-y-5 lg:col-span-7">
          {error && (
            <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <div>
                <p className="font-medium">Could not complete request</p>
                <p className="text-xs text-red-700">{error}</p>
              </div>
            </div>
          )}

          {/* Empty initial state */}
          {!result && !loading && displayedTrace.length === 0 && (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#D9CEB8] bg-[#FFFDF9] px-6 py-14 text-center">
              <Compass className="mb-3 h-10 w-10 text-[#D96B27]" />
              <h3 className="text-base font-semibold">
                Ready to plan your Saturday
              </h3>
              <p className="mt-1 max-w-md text-xs text-[#6B6257]">
                Enter your city, budget, available hours, interests, and mood on
                the left, then click{" "}
                <span className="font-medium text-[#1F1D1A]">
                  Generate Plan
                </span>
                .
              </p>
            </div>
          )}

          {/* Plan Result */}
          {result?.status === "ok" && plan && cost && validation && (
            <>
              {/* Partial plan notice */}
              {plan.isPartial && plan.partialReason && (
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <div>
                    <span className="font-semibold">Partial Plan: </span>
                    {plan.partialReason}
                  </div>
                </div>
              )}

              {/* Fallback notice */}
              {(result.fallbacksUsed?.activitiesFallback ||
                result.fallbacksUsed?.foodFallback ||
                result.fallbacksUsed?.llmFallback) && (
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <div>
                    <span className="font-semibold">Fallback active: </span>
                    {[
                      result.fallbacksUsed.activitiesFallback &&
                        "local activity dataset",
                      result.fallbacksUsed.foodFallback &&
                        "local food dataset",
                      result.fallbacksUsed.llmFallback &&
                        "deterministic planner",
                    ]
                      .filter(Boolean)
                      .join(", ")}
                    . Hard constraints remain strictly enforced.
                  </div>
                </div>
              )}

              {/* Summary, Hard vs Soft Constraints, & Utilisation */}
              <div className="rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9] p-5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-lg font-semibold">{plan.title}</h2>
                    <p className="mt-0.5 text-xs text-[#6B6257]">
                      {plan.summary}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {validation.valid ? "Constraints Verified" : "Repaired"}
                  </span>
                </div>

                {plan.hardVsSoftSummary && (
                  <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                    {plan.hardVsSoftSummary.hardConstraints.map((hc) => (
                      <span
                        key={hc}
                        className="rounded-md border border-emerald-200 bg-emerald-50/80 px-2 py-0.5 font-medium text-emerald-900"
                      >
                        Hard: {hc}
                      </span>
                    ))}
                    {plan.hardVsSoftSummary.softPreferences.map((sp) => (
                      <span
                        key={sp}
                        className="rounded-md border border-[#E0D6C3] bg-[#FAF7F2] px-2 py-0.5 text-[#574F45]"
                      >
                        Soft: {sp}
                      </span>
                    ))}
                  </div>
                )}

                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="rounded-xl border border-[#EDE5D4] bg-[#FAF7F2] p-3.5">
                    <div className="flex items-center justify-between text-xs font-medium">
                      <span className="flex items-center gap-1 text-[#574F45]">
                        <IndianRupee className="h-3.5 w-3.5" />
                        Estimated Budget
                      </span>
                      <span>
                        ₹{cost.totalCostInr} / ₹{cost.budgetInr} (
                        {cost.utilizationPercent}%)
                      </span>
                    </div>
                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#E6DEC8]">
                      <div
                        className="h-full rounded-full bg-[#D96B27]"
                        style={{
                          width: `${Math.min(100, cost.utilizationPercent)}%`,
                        }}
                      />
                    </div>
                    <p className="mt-1.5 text-[11px] text-[#6B6257]">
                      Activities ₹{cost.activitiesCostInr} · Food ₹
                      {cost.foodCostInr} · Travel ₹{cost.travelCostInr}
                    </p>
                  </div>

                  <div className="rounded-xl border border-[#EDE5D4] bg-[#FAF7F2] p-3.5">
                    <div className="flex items-center justify-between text-xs font-medium">
                      <span className="flex items-center gap-1 text-[#574F45]">
                        <Clock className="h-3.5 w-3.5" />
                        Time Utilisation
                      </span>
                      <span>
                        {plan.totalDurationMinutes}m /{" "}
                        {result.preferences?.availableMinutes ?? 0}m (
                        {timeUtilPct}%)
                      </span>
                    </div>
                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#E6DEC8]">
                      <div
                        className="h-full rounded-full bg-[#2F6B55]"
                        style={{ width: `${timeUtilPct}%` }}
                      />
                    </div>
                    <p className="mt-1.5 text-[11px] text-[#6B6257]">
                      Includes {plan.totalTravelMinutes}m of proximity-based
                      travel buffers
                    </p>
                  </div>
                </div>
              </div>

              {/* Chronological Timeline */}
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-[#4A433B]">
                  Chronological Itinerary
                </h3>
                {plan.items.map((item) => (
                  <div
                    key={`${item.order}-${item.candidateId}`}
                    className="rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9] p-4 shadow-sm"
                  >
                    {item.travelBufferMinutes > 0 && (
                      <div className="mb-2.5 inline-flex items-center gap-1.5 rounded-md bg-[#F3E9D7] px-2 py-0.5 text-[11px] font-medium text-[#7D4B22]">
                        <Clock className="h-3 w-3" />
                        {item.travelBufferMinutes}m travel buffer
                        {item.distanceFromPrevKm !== undefined &&
                          ` (${item.distanceFromPrevKm} km)`}{" "}
                        · est. ₹{item.estimatedTravelCostInr}
                      </div>
                    )}

                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex items-start gap-3">
                        <div
                          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white ${
                            item.kind === "food"
                              ? "bg-[#2F6B55]"
                              : "bg-[#D96B27]"
                          }`}
                        >
                          {item.kind === "food" ? (
                            <Utensils className="h-4 w-4" />
                          ) : (
                            <MapPin className="h-4 w-4" />
                          )}
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold text-[#D96B27]">
                              {item.startTime} – {item.endTime}
                            </span>
                            <span className="text-[11px] text-[#6B6257]">
                              ({item.durationMinutes} min)
                            </span>
                          </div>
                          <h4 className="text-base font-semibold">
                            {item.name}
                          </h4>
                          <p className="text-xs capitalize text-[#6B6257]">
                            {item.category.replace(/_/g, " ")} ·{" "}
                            {item.crowdLevel} crowd
                          </p>
                        </div>
                      </div>

                      <div className="text-right">
                        <span className="text-sm font-semibold">
                          {item.estimatedCostInr === 0
                            ? "Free"
                            : `~₹${item.estimatedCostInr}`}
                        </span>
                        <p className="text-[10px] text-[#6B6257]">
                          Estimated price
                        </p>
                      </div>
                    </div>

                    <p className="mt-2.5 text-xs leading-relaxed text-[#3B352E]">
                      {item.reason}
                    </p>

                    {item.tradeOffNote && (
                      <div className="mt-2 flex items-start gap-1.5 rounded-lg bg-[#FAF7F2] px-2.5 py-1.5 text-[11px] text-[#574F45]">
                        <Scale className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#D96B27]" />
                        <span>{item.tradeOffNote}</span>
                      </div>
                    )}

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#F0E9DA] pt-2.5">
                      <div className="flex flex-wrap gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                            item.verifiedPlace
                              ? "border border-emerald-200 bg-emerald-50 text-emerald-800"
                              : "border border-stone-200 bg-stone-100 text-stone-700"
                          }`}
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          {item.source === "osm"
                            ? "Verified OSM Place"
                            : item.verifiedPlace
                              ? "Curated Landmark"
                              : "Fallback Suggestion"}
                        </span>

                        {item.hoursVerified && item.openingHours ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-800">
                            <Coffee className="h-3 w-3" />
                            Hours: {item.openingHours}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-800">
                            <Coffee className="h-3 w-3" />
                            Hours unverified
                          </span>
                        )}
                      </div>

                      {item.osmUrl && (
                        <a
                          href={item.osmUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#D96B27] hover:underline"
                        >
                          OpenStreetMap
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Optional Over-Budget Upgrades */}
              {plan.optionalUpgrades && plan.optionalUpgrades.length > 0 && (
                <div className="rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9] p-4 shadow-sm">
                  <div className="mb-2 flex items-center gap-2">
                    <ArrowUpRight className="h-4 w-4 text-[#D96B27]" />
                    <h3 className="text-sm font-semibold text-[#1F1D1A]">
                      Optional Upgrades (Over Remaining Budget)
                    </h3>
                  </div>
                  <div className="space-y-2">
                    {plan.optionalUpgrades.map((up) => (
                      <div
                        key={up.candidateId}
                        className="flex items-start justify-between gap-3 rounded-xl border border-[#EDE5D4] bg-[#FAF7F2] px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-semibold">{up.name}</span>
                          <span className="ml-1.5 text-[11px] capitalize text-[#6B6257]">
                            ({up.category.replace(/_/g, " ")})
                          </span>
                          <p className="mt-0.5 text-[11px] text-[#574F45]">
                            {up.reason}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <span className="font-semibold">
                            ~₹{up.estimatedCostInr}
                          </span>
                          <p className="text-[10px] text-amber-800">
                            +₹{up.extraOverRemainingBudgetInr} over remaining
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {/* Clean Live Agent Progress (shown while running, removed once final result is shown) */}
          {(loading || (result?.status !== "ok" && displayedTrace.length > 0)) && (
            <div className="rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9] p-5 shadow-sm">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#1F1D1A]">
                  {loading ? (
                    <Loader2 className="h-4 w-4 animate-spin text-[#D96B27]" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  )}
                  <span>
                    {loading ? "Agent is planning your Saturday..." : "Clarification check complete"}
                  </span>
                </div>
                <span className="text-[11px] text-[#6B6257]">
                  {displayedTrace.length} step{displayedTrace.length === 1 ? "" : "s"}
                </span>
              </div>

              <div className="space-y-2.5">
                {displayedTrace.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-start justify-between gap-3 rounded-xl border border-[#F0E9DA] bg-[#FAF7F2]/70 px-3.5 py-2.5 text-xs"
                  >
                    <div className="flex items-start gap-2.5">
                      <div className="mt-0.5 shrink-0">
                        {ev.status === "running" ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#D96B27]" />
                        ) : ev.status === "ok" ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        ) : ev.status === "fallback" ? (
                          <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                        ) : (
                          <AlertTriangle className="h-3.5 w-3.5 text-red-600" />
                        )}
                      </div>
                      <div>
                        <div className="font-medium text-[#1F1D1A]">
                          {TOOL_LABELS[ev.tool] ?? ev.tool}
                          {ev.candidateCount !== undefined && (
                            <span className="ml-2 rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-[#574F45] border border-[#E6DEC8]">
                              {ev.candidateCount} options
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px] text-[#6B6257]">
                          {ev.summary}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-[#6B6257]">
                      {ev.status === "running" ? "..." : `${ev.durationMs}ms`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
