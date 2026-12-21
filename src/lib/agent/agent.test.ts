import { describe, it, expect, vi, afterEach } from "vitest";
import { parseUserPreferences } from "@/lib/agent/parse-preferences";
import { estimateCost } from "@/lib/agent/estimate-cost";
import { validatePlan } from "@/lib/agent/validate-plan";
import { repairPlan, generateFallbackPlan } from "@/lib/agent/repair-plan";
import { getActivityOptions } from "@/lib/agent/get-activity-options";
import { getFoodOptions } from "@/lib/agent/get-food-options";
import { generatePlan } from "@/lib/agent/generate-plan";
import { FALLBACK_PLACES } from "@/data/fallback-places";
import { ParsedPreferences, SaturdayPlan } from "@/lib/schemas";

const BASE_PREFS: ParsedPreferences = {
  city: "Bengaluru",
  budgetInr: 1500,
  availableMinutes: 240,
  startTimeMinutes: 600,
  mood: "relaxed",
  interests: ["coffee", "parks"],
  dietary: "vegetarian",
  crowdPreference: "quiet",
  notes: "",
  allowPartial: false,
};

const BLR_ACTIVITIES = FALLBACK_PLACES.filter(
  (p) => p.city === "Bengaluru" && p.kind === "activity"
);
const BLR_FOOD = FALLBACK_PLACES.filter(
  (p) => p.city === "Bengaluru" && p.kind === "food"
);
const ALL_BLR = [...BLR_ACTIVITIES, ...BLR_FOOD];

describe("parseUserPreferences", () => {
  it("asks at most 2 clarifying questions when essential fields are missing", async () => {
    const res = await parseUserPreferences({
      city: "",
      budgetInr: "",
      availableHours: "",
    });
    expect(res.needsClarification).toBe(true);
    expect(res.questions.length).toBeGreaterThan(0);
    expect(res.questions.length).toBeLessThanOrEqual(2);
  });

  it("parses valid preferences and applies defaults", async () => {
    const res = await parseUserPreferences({
      city: "Bengaluru",
      budgetInr: "2500",
      availableHours: "6",
      dietary: "vegan",
      crowdPreference: "quiet",
    });
    expect(res.needsClarification).toBe(false);
    expect(res.preferences?.city).toBe("Bengaluru");
    expect(res.preferences?.budgetInr).toBe(2500);
    expect(res.preferences?.availableMinutes).toBe(360);
    expect(res.preferences?.dietary).toBe("vegan");
  });

  it("parses exact assignment JSON schema (budget, available_time, constraints[])", async () => {
    const res = await parseUserPreferences({
      city: "Bangalore",
      budget: 2000,
      available_time: "4 hours",
      mood: "tired but wants to do something fun",
      interests: ["food", "music", "walks"],
      constraints: ["vegetarian", "avoid crowded places"],
    });
    expect(res.needsClarification).toBe(false);
    expect(res.preferences?.city).toBe("Bangalore");
    expect(res.preferences?.budgetInr).toBe(2000);
    expect(res.preferences?.availableMinutes).toBe(240);
    expect(res.preferences?.mood).toBe("relaxed");
    expect(res.preferences?.dietary).toBe("vegetarian");
    expect(res.preferences?.crowdPreference).toBe("quiet");
  });

  it("parses natural-language freeText input", async () => {
    const res = await parseUserPreferences({
      freeText:
        "Mumbai, ₹1800, 5 hours, tired, vegan, avoid crowded places, art and coffee",
    });
    expect(res.needsClarification).toBe(false);
    expect(res.preferences?.city).toBe("Mumbai");
    expect(res.preferences?.budgetInr).toBe(1800);
    expect(res.preferences?.availableMinutes).toBe(300);
    expect(res.preferences?.dietary).toBe("vegan");
    expect(res.preferences?.crowdPreference).toBe("quiet");
  });
});

