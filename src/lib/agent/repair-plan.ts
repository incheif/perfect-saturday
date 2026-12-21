import {
  ItineraryItem,
  OptionalUpgrade,
  ParsedPreferences,
  PlaceCandidate,
  SaturdayPlan,
  TraceEvent,
  ValidationResult,
} from "@/lib/schemas";
import {
  estimateTravelBetweenStops,
  formatMinutesToHHMM,
  haversineKm,
} from "@/lib/utils";

function scoreCandidate(
  candidate: PlaceCandidate,
  preferences: ParsedPreferences
): number {
  let score = candidate.score ?? (candidate.verifiedPlace ? 3 : 0);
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
  if (
    preferences.mood === "cultural" &&
    /museum|gallery|heritage|book/.test(text)
  ) {
    score += 3;
  }
  if (preferences.mood === "relaxed" && /park|cafe|garden|book/.test(text)) {
    score += 2;
  }

  return score;
}

function buildTradeOffNote(
  chosen: PlaceCandidate,
  alternatives: PlaceCandidate[]
): string | undefined {
  const runnerUp = alternatives.find(
    (alt) => alt.id !== chosen.id && alt.kind === chosen.kind
  );
  if (!runnerUp) return undefined;

  if (chosen.estimatedCostInr < runnerUp.estimatedCostInr) {
    const diff = runnerUp.estimatedCostInr - chosen.estimatedCostInr;
    return `Preferred over ${runnerUp.name} (~₹${runnerUp.estimatedCostInr}) to save ₹${diff} within your budget.`;
  }
  if (
    chosen.distanceFromCenterKm !== undefined &&
    runnerUp.distanceFromCenterKm !== undefined &&
    chosen.distanceFromCenterKm < runnerUp.distanceFromCenterKm
  ) {
    return `Chosen over ${runnerUp.name} (${runnerUp.distanceFromCenterKm} km away) for closer ${chosen.distanceFromCenterKm} km proximity.`;
  }
  return `Ranked higher than ${runnerUp.name} based on your ${chosen.crowdLevel} crowd and interest match.`;
}

function clusterByProximity<
  T extends { candidate: PlaceCandidate; reason: string; durationMinutes?: number; tradeOffNote?: string },
