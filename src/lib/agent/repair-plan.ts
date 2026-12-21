import {
  ItineraryItem,
  ParsedPreferences,
  PlaceCandidate,
  SaturdayPlan,
  TraceEvent,
  ValidationResult,
} from "@/lib/schemas";
import { formatMinutesToHHMM } from "@/lib/utils";

const TRAVEL_BUFFER_MIN = 20;
const TRAVEL_COST_INR = 120;

function scoreCandidate(
  candidate: PlaceCandidate,
  preferences: ParsedPreferences
): number {
  let score = candidate.verifiedPlace ? 3 : 0;
  if (candidate.source === "osm") score += 2;

  const text = `${candidate.name} ${candidate.category} ${candidate.tags.join(" ")}`.toLowerCase();
  for (const interest of preferences.interests) {
    if (text.includes(interest.toLowerCase())) {
      score += 4;
    }
  }

  if (
    preferences.crowdPreference !== "any" &&
    candidate.crowdLevel === preferences.crowdPreference
  ) {
    score += 3;
  } else if (
    preferences.crowdPreference === "quiet" &&
    candidate.crowdLevel === "lively"
  ) {
    score -= 10;
  }

  if (preferences.mood === "creative" && /art|book|gallery|cafe/.test(text)) {
    score += 3;
  }
  if (preferences.mood === "outdoorsy" && /park|garden|nature|walk/.test(text)) {
    score += 3;
  }
  if (preferences.mood === "cultural" && /museum|gallery|heritage|book/.test(text)) {
    score += 3;
  }
  if (preferences.mood === "relaxed" && /park|cafe|garden|book/.test(text)) {
    score += 2;
  }

  return score;
}

export function buildItineraryFromCandidates(
  selected: Array<{ candidate: PlaceCandidate; reason: string; durationMinutes?: number }>,
  preferences: ParsedPreferences,
  plannerMode: SaturdayPlan["plannerMode"],
  provider?: string
): SaturdayPlan {
  let cursor = preferences.startTimeMinutes;
  let totalTravelMinutes = 0;
  const items: ItineraryItem[] = [];

  for (let i = 0; i < selected.length; i++) {
    const { candidate, reason, durationMinutes } = selected[i];
    const buffer = i === 0 ? 0 : TRAVEL_BUFFER_MIN;
    const travelCost = i === 0 ? 0 : Math.min(TRAVEL_COST_INR, Math.round(preferences.budgetInr * 0.05));
    const duration = durationMinutes ?? candidate.estimatedDurationMinutes;

    cursor += buffer;
    totalTravelMinutes += buffer;
    const startTime = formatMinutesToHHMM(cursor);
    cursor += duration;
    const endTime = formatMinutesToHHMM(cursor);

    items.push({
      order: i + 1,
      candidateId: candidate.id,
      name: candidate.name,
      kind: candidate.kind,
      category: candidate.category,
      startTime,
      endTime,
      durationMinutes: duration,
      travelBufferMinutes: buffer,
      estimatedCostInr: candidate.estimatedCostInr,
      estimatedTravelCostInr: travelCost,
      reason,
      source: candidate.source,
      verifiedPlace: candidate.verifiedPlace,
      priceEstimated: candidate.priceEstimated,
      hoursVerified: candidate.hoursVerified,
      osmUrl: candidate.osmUrl,
      dietaryTags: candidate.dietaryTags,
      crowdLevel: candidate.crowdLevel,
    });
  }

  const totalDurationMinutes = cursor - preferences.startTimeMinutes;

  return {
    title: `A ${preferences.mood} Saturday in ${preferences.city}`,
    summary: `Curated ${items.length}-stop ${preferences.mood} itinerary in ${preferences.city} tailored to ${preferences.interests.join(", ")}.`,
    city: preferences.city,
    items,
    totalDurationMinutes,
    totalTravelMinutes,
    plannerMode,
    provider,
  };
}

export interface FallbackPlanResult {
  plan: SaturdayPlan;
  traceEvent: TraceEvent;
}