describe("estimateCost & validatePlan (budget, duration, constraints)", () => {
  it("flags over-budget plans and repairs them within budget", () => {
    const tightPrefs: ParsedPreferences = { ...BASE_PREFS, budgetInr: 500 };
    const expensivePlan: SaturdayPlan = {
      title: "Expensive Day",
      summary: "Too costly",
      city: "Bengaluru",
      totalDurationMinutes: 200,
      totalTravelMinutes: 20,
      plannerMode: "llm",
      isPartial: false,
      items: [
        {
          order: 1,
          candidateId: "fb-blr-blossoms",
          name: "Blossom Book House",
          kind: "activity",
          category: "bookstore",
          startTime: "10:00",
          endTime: "11:00",
          durationMinutes: 60,
          travelBufferMinutes: 0,
          estimatedCostInr: 450,
          estimatedTravelCostInr: 0,
          reason: "Books",
          source: "fallback",
          verifiedPlace: true,
          priceEstimated: true,
          hoursVerified: false,
          dietaryTags: ["none"],
          crowdLevel: "moderate",
        },
        {
          order: 2,
          candidateId: "fb-blr-green-theory",
          name: "Green Theory",
          kind: "food",
          category: "restaurant",
          startTime: "11:20",
          endTime: "12:35",
          durationMinutes: 75,
          travelBufferMinutes: 20,
          estimatedCostInr: 700,
          estimatedTravelCostInr: 120,
          reason: "Lunch",
          source: "fallback",
          verifiedPlace: true,
          priceEstimated: true,
          hoursVerified: false,
          dietaryTags: ["none", "vegetarian", "vegan", "jain"],
          crowdLevel: "quiet",
        },
      ],
    };

    const cost = estimateCost(expensivePlan, tightPrefs.budgetInr).cost;
    expect(cost.withinBudget).toBe(false);

    const val = validatePlan(expensivePlan, cost, tightPrefs, ALL_BLR).validation;
    expect(val.valid).toBe(false);
    expect(val.checks.budgetOk).toBe(false);

    const repaired = repairPlan(
      expensivePlan,
      val,
      tightPrefs,
      BLR_ACTIVITIES,
      BLR_FOOD
    ).plan;
    const repairedCost = estimateCost(repaired, tightPrefs.budgetInr).cost;
    const repairedVal = validatePlan(
      repaired,
      repairedCost,
      tightPrefs,
      ALL_BLR
    ).validation;
    expect(repairedCost.withinBudget).toBe(true);
    expect(repairedVal.valid).toBe(true);
  });

  it("flags duration overrun and repairs it to fit availableMinutes", () => {
    const shortPrefs: ParsedPreferences = {
      ...BASE_PREFS,
      availableMinutes: 120,
      budgetInr: 3000,
    };
    const longPlan: SaturdayPlan = {
      title: "Too Long",
      summary: "Over 2 hours",
      city: "Bengaluru",
      totalDurationMinutes: 210,
      totalTravelMinutes: 20,
      plannerMode: "llm",
      isPartial: false,
      items: [
        {
          order: 1,
          candidateId: "fb-blr-cubbon",
          name: "Cubbon Park",
          kind: "activity",
          category: "park",
          startTime: "10:00",
          endTime: "11:30",
          durationMinutes: 90,
          travelBufferMinutes: 0,
          estimatedCostInr: 0,
          estimatedTravelCostInr: 0,
          reason: "Walk",
          source: "fallback",
          verifiedPlace: true,
          priceEstimated: true,
          hoursVerified: false,
          dietaryTags: ["none"],
          crowdLevel: "moderate",
        },
        {
          order: 2,
          candidateId: "fb-blr-ngma",
          name: "National Gallery of Modern Art",
          kind: "activity",
          category: "art_gallery",
          startTime: "11:50",
          endTime: "13:20",
          durationMinutes: 90,
          travelBufferMinutes: 20,
          estimatedCostInr: 100,
          estimatedTravelCostInr: 100,
          reason: "Art",
          source: "fallback",
          verifiedPlace: true,
          priceEstimated: true,
          hoursVerified: false,
          dietaryTags: ["none"],
          crowdLevel: "quiet",
        },
      ],
    };

    const cost = estimateCost(longPlan, shortPrefs.budgetInr).cost;
    const val = validatePlan(longPlan, cost, shortPrefs, ALL_BLR).validation;
    expect(val.valid).toBe(false);
    expect(val.checks.durationOk).toBe(false);

    const repaired = repairPlan(
      longPlan,
      val,
      shortPrefs,
      BLR_ACTIVITIES,
      BLR_FOOD
    ).plan;
    expect(repaired.totalDurationMinutes).toBeLessThanOrEqual(
      shortPrefs.availableMinutes
    );
  });

  it("rejects fabricated candidateIds and dietary violations", () => {
    const jainPrefs: ParsedPreferences = { ...BASE_PREFS, dietary: "jain" };
    const badPlan: SaturdayPlan = {
      title: "Bad Refs",
      summary: "Fabricated and wrong diet",
      city: "Bengaluru",
      totalDurationMinutes: 120,
      totalTravelMinutes: 0,
      plannerMode: "llm",
      isPartial: false,
      items: [
        {
          order: 1,
          candidateId: "invented-place-999",
          name: "Hallucinated Cafe",
          kind: "food",
          category: "cafe",
          startTime: "10:00",
          endTime: "11:00",
          durationMinutes: 60,
          travelBufferMinutes: 0,
          estimatedCostInr: 300,
          estimatedTravelCostInr: 0,
          reason: "Coffee",
          source: "osm",
          verifiedPlace: true,
          priceEstimated: true,
          hoursVerified: false,
          dietaryTags: ["none"],
          crowdLevel: "quiet",
        },
      ],
    };

    const cost = estimateCost(badPlan, jainPrefs.budgetInr).cost;
    const val = validatePlan(badPlan, cost, jainPrefs, ALL_BLR).validation;
    expect(val.valid).toBe(false);
    expect(val.checks.candidateRefsOk).toBe(false);
    expect(val.checks.dietaryOk).toBe(false);
  });
});

