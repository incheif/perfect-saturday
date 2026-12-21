import { describe, it, expect, vi, afterEach } from "vitest";
import { runSaturdayPlannerAgent } from "@/lib/agent/orchestrator";
import { agentCache } from "@/lib/agent/cache";
import { TraceEvent } from "@/lib/schemas";

function mockOverpassFailure() {
  vi.spyOn(globalThis, "fetch").mockRejectedValue(
    new Error("Simulated Overpass network failure")
  );
}

function mockOsmSuccessForCity(lat = 26.9124, lon = 75.7873) {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = typeof input === "string" ? input : input.toString();
    if (url.includes("nominatim")) {
      return new Response(
        JSON.stringify([{ lat: String(lat), lon: String(lon), display_name: "Jaipur" }]),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (url.includes("overpass")) {
      return new Response(
        JSON.stringify({
          elements: [
            {
              type: "node",
              id: 1001,
              lat: lat + 0.005,
              lon: lon + 0.005,
              tags: {
                name: "City Heritage Park",
                leisure: "park",
                opening_hours: "Sa 06:00-20:00",
              },
            },
            {
              type: "node",
              id: 1002,
              lat: lat + 0.008,
              lon: lon + 0.004,
              tags: {
                name: "Central Art Museum",
                tourism: "museum",
                opening_hours: "Sa 10:00-18:00",
              },
            },
            {
              type: "node",
              id: 2001,
              lat: lat + 0.006,
              lon: lon + 0.006,
              tags: {
                name: "Bapu Bazaar Veg Cafe",
                amenity: "cafe",
                "diet:vegetarian": "yes",
                "diet:vegan": "yes",
              },
            },
            {
              type: "node",
              id: 2002,
              lat: lat + 0.009,
              lon: lon + 0.007,
              tags: {
                name: "Pink City Heritage Kitchen",
                amenity: "restaurant",
                "diet:vegetarian": "yes",
                "diet:jain": "yes",
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    throw new Error(`Unexpected URL: ${url}`);
  });
}

describe("Agent Evaluation Suite (11 Representative Scenarios)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    agentCache.clear();
    delete process.env.GEMINI_API_KEY;
    delete process.env.GROQ_API_KEY;
  });

  it("Scenario 1: Standard Bengaluru relaxed vegetarian day", async () => {
    mockOverpassFailure();
    const res = await runSaturdayPlannerAgent({
      city: "Bengaluru",
      budgetInr: 2500,
      availableHours: 6,
      mood: "relaxed",
      interests: ["coffee", "parks", "books"],
      dietary: "vegetarian",
      crowdPreference: "moderate",
    });
    expect(res.status).toBe("ok");
    expect(res.validation?.valid).toBe(true);
    expect(res.cost?.withinBudget).toBe(true);
    expect(res.plan?.items.length).toBeGreaterThanOrEqual(2);
    expect(res.plan?.hardVsSoftSummary?.hardConstraints.length).toBeGreaterThan(0);
  });

  it("Scenario 2: Mumbai cultural & art day within budget", async () => {
    mockOverpassFailure();
    const res = await runSaturdayPlannerAgent({
      city: "Mumbai",
      budgetInr: 2000,
      availableHours: 5,
      mood: "cultural",
      interests: ["art", "books"],
      dietary: "vegetarian",
    });
    expect(res.status).toBe("ok");
    expect(res.validation?.valid).toBe(true);
    expect(res.cost?.totalCostInr).toBeLessThanOrEqual(2000);
  });

  it("Scenario 3: New Delhi quiet outdoors & heritage", async () => {
    mockOverpassFailure();
    const res = await runSaturdayPlannerAgent({
      city: "New Delhi",
      budgetInr: 1800,
      availableHours: 5,
      mood: "outdoorsy",
      interests: ["parks", "heritage"],
      crowdPreference: "quiet",
    });
    expect(res.status).toBe("ok");
    expect(res.validation?.valid).toBe(true);
    expect(res.validation?.checks.crowdOk).toBe(true);
  });

  it("Scenario 4: Dynamic non-hardcoded city (Jaipur) via Nominatim + Overpass", async () => {
    mockOsmSuccessForCity(26.9124, 75.7873);
    const res = await runSaturdayPlannerAgent({
      city: "Jaipur",
      budgetInr: 2200,
      availableHours: 5,
      mood: "cultural",
      interests: ["museum", "parks", "coffee"],
      dietary: "vegetarian",
    });
    expect(res.status).toBe("ok");
    expect(res.validation?.valid).toBe(true);
    expect(res.fallbacksUsed?.activitiesFallback).toBe(false);
    expect(res.fallbacksUsed?.foodFallback).toBe(false);
    expect(res.plan?.items.some((i) => i.hoursVerified)).toBe(true);
  });

  it("Scenario 5: Overpass failure falls back gracefully without crashing", async () => {
    mockOverpassFailure();
    const res = await runSaturdayPlannerAgent({
      city: "Kochi",
      budgetInr: 1500,
      availableHours: 4,
      mood: "relaxed",
      interests: ["coffee", "parks"],
    });
    expect(res.status).toBe("ok");
    expect(res.validation?.valid).toBe(true);
    expect(res.fallbacksUsed?.activitiesFallback).toBe(true);
    expect(res.fallbacksUsed?.foodFallback).toBe(true);
  });

  it("Scenario 6: Malformed LLM JSON triggers deterministic fallback + valid plan", async () => {
    process.env.GEMINI_API_KEY = "fake-key";
    process.env.LLM_PROVIDER = "gemini";
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("generativelanguage")) {
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: "broken { json" }] } }],
          }),
          { status: 200 }
        );
      }
      throw new Error("Overpass down");
    });

    const res = await runSaturdayPlannerAgent({
      city: "Bengaluru",
      budgetInr: 2500,
      availableHours: 5,
      dietary: "vegan",
    });
    expect(res.status).toBe("ok");
    expect(res.validation?.valid).toBe(true);
    expect(res.fallbacksUsed?.llmFallback).toBe(true);
  });

  it("Scenario 7: Missing essential inputs trigger 2-3 clarifying questions", async () => {
    const res = await runSaturdayPlannerAgent({
      city: "",
      budgetInr: "",
      availableHours: "6",
    });
    expect(res.status).toBe("needs_clarification");
    expect(res.questions?.length).toBeGreaterThanOrEqual(2);
    expect(res.questions?.length).toBeLessThanOrEqual(3);
  });

  it("Scenario 8: Contradictory preferences (quiet + social) trigger targeted clarification & preserve state", async () => {
    mockOverpassFailure();
    const first = await runSaturdayPlannerAgent({
      city: "Bengaluru",
      budgetInr: 2000,
      availableHours: 5,
      mood: "social",
      crowdPreference: "quiet",
      dietary: "jain",
    });
    expect(first.status).toBe("needs_clarification");
    expect(first.questions?.[0].field).toBe("crowdPriority");

    const followUp = await runSaturdayPlannerAgent({
      city: "Bengaluru",
      budgetInr: 2000,
      availableHours: 5,
      mood: "social",
      crowdPreference: "quiet",
      dietary: "jain",
      clarifyingAnswers: { crowdPriority: "Prioritize Quiet & calm" },
    });
    expect(followUp.status).toBe("ok");
    expect(followUp.preferences?.dietary).toBe("jain");
    expect(followUp.validation?.valid).toBe(true);
  });

  it("Scenario 9: Insufficient budget (₹40 for 6h) produces valid partial plan after clarification", async () => {
    mockOverpassFailure();
    const res = await runSaturdayPlannerAgent({
      city: "Bengaluru",
      budgetInr: 40,
      availableHours: 6,
      dietary: "vegetarian",
      clarifyingAnswers: { partialOrBudget: "Accept free/partial plan" },
    });
    expect(res.status).toBe("ok");
    expect(res.validation?.valid).toBe(true);
    expect(res.cost?.totalCostInr).toBeLessThanOrEqual(40);
    expect(res.plan?.isPartial).toBe(true);
  });

  it("Scenario 10: Strict Jain dietary constraint never includes unverified food", async () => {
    mockOverpassFailure();
    const res = await runSaturdayPlannerAgent({
      city: "Mumbai",
      budgetInr: 2500,
      availableHours: 6,
      dietary: "jain",
    });
    expect(res.status).toBe("ok");
    expect(res.validation?.checks.dietaryOk).toBe(true);
    const foodStops = res.plan?.items.filter((i) => i.kind === "food") ?? [];
    expect(foodStops.every((f) => f.dietaryTags.includes("jain"))).toBe(true);
  });

  it("Scenario 11: Streaming trace emits running and terminal events in real time", async () => {
    mockOverpassFailure();
    const streamed: TraceEvent[] = [];
    const res = await runSaturdayPlannerAgent(
      {
        city: "Hyderabad",
        budgetInr: 2000,
        availableHours: 5,
        dietary: "vegetarian",
      },
      (ev) => streamed.push(ev)
    );
    expect(res.status).toBe("ok");
    expect(streamed.some((e) => e.status === "running")).toBe(true);
    expect(
      streamed.some(
        (e) => e.tool === "validatePlan" && e.status === "ok"
      )
    ).toBe(true);
  });
});