export function generateFallbackPlan(
  preferences: ParsedPreferences,
  activities: PlaceCandidate[],
  food: PlaceCandidate[]
): FallbackPlanResult {
  const startedAt = new Date().toISOString();
  const startMs = Date.now();
  const id = `generateFallbackPlan-${startMs}`;

  const sortedActivities = [...activities].sort(
    (a, b) => scoreCandidate(b, preferences) - scoreCandidate(a, preferences)
  );
  const eligibleFood = food
    .filter(
      (f) =>
        preferences.dietary === "none" ||
        f.dietaryTags.includes(preferences.dietary)
    )
    .sort((a, b) => scoreCandidate(b, preferences) - scoreCandidate(a, preferences));

  const chosen: Array<{ candidate: PlaceCandidate; reason: string }> = [];
  let runningCost = 0;
  let runningMinutes = 0;
  const maxStops = preferences.availableMinutes >= 300 ? 4 : 3;

  const tryAdd = (candidate: PlaceCandidate | undefined, reason: string): boolean => {
    if (!candidate) return false;
    if (chosen.some((c) => c.candidate.id === candidate.id)) return false;
    const buffer = chosen.length === 0 ? 0 : TRAVEL_BUFFER_MIN;
    const travelCost =
      chosen.length === 0
        ? 0
        : Math.min(TRAVEL_COST_INR, Math.round(preferences.budgetInr * 0.05));
    const nextCost = runningCost + candidate.estimatedCostInr + travelCost;
    const nextMin =
      runningMinutes + buffer + candidate.estimatedDurationMinutes;

    if (nextCost <= preferences.budgetInr && nextMin <= preferences.availableMinutes) {
      chosen.push({ candidate, reason });
      runningCost = nextCost;
      runningMinutes = nextMin;
      return true;
    }
    return false;
  };

  // Interleave activity -> food -> activity -> food
  const a1 = sortedActivities[0];
  const f1 = eligibleFood[0];
  const a2 = sortedActivities[1];
  const f2 = eligibleFood[1];

  tryAdd(
    a1,
    `Matches your ${preferences.mood} mood and interest in ${preferences.interests[0] ?? a1?.category ?? "local spots"}.`
  );
  if (chosen.length < maxStops) {
    tryAdd(
      f1,
      `Fits your ${preferences.dietary === "none" ? "dining" : preferences.dietary} preference at an estimated ₹${f1?.estimatedCostInr ?? 400}.`
    );
  }
  if (chosen.length < maxStops) {
    tryAdd(
      a2,
      `Adds variety to your afternoon while staying within your ${Math.round(preferences.availableMinutes / 60)}h window.`
    );
  }
  if (chosen.length < maxStops) {
    tryAdd(
      f2,
      `Relaxed stop to wind down your Saturday within budget.`
    );
  }

  // Last-resort guarantee: pick cheapest single candidate if budget/time is very tight
  if (chosen.length === 0) {
    const cheapest = [...sortedActivities, ...eligibleFood].sort(
      (a, b) => a.estimatedCostInr - b.estimatedCostInr
    )[0];
    if (cheapest) {
      chosen.push({
        candidate: {
          ...cheapest,
          estimatedCostInr: Math.min(cheapest.estimatedCostInr, preferences.budgetInr),
          estimatedDurationMinutes: Math.min(
            cheapest.estimatedDurationMinutes,
            preferences.availableMinutes
          ),
        },
        reason: "Selected to fit your tight time and budget window.",
      });
    }
  }

  const plan = buildItineraryFromCandidates(
    chosen,
    preferences,
    "deterministic_fallback"
  );

  return {
    plan,
    traceEvent: {
      id,
      tool: "generateFallbackPlan",
      status: "fallback",
      startedAt,
      durationMs: Math.max(1, Date.now() - startMs),
      summary: `Deterministic fallback built a ${plan.items.length}-stop itinerary (${plan.totalDurationMinutes}m).`,
      metadata: { stops: plan.items.length },
    },
  };
}

export interface RepairPlanResult {
  plan: SaturdayPlan;
  traceEvent: TraceEvent;
}

