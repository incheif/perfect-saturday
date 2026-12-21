import { PlanApiResponse, SaturdayPlan, TraceEvent } from "@/lib/schemas";
import { parseUserPreferences } from "@/lib/agent/parse-preferences";
import { getActivityOptions } from "@/lib/agent/get-activity-options";
import { getFoodOptions } from "@/lib/agent/get-food-options";
import { generatePlan } from "@/lib/agent/generate-plan";
import { estimateCost } from "@/lib/agent/estimate-cost";
import { validatePlan } from "@/lib/agent/validate-plan";
import {
  generateFallbackPlan,
  repairPlan,
} from "@/lib/agent/repair-plan";
import { TraceEmitter } from "@/lib/utils";

const MAX_REPLAN_ATTEMPTS = 2;

export async function runSaturdayPlannerAgent(
  rawInput: unknown,
  onTrace?: TraceEmitter
): Promise<PlanApiResponse> {
  const trace: TraceEvent[] = [];

  const emit = (ev: TraceEvent, pushToFinal = true) => {
    if (pushToFinal) trace.push(ev);
    onTrace?.(ev);
  };

  const emitRunning = (tool: string, summary: string) => {
    onTrace?.({
      id: `${tool}-running-${Date.now()}`,
      tool,
      status: "running",
      startedAt: new Date().toISOString(),
      durationMs: 0,
      summary,
    });
  };

  // 1. Parse and validate user preferences
  emitRunning("parseUserPreferences", "Validating preferences and checking for gaps or contradictions...");
  const parsed = await parseUserPreferences(rawInput);
  emit(parsed.traceEvent);

  if (parsed.needsClarification || !parsed.preferences) {
    return {
      status: "needs_clarification",
      questions: parsed.questions,
      trace,
    };
  }

  const preferences = parsed.preferences;

  // 2 & 3. Fetch activities and food options concurrently
  emitRunning("getActivityOptions", `Searching real places in ${preferences.city}...`);
  emitRunning("getFoodOptions", `Searching ${preferences.dietary} food spots in ${preferences.city}...`);
  const [activityRes, foodRes] = await Promise.all([
    getActivityOptions(preferences),
    getFoodOptions(preferences),
  ]);
  emit(activityRes.traceEvent);
  emit(foodRes.traceEvent);

  const activities = activityRes.candidates;
  const food = foodRes.candidates;
  const allCandidates = [...activities, ...food];

  // 4. Generate itinerary (supports follow-up modification via previousPlan)
  const rawRecord =
    rawInput && typeof rawInput === "object"
      ? (rawInput as Record<string, unknown>)
      : {};
  const previousPlan = rawRecord.previousPlan as SaturdayPlan | undefined;

  emitRunning("generatePlan", `Selecting and sequencing stops from ${allCandidates.length} candidates...`);
  const genRes = await generatePlan(preferences, activities, food, previousPlan);
  emit(genRes.traceEvent);

  let currentPlan = genRes.plan;
  let llmFallback = genRes.usedFallback;

  // 5. Estimate cost
  emitRunning("estimateCost", "Calculating activity, food, and travel buffer costs in INR...");
  let costRes = estimateCost(currentPlan, preferences.budgetInr);
  emit(costRes.traceEvent);

  // 6. Deterministic validation
  emitRunning("validatePlan", "Checking budget, duration, chronology, dietary, and place references...");
  let valRes = validatePlan(
    currentPlan,
    costRes.cost,
    preferences,
    allCandidates
  );
  emit(valRes.traceEvent);

  // 7. Bounded replanning loop (up to MAX_REPLAN_ATTEMPTS)
  let attempts = 0;
  while (!valRes.validation.valid && attempts < MAX_REPLAN_ATTEMPTS) {
    attempts++;
    emitRunning(
      "repairPlan",
      `Attempting repair #${attempts} for ${valRes.validation.errors.length} validation issue(s)...`
    );
    const repaired = repairPlan(
      currentPlan,
      valRes.validation,
      preferences,
      activities,
      food
    );
    emit(repaired.traceEvent);
    currentPlan = repaired.plan;

    costRes = estimateCost(currentPlan, preferences.budgetInr);
    emit(costRes.traceEvent);

    valRes = validatePlan(
      currentPlan,
      costRes.cost,
      preferences,
      allCandidates
    );
    emit(valRes.traceEvent);
  }

  // Final deterministic fallback if repair loop did not converge
  if (!valRes.validation.valid) {
    emitRunning("generateFallbackPlan", "Building deterministic fallback itinerary...");
    const fallback = generateFallbackPlan(preferences, activities, food);
    emit(fallback.traceEvent);
    currentPlan = fallback.plan;
    llmFallback = true;

    costRes = estimateCost(currentPlan, preferences.budgetInr);
    emit(costRes.traceEvent);

    valRes = validatePlan(
      currentPlan,
      costRes.cost,
      preferences,
      allCandidates
    );
    emit(valRes.traceEvent);
  }

  return {
    status: "ok",
    preferences,
    plan: currentPlan,
    cost: costRes.cost,
    validation: valRes.validation,
    trace,
    fallbacksUsed: {
      activitiesFallback: activityRes.usedFallback,
      foodFallback: foodRes.usedFallback,
      llmFallback,
    },
  };
}
