"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Coffee,
  Compass,
  ExternalLink,
  IndianRupee,
  Loader2,
  MapPin,
  ShieldCheck,
  Sparkles,
  Terminal,
  Utensils,
} from "lucide-react";
import type {
  CrowdPreference,
  DietaryConstraint,
  Mood,
  PlanApiResponse,
} from "@/lib/schemas";

const MOODS: Array<{ value: Mood; label: string }> = [
  { value: "relaxed", label: "Relaxed" },
  { value: "creative", label: "Creative" },
  { value: "cultural", label: "Cultural" },
  { value: "outdoorsy", label: "Outdoorsy" },
  { value: "social", label: "Social" },
  { value: "adventurous", label: "Adventurous" },
];

const INTEREST_OPTIONS = [
  "coffee",
  "parks",
  "books",
  "art",
  "museum",
  "nature",
  "heritage",
  "walking",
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

export default function PlannerDashboard() {
  const [city, setCity] = useState("Bengaluru");
  const [budgetInr, setBudgetInr] = useState("2500");
  const [availableHours, setAvailableHours] = useState("6");
  const [startTime, setStartTime] = useState("10:00");
  const [mood, setMood] = useState<Mood>("relaxed");
  const [interests, setInterests] = useState<string[]>([
    "coffee",
    "parks",
    "books",
  ]);
  const [dietary, setDietary] = useState<DietaryConstraint>("vegetarian");
  const [crowdPreference, setCrowdPreference] =
    useState<CrowdPreference>("moderate");
  const [notes, setNotes] = useState(
    "Prefer walkable spots with time for a unhurried lunch."
  );

  const [clarifyingAnswers, setClarifyingAnswers] = useState<
    Record<string, string>
  >({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PlanApiResponse | null>(null);
  const [traceOpen, setTraceOpen] = useState(false);

  const toggleInterest = (tag: string) => {
    setInterests((prev) =>
      prev.includes(tag) ? prev.filter((i) => i !== tag) : [...prev, tag]
    );
  };

  const handleSubmit = async (
    e?: React.FormEvent,
    overrideAnswers?: Record<string, string>
  ) => {
    if (e) e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          city,
          budgetInr,
          availableHours,
          startTime,
          mood,
          interests,
          dietary,
          crowdPreference,
          notes,
          clarifyingAnswers: overrideAnswers ?? clarifyingAnswers,
        }),
      });

      const data = (await response.json()) as PlanApiResponse;
      if (!response.ok || data.status === "error") {
        setError(data.error || "Failed to generate your Saturday plan.");
      }
      setResult(data);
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

  const resetExample = () => {
    setCity("Bengaluru");
    setBudgetInr("2500");
    setAvailableHours("6");
    setStartTime("10:00");
    setMood("relaxed");
    setInterests(["coffee", "parks", "books"]);
    setDietary("vegetarian");
    setCrowdPreference("moderate");
    setNotes("Prefer walkable spots with time for a unhurried lunch.");
    setClarifyingAnswers({});
    setError(null);
  };

  const plan = result?.plan;
  const cost = result?.cost;
  const validation = result?.validation;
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
                Grounded in OpenStreetMap places, INR budget checks, and real
                tool traces
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={resetExample}
            className="rounded-lg border border-[#E0D6C3] bg-white px-3 py-1.5 text-xs font-medium text-[#4A433B] hover:bg-[#F5EFE6]"
          >
            Load Example
          </button>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl grid-cols-1 gap-6 px-4 py-6 sm:px-6 lg:grid-cols-12">
        {/* Left column: Preference Form */}
        <section className="lg:col-span-5">
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="space-y-5 rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9] p-5 shadow-sm"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Your Saturday Setup</h2>
              <span className="rounded-full bg-[#F3E9D7] px-2.5 py-0.5 text-[11px] font-medium text-[#8C4A1D]">
                INR Budgeted
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[#574F45]">
                  City
                </span>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="e.g., Bengaluru"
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

            <div>
              <span className="mb-2 block text-xs font-medium text-[#574F45]">
                Mood
              </span>
              <div className="flex flex-wrap gap-2">
                {MOODS.map((m) => (
                  <button
                    key={m.value}
                    type="button"
                    onClick={() => setMood(m.value)}
                    className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                      mood === m.value
                        ? "bg-[#D96B27] text-white"
                        : "border border-[#E0D6C3] bg-white text-[#4A433B] hover:bg-[#F5EFE6]"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="mb-2 block text-xs font-medium text-[#574F45]">
                Interests
              </span>
              <div className="flex flex-wrap gap-2">
                {INTEREST_OPTIONS.map((tag) => {
                  const active = interests.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleInterest(tag)}
                      className={`rounded-full px-3 py-1 text-xs font-medium capitalize transition-colors ${
                        active
                          ? "bg-[#2F6B55] text-white"
                          : "border border-[#E0D6C3] bg-white text-[#4A433B] hover:bg-[#F5EFE6]"
                      }`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[#574F45]">
                  Dietary Constraint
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
                  Crowd Preference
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

            <label className="block">
              <span className="mb-1 block text-xs font-medium text-[#574F45]">
                Extra Notes (optional)
              </span>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Any pace or neighborhood preference..."
                className="w-full rounded-lg border border-[#DDD3C0] bg-white px-3 py-2 text-sm focus:border-[#D96B27] focus:outline-none"
              />
            </label>

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#D96B27] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#C25C1D] disabled:opacity-60"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Planning your Saturday...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  Generate Plan
                </>
              )}
            </button>
          </form>
        </section>

        {/* Right column: Clarifications, Itinerary, Utilisation, Trace */}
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

          {/* Clarifying Questions */}
          {result?.status === "needs_clarification" &&
            result.questions &&
            result.questions.length > 0 && (
              <form
                onSubmit={handleClarifyingSubmit}
                className="space-y-4 rounded-2xl border border-amber-300 bg-amber-50/70 p-5"
              >
                <div className="flex items-center gap-2 text-amber-900">
                  <AlertTriangle className="h-5 w-5 text-amber-600" />
                  <h3 className="text-base font-semibold">
                    Quick clarification needed
                  </h3>
                </div>
                <p className="text-xs text-amber-800">
                  Answer these to build a valid, budget-checked itinerary:
                </p>

                {result.questions.map((q) => (
                  <div key={q.id} className="space-y-1.5">
                    <label className="block text-sm font-medium text-[#1F1D1A]">
                      {q.question}
                    </label>
                    <input
                      type="text"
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
                  className="rounded-xl bg-[#D96B27] px-4 py-2 text-sm font-semibold text-white hover:bg-[#C25C1D]"
                >
                  Continue &amp; Generate Plan
                </button>
              </form>
            )}

          {/* Empty initial state */}
          {!result && !loading && (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#D9CEB8] bg-[#FFFDF9] px-6 py-14 text-center">
              <Compass className="mb-3 h-10 w-10 text-[#D96B27]" />
              <h3 className="text-base font-semibold">
                Ready to plan your Saturday
              </h3>
              <p className="mt-1 max-w-md text-xs text-[#6B6257]">
                We&apos;ve prefilled an example for Bengaluru. Adjust your city,
                budget, mood, or dietary needs and click{" "}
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
                    . All constraints are still deterministically verified.
                  </div>
                </div>
              )}

              {/* Summary & Utilisation */}
              <div className="rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9] p-5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-lg font-semibold">{plan.title}</h2>
                    <p className="mt-0.5 text-xs text-[#6B6257]">
                      {plan.summary}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 border border-emerald-200">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {validation.valid ? "Constraints Verified" : "Repaired"}
                  </span>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {/* Budget Utilisation */}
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

                  {/* Time Utilisation */}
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
                      Includes {plan.totalTravelMinutes}m of travel buffers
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
                        {item.travelBufferMinutes}m travel buffer · est. ₹
                        {item.estimatedTravelCostInr}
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

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#F0E9DA] pt-2.5">
                      <div className="flex flex-wrap gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                            item.verifiedPlace
                              ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                              : "bg-stone-100 text-stone-700 border border-stone-200"
                          }`}
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          {item.source === "osm"
                            ? "Verified OSM Place"
                            : item.verifiedPlace
                              ? "Curated Landmark"
                              : "Fallback Suggestion"}
                        </span>

                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-800">
                          <Coffee className="h-3 w-3" />
                          Hours unverified
                        </span>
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
            </>
          )}

          {/* Collapsible Agent Execution Trace */}
          {result?.trace && result.trace.length > 0 && (
            <div className="rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9] shadow-sm">
              <button
                type="button"
                onClick={() => setTraceOpen((prev) => !prev)}
                className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-semibold text-[#4A433B]"
              >
                <span className="flex items-center gap-2">
                  <Terminal className="h-4 w-4 text-[#D96B27]" />
                  Agent Execution Trace ({result.trace.length} tool events)
                </span>
                {traceOpen ? (
                  <ChevronUp className="h-4 w-4" />
                ) : (
                  <ChevronDown className="h-4 w-4" />
                )}
              </button>

              {traceOpen && (
                <div className="divide-y divide-[#F0E9DA] border-t border-[#F0E9DA] px-4 py-2">
                  {result.trace.map((ev) => (
                    <div
                      key={ev.id}
                      className="flex items-start justify-between gap-3 py-2.5 text-xs"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-[#1F1D1A]">
                            {ev.tool}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-medium uppercase ${
                              ev.status === "ok"
                                ? "bg-emerald-100 text-emerald-800"
                                : ev.status === "fallback"
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-red-100 text-red-800"
                            }`}
                          >
                            {ev.status}
                          </span>
                        </div>
                        <p className="text-[#574F45]">{ev.summary}</p>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] text-[#6B6257]">
                        {ev.durationMs}ms
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
