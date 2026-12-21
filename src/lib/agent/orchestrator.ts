import { PlanApiResponse, TraceEvent } from "@/lib/schemas";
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

export async function runSaturdayPlannerAgent(
  rawInput: unknown
): Promise<PlanApiResponse> {
  const trace: TraceEvent[] = [];

  // 1. Parse and validate user preferences
  const parsed = await parseUserPreferences(rawInput);
  trace.push(parsed.traceEvent);

  if (parsed.needsClarification || !parsed.preferences) {
    return {
      status: "needs_clarification",
      questions: parsed.questions,
      trace,
    };
  }

  const preferences = parsed.preferences;

  // 2 & 3. Fetch activities and food options concurrently
  const [activityRes, foodRes] = await Promise.all([
    getActivityOptions(preferences),
    getFoodOptions(preferences),
  ]);
  trace.push(activityRes.traceEvent, foodRes.traceEvent);

  const activities = activityRes.candidates;
  const food = foodRes.candidates;
  const allCandidates = [...activities, ...food];

  // 4. Generate itinerary
  const genRes = await generatePlan(preferences, activities, food);
  trace.push(genRes.traceEvent);

  let currentPlan = genRes.plan;
  let llmFallback = genRes.usedFallback;

  // 5. Estimate cost
  let costRes = estimateCost(currentPlan, preferences.budgetInr);
  trace.push(costRes.traceEvent);

  // 6. Deterministic validation
  let valRes = validatePlan(
    currentPlan,
    costRes.cost,
    preferences,
    allCandidates
  );
  trace.push(valRes.traceEvent);

  // 7. Attempt one repair if validation fails, else fallback
  if (!valRes.validation.valid) {
    const repaired = repairPlan(
      currentPlan,
      valRes.validation,
      preferences,
      activities,
      food
    );
    trace.push(repaired.traceEvent);
    currentPlan = repaired.plan;

    costRes = estimateCost(currentPlan, preferences.budgetInr);
    trace.push(costRes.traceEvent);

    valRes = validatePlan(
      currentPlan,
      costRes.cost,
      preferences,
      allCandidates
    );
    trace.push(valRes.traceEvent);

    if (!valRes.validation.valid) {
      const fallback = generateFallbackPlan(preferences, activities, food);
      trace.push(fallback.traceEvent);
      currentPlan = fallback.plan;
      llmFallback = true;

      costRes = estimateCost(currentPlan, preferences.budgetInr);
      trace.push(costRes.traceEvent);

      valRes = validatePlan(
        currentPlan,
        costRes.cost,
        preferences,
        allCandidates
      );
      trace.push(valRes.traceEvent);
    }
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