describe("provider failure & graceful fallbacks", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.GEMINI_API_KEY;
    delete process.env.GROQ_API_KEY;
  });

  it("falls back to local JSON dataset when Overpass API fails", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(
      new Error("Overpass timeout")
    );

    const [actRes, foodRes] = await Promise.all([
      getActivityOptions(BASE_PREFS),
      getFoodOptions(BASE_PREFS),
    ]);

    expect(actRes.usedFallback).toBe(true);
    expect(actRes.candidates.length).toBeGreaterThan(0);
    expect(actRes.traceEvent.status).toBe("fallback");

    expect(foodRes.usedFallback).toBe(true);
    expect(foodRes.candidates.length).toBeGreaterThan(0);
    expect(
      foodRes.candidates.every((c) => c.dietaryTags.includes("vegetarian"))
    ).toBe(true);
  });

  it("falls back to deterministic planner when LLM returns malformed JSON", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.LLM_PROVIDER = "gemini";

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            { content: { parts: [{ text: "NOT VALID JSON AT ALL {{{" }] } },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const genRes = await generatePlan(BASE_PREFS, BLR_ACTIVITIES, BLR_FOOD);
    expect(genRes.usedFallback).toBe(true);
    expect(genRes.plan.plannerMode).toBe("deterministic_fallback");
    expect(genRes.plan.items.length).toBeGreaterThan(0);
    expect(genRes.traceEvent.status).toBe("fallback");
  });

  it("generateFallbackPlan always produces a valid plan", () => {
    const fb = generateFallbackPlan(BASE_PREFS, BLR_ACTIVITIES, BLR_FOOD);
    const cost = estimateCost(fb.plan, BASE_PREFS.budgetInr).cost;
    const val = validatePlan(fb.plan, cost, BASE_PREFS, ALL_BLR).validation;
    expect(val.valid).toBe(true);
  });
});
