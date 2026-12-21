import {
  CostBreakdown,
  ParsedPreferences,
  PlaceCandidate,
  SaturdayPlan,
  TraceEvent,
  ValidationResult,
  ValidationResultSchema,
} from "@/lib/schemas";
import { parseHHMMToMinutes } from "@/lib/utils";

export interface ValidatePlanResult {
  validation: ValidationResult;
  traceEvent: TraceEvent;
}

export function validatePlan(
  plan: SaturdayPlan,
  cost: CostBreakdown,
  preferences: ParsedPreferences,
  allCandidates: PlaceCandidate[]
): ValidatePlanResult {
  const startedAt = new Date().toISOString();
  const startMs = Date.now();
  const id = `validatePlan-${startMs}`;

  const errors: string[] = [];
  const warnings: string[] = [];

  const candidateMap = new Map(allCandidates.map((c) => [c.id, c]));

  // 1. Budget check
  const budgetOk = cost.totalCostInr <= preferences.budgetInr;
  if (!budgetOk) {
    errors.push(
      `Total estimated cost ₹${cost.totalCostInr} exceeds budget ₹${preferences.budgetInr}.`
    );
  }

  // 2. Duration check
  const durationOk = plan.totalDurationMinutes <= preferences.availableMinutes;
  if (!durationOk) {
    errors.push(
      `Total duration ${plan.totalDurationMinutes} min exceeds available ${preferences.availableMinutes} min.`
    );
  }

  // 3. Chronological order check
  let chronologicalOk = true;
  let prevEnd = preferences.startTimeMinutes;
  for (let i = 0; i < plan.items.length; i++) {
    const item = plan.items[i];
    const start = parseHHMMToMinutes(item.startTime, -1);
    const end = parseHHMMToMinutes(item.endTime, -1);
    if (start < 0 || end < 0 || end <= start) {
      chronologicalOk = false;
      errors.push(`Invalid time range on "${item.name}" (${item.startTime}–${item.endTime}).`);
      break;
    }
    if (i > 0 && start < prevEnd + item.travelBufferMinutes) {
      chronologicalOk = false;
      errors.push(
        `Stop "${item.name}" (${item.startTime}) overlaps previous stop or lacks ${item.travelBufferMinutes}m travel buffer.`
      );
      break;
    }
    prevEnd = end;
  }

  // 4. Candidate reference check (no hallucinated places)
  let candidateRefsOk = true;
  for (const item of plan.items) {
    if (!candidateMap.has(item.candidateId)) {
      candidateRefsOk = false;
      errors.push(
        `Item "${item.name}" references unknown candidateId "${item.candidateId}".`
      );
    }
  }

  // 5. Dietary check
  let dietaryOk = true;
  if (preferences.dietary !== "none") {
    for (const item of plan.items) {
      if (item.kind === "food") {
        const candidate = candidateMap.get(item.candidateId);
        const tags = candidate ? candidate.dietaryTags : item.dietaryTags;
        if (!tags.includes(preferences.dietary)) {
          dietaryOk = false;
          errors.push(
            `Food stop "${item.name}" does not satisfy "${preferences.dietary}" dietary constraint.`
          );
        }
      }
    }
  }

  // 6. Crowd constraint check
  let crowdOk = true;
  if (preferences.crowdPreference === "quiet") {
    const hasQuietAlternative = allCandidates.some((c) => c.crowdLevel === "quiet");
    for (const item of plan.items) {
      if (item.crowdLevel === "lively" && hasQuietAlternative) {
        crowdOk = false;
        errors.push(
          `Stop "${item.name}" is marked lively, which conflicts with quiet crowd preference.`
        );
      }
    }
  }

  if (plan.items.some((i) => !i.hoursVerified)) {
    warnings.push(
      "Opening hours are not live-verified; confirm Saturday hours before heading out."
    );
  }

  const valid =
    budgetOk &&
    durationOk &&
    chronologicalOk &&
    dietaryOk &&
    crowdOk &&
    candidateRefsOk;

  const validation = ValidationResultSchema.parse({
    valid,
    errors,
    warnings,
    checks: {
      budgetOk,
      durationOk,
      chronologicalOk,
      dietaryOk,
      crowdOk,
      candidateRefsOk,
    },
  });

  return {
    validation,
    traceEvent: {
      id,
      tool: "validatePlan",
      status: valid ? "ok" : "error",
      startedAt,
      durationMs: Math.max(1, Date.now() - startMs),
      summary: valid
        ? `All deterministic checks passed (${plan.items.length} stops, ₹${cost.totalCostInr}, ${plan.totalDurationMinutes}m).`
        : `Validation failed with ${errors.length} issue(s): ${errors[0]}`,
      metadata: { checks: validation.checks, errorCount: errors.length },
    },
  };
}