export function repairPlan(
  invalidPlan: SaturdayPlan,
  validation: ValidationResult,
  preferences: ParsedPreferences,
  activities: PlaceCandidate[],
  food: PlaceCandidate[]
): RepairPlanResult {
  const startedAt = new Date().toISOString();
  const startMs = Date.now();
  const id = `repairPlan-${startMs}`;

  const allCandidates = [...activities, ...food];
  const candidateMap = new Map(allCandidates.map((c) => [c.id, c]));

  const repairedSelection: Array<{
    candidate: PlaceCandidate;
    reason: string;
    durationMinutes: number;
  }> = [];

  for (const item of invalidPlan.items) {
    let candidate = candidateMap.get(item.candidateId);
    if (!candidate) continue;

    // Fix dietary violation by swapping with a valid food candidate
    if (
      candidate.kind === "food" &&
      preferences.dietary !== "none" &&
      !candidate.dietaryTags.includes(preferences.dietary)
    ) {
      const replacement = food.find(
        (f) =>
          f.dietaryTags.includes(preferences.dietary) &&
          !repairedSelection.some((r) => r.candidate.id === f.id)
      );
      if (replacement) candidate = replacement;
      else continue;
    }

    // Fix crowd violation if quiet preference
    if (
      preferences.crowdPreference === "quiet" &&
      candidate.crowdLevel === "lively"
    ) {
      const quietReplacement = allCandidates.find(
        (c) =>
          c.kind === candidate!.kind &&
          c.crowdLevel !== "lively" &&
          (c.kind === "activity" ||
            preferences.dietary === "none" ||
            c.dietaryTags.includes(preferences.dietary)) &&
          !repairedSelection.some((r) => r.candidate.id === c.id)
      );
      if (quietReplacement) candidate = quietReplacement;
      else continue;
    }

    repairedSelection.push({
      candidate,
      reason: item.reason,
      durationMinutes: Math.min(
        item.durationMinutes,
        candidate.estimatedDurationMinutes
      ),
    });
  }

  // Trim from the end until budget and duration fit
  const travelCostFor = (idx: number) =>
    idx === 0 ? 0 : Math.min(TRAVEL_COST_INR, Math.round(preferences.budgetInr * 0.05));

  const computeTotals = (sel: typeof repairedSelection) => {
    let cost = 0;
    let mins = 0;
    sel.forEach((s, idx) => {
      cost += s.candidate.estimatedCostInr + travelCostFor(idx);
      mins += (idx === 0 ? 0 : TRAVEL_BUFFER_MIN) + s.durationMinutes;
    });
    return { cost, mins };
  };

  while (repairedSelection.length > 1) {
    const { cost, mins } = computeTotals(repairedSelection);
    if (cost <= preferences.budgetInr && mins <= preferences.availableMinutes) {
      break;
    }
    repairedSelection.pop();
  }

  // If still empty or invalid, delegate to deterministic fallback
  const { cost, mins } = computeTotals(repairedSelection);
  if (
    repairedSelection.length === 0 ||
    cost > preferences.budgetInr ||
    mins > preferences.availableMinutes
  ) {
    const fallback = generateFallbackPlan(preferences, activities, food);
    return {
      plan: { ...fallback.plan, plannerMode: "repaired" },
      traceEvent: {
        id,
        tool: "repairPlan",
        status: "fallback",
        startedAt,
        durationMs: Math.max(1, Date.now() - startMs),
        summary: `Repair could not salvage draft (${validation.errors[0] ?? "constraint error"}); rebuilt valid itinerary deterministically.`,
      },
    };
  }

  const repairedPlan = buildItineraryFromCandidates(
    repairedSelection,
    preferences,
    "repaired",
    invalidPlan.provider
  );

  return {
    plan: repairedPlan,
    traceEvent: {
      id,
      tool: "repairPlan",
      status: "ok",
      startedAt,
      durationMs: Math.max(1, Date.now() - startMs),
      summary: `Repaired plan to ${repairedPlan.items.length} stops (${repairedPlan.totalDurationMinutes}m) resolving ${validation.errors.length} validation issue(s).`,
    },
  };
}
