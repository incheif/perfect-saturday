import {
  CostBreakdown,
  CostBreakdownSchema,
  SaturdayPlan,
  TraceEvent,
} from "@/lib/schemas";

export interface EstimateCostResult {
  cost: CostBreakdown;
  traceEvent: TraceEvent;
}

export function estimateCost(
  plan: SaturdayPlan,
  budgetInr: number
): EstimateCostResult {
  const startedAt = new Date().toISOString();
  const startMs = Date.now();
  const id = `estimateCost-${startMs}`;

  let activitiesCostInr = 0;
  let foodCostInr = 0;
  let travelCostInr = 0;

  for (const item of plan.items) {
    if (item.kind === "activity") {
      activitiesCostInr += item.estimatedCostInr;
    } else {
      foodCostInr += item.estimatedCostInr;
    }
    travelCostInr += item.estimatedTravelCostInr;
  }

  const totalCostInr = activitiesCostInr + foodCostInr + travelCostInr;
  const remainingBudgetInr = budgetInr - totalCostInr;
  const withinBudget = totalCostInr <= budgetInr;
  const utilizationPercent = Math.round((totalCostInr / budgetInr) * 100);

  const cost = CostBreakdownSchema.parse({
    activitiesCostInr,
    foodCostInr,
    travelCostInr,
    totalCostInr,
    budgetInr,
    remainingBudgetInr,
    withinBudget,
    utilizationPercent,
  });

  return {
    cost,
    traceEvent: {
      id,
      tool: "estimateCost",
      status: "ok",
      startedAt,
      durationMs: Math.max(1, Date.now() - startMs),
      summary: `Estimated total ₹${totalCostInr} vs ₹${budgetInr} budget (${utilizationPercent}% utilized).`,
      metadata: {
        activitiesCostInr,
        foodCostInr,
        travelCostInr,
        totalCostInr,
        withinBudget,
      },
    },
  };
}