>(stops: T[]): T[] {
  if (stops.length <= 2) return stops;
  const remaining = [...stops];
  const ordered: T[] = [remaining.shift()!];

  while (remaining.length > 0) {
    const last = ordered[ordered.length - 1].candidate;
    let bestIdx = 0;
    let bestDist = Infinity;

    for (let i = 0; i < remaining.length; i++) {
      const dist =
        haversineKm(
          last.lat,
          last.lon,
          remaining[i].candidate.lat,
          remaining[i].candidate.lon
        ) ?? 999;
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    ordered.push(remaining.splice(bestIdx, 1)[0]);
  }
  return ordered;
}

export function computeOptionalUpgrades(
  selectedIds: Set<string>,
  remainingBudgetInr: number,
  preferences: ParsedPreferences,
  allCandidates: PlaceCandidate[]
): OptionalUpgrade[] {
  return allCandidates
    .filter(
      (c) =>
        !selectedIds.has(c.id) &&
        c.estimatedCostInr > Math.max(0, remainingBudgetInr) &&
        (c.kind === "activity" ||
          preferences.dietary === "none" ||
          c.dietaryTags.includes(preferences.dietary))
    )
    .sort((a, b) => scoreCandidate(b, preferences) - scoreCandidate(a, preferences))
    .slice(0, 3)
    .map((c) => ({
      candidateId: c.id,
      name: c.name,
      kind: c.kind,
      category: c.category,
      estimatedCostInr: c.estimatedCostInr,
      extraOverRemainingBudgetInr: Math.max(
        0,
        c.estimatedCostInr - Math.max(0, remainingBudgetInr)
      ),
      reason: `High-match ${c.category.replace(/_/g, " ")} excluded to stay within your ₹${preferences.budgetInr} hard budget cap.`,
      osmUrl: c.osmUrl,
    }));
}

export function buildItineraryFromCandidates(
  selected: Array<{
    candidate: PlaceCandidate;
    reason: string;
    durationMinutes?: number;
    tradeOffNote?: string;
  }>,
  preferences: ParsedPreferences,
  plannerMode: SaturdayPlan["plannerMode"],
  provider?: string,
  allCandidates: PlaceCandidate[] = []
): SaturdayPlan {
  const clustered = clusterByProximity(selected);
  let cursor = preferences.startTimeMinutes;
  let totalTravelMinutes = 0;
  let totalItemCost = 0;
  const items: ItineraryItem[] = [];

  for (let i = 0; i < clustered.length; i++) {
    const { candidate, reason, durationMinutes, tradeOffNote } = clustered[i];
    const prev = i > 0 ? clustered[i - 1].candidate : undefined;
    const travel =
      i === 0
        ? { minutes: 0, costInr: 0, distanceKm: undefined }
        : estimateTravelBetweenStops(
            prev?.lat,
            prev?.lon,
            candidate.lat,
            candidate.lon,
            preferences.budgetInr
          );

    const duration = durationMinutes ?? candidate.estimatedDurationMinutes;
    cursor += travel.minutes;
    totalTravelMinutes += travel.minutes;
    const startTime = formatMinutesToHHMM(cursor);
    cursor += duration;
    const endTime = formatMinutesToHHMM(cursor);
    totalItemCost += candidate.estimatedCostInr + travel.costInr;

    items.push({
      order: i + 1,
      candidateId: candidate.id,
      name: candidate.name,
      kind: candidate.kind,
      category: candidate.category,
      startTime,
      endTime,
      durationMinutes: duration,
      travelBufferMinutes: travel.minutes,
      estimatedCostInr: candidate.estimatedCostInr,
      estimatedTravelCostInr: travel.costInr,
      distanceFromPrevKm: travel.distanceKm,
      reason,
      tradeOffNote:
        tradeOffNote ?? buildTradeOffNote(candidate, allCandidates),
      source: candidate.source,
      verifiedPlace: candidate.verifiedPlace,
      priceEstimated: candidate.priceEstimated,
      hoursVerified: candidate.hoursVerified,
      openingHours: candidate.openingHours,
      website: candidate.website,
      osmUrl: candidate.osmUrl,
      dietaryTags: candidate.dietaryTags,
      crowdLevel: candidate.crowdLevel,
    });
  }

  const totalDurationMinutes = cursor - preferences.startTimeMinutes;
  const remainingBudgetInr = preferences.budgetInr - totalItemCost;
  const selectedIds = new Set(items.map((i) => i.candidateId));

  const hardConstraints = [
    `Max budget: ₹${preferences.budgetInr}`,
    `Max duration: ${preferences.availableMinutes}m`,
  ];
  if (preferences.dietary !== "none") {
    hardConstraints.push(`Dietary: ${preferences.dietary}`);
  }

  const softPreferences = [
    `Mood: ${preferences.mood}`,
    `Interests: ${preferences.interests.join(", ")}`,
    `Crowd: ${preferences.crowdPreference}`,
  ];

  const isPartial = items.length < 2 && preferences.availableMinutes >= 180;
  const partialReason = isPartial
    ? `Only ${items.length} stop fit within your strict ₹${preferences.budgetInr} budget / ${preferences.dietary} / time constraints.`
    : undefined;

  return {
    title: `A ${preferences.mood} Saturday in ${preferences.city}`,
    summary: `Curated ${items.length}-stop ${preferences.mood} itinerary in ${preferences.city} tailored to ${preferences.interests.join(", ")}.`,
    city: preferences.city,
    items,
    totalDurationMinutes,
    totalTravelMinutes,
    plannerMode,
    provider,
    isPartial,
    partialReason,
    hardVsSoftSummary: { hardConstraints, softPreferences },
    optionalUpgrades: computeOptionalUpgrades(
      selectedIds,
      remainingBudgetInr,
      preferences,
      allCandidates
    ),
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

  const chosen: Array<{
    candidate: PlaceCandidate;
    reason: string;
    durationMinutes?: number;
  }> = [];
  let runningCost = 0;
  let runningMinutes = 0;
  const maxStops = preferences.availableMinutes >= 300 ? 4 : 3;

  const tryAdd = (candidate: PlaceCandidate | undefined, reason: string): boolean => {
    if (!candidate) return false;
    if (chosen.some((c) => c.candidate.id === candidate.id)) return false;
    const prev = chosen.length > 0 ? chosen[chosen.length - 1].candidate : undefined;
    const travel =
      chosen.length === 0
        ? { minutes: 0, costInr: 0 }
        : estimateTravelBetweenStops(
            prev?.lat,
            prev?.lon,
            candidate.lat,
            candidate.lon,
            preferences.budgetInr
          );

    const nextCost = runningCost + candidate.estimatedCostInr + travel.costInr;
    const nextMin =
      runningMinutes + travel.minutes + candidate.estimatedDurationMinutes;

    if (nextCost <= preferences.budgetInr && nextMin <= preferences.availableMinutes) {
      chosen.push({ candidate, reason });
      runningCost = nextCost;
      runningMinutes = nextMin;
      return true;
    }
    return false;
  };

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
      `Meal break fitting your ${preferences.dietary === "none" ? "dining" : preferences.dietary} preference (est. ₹${f1?.estimatedCostInr ?? 400}).`
    );
  }
  if (chosen.length < maxStops) {
    tryAdd(
      a2,
      `Adds afternoon variety while staying within your ${Math.round(preferences.availableMinutes / 60)}h window.`
    );
  }
  if (chosen.length < maxStops) {
    tryAdd(f2, `Relaxed final stop within your remaining budget.`);
  }

  // Last-resort partial plan: pick cheapest free/low-cost activity or food
  if (chosen.length === 0) {
    const cheapest = [...sortedActivities, ...eligibleFood].sort(
      (a, b) => a.estimatedCostInr - b.estimatedCostInr
    )[0];
    if (cheapest && cheapest.estimatedCostInr <= preferences.budgetInr) {
      chosen.push({
        candidate: cheapest,
        durationMinutes: Math.min(
          cheapest.estimatedDurationMinutes,
          preferences.availableMinutes
        ),
        reason: "Partial plan: selected to strictly respect your budget and time limits.",
      });
    } else if (cheapest) {
      // Zero-cost fallback walk if even cheapest exceeds ultra-low budget
      chosen.push({
        candidate: { ...cheapest, estimatedCostInr: 0 },
        durationMinutes: Math.min(60, preferences.availableMinutes),
        reason: "Partial free-walk plan: no paid stops fit your budget.",
      });
    }
  }

  const allCandidates = [...activities, ...food];
  const plan = buildItineraryFromCandidates(
    chosen,
    preferences,
    "deterministic_fallback",
    undefined,
    allCandidates
  );

  return {
    plan,
    traceEvent: {
      id,
      tool: "generateFallbackPlan",
      status: "fallback",
      startedAt,
      durationMs: Math.max(1, Date.now() - startMs),
      candidateCount: plan.items.length,
      summary: `Deterministic fallback built a ${plan.items.length}-stop${plan.isPartial ? " partial" : ""} itinerary (${plan.totalDurationMinutes}m).`,
      metadata: { stops: plan.items.length, isPartial: plan.isPartial },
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

  const computeTotals = (sel: typeof repairedSelection) => {
    let cost = 0;
    let mins = 0;
    sel.forEach((s, idx) => {
      const prev = idx > 0 ? sel[idx - 1].candidate : undefined;
      const travel =
        idx === 0
          ? { minutes: 0, costInr: 0 }
          : estimateTravelBetweenStops(
              prev?.lat,
              prev?.lon,
              s.candidate.lat,
              s.candidate.lon,
              preferences.budgetInr
            );
      cost += s.candidate.estimatedCostInr + travel.costInr;
      mins += travel.minutes + s.durationMinutes;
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
        candidateCount: fallback.plan.items.length,
        summary: `Repair could not salvage draft (${validation.errors[0] ?? "constraint error"}); rebuilt valid itinerary deterministically.`,
      },
    };
  }

  const repairedPlan = buildItineraryFromCandidates(
    repairedSelection,
    preferences,
    "repaired",
    invalidPlan.provider,
    allCandidates
  );

  return {
    plan: repairedPlan,
    traceEvent: {
      id,
      tool: "repairPlan",
      status: "ok",
      startedAt,
      durationMs: Math.max(1, Date.now() - startMs),
      candidateCount: repairedPlan.items.length,
      summary: `Repaired plan to ${repairedPlan.items.length} stops (${repairedPlan.totalDurationMinutes}m) resolving ${validation.errors.length} validation issue(s).`,
    },
  };
}
