import { z } from "zod";
import {
  ParsedPreferences,
  PlaceCandidate,
  SaturdayPlan,
  TraceEvent,
} from "@/lib/schemas";
import { fetchWithTimeoutAndRetry } from "@/lib/utils";
import {
  buildItineraryFromCandidates,
  generateFallbackPlan,
} from "@/lib/agent/repair-plan";

const LLMSelectionSchema = z.object({
  title: z.string().min(3),
  summary: z.string().min(5),
  stops: z
    .array(
      z.object({
        candidateId: z.string(),
        durationMinutes: z.number().int().min(20).max(240),
        reason: z.string().min(5),
        tradeOffNote: z.string().optional(),
      })
    )
    .min(1)
    .max(6),
});

export interface GeneratePlanResult {
  plan: SaturdayPlan;
  usedFallback: boolean;
  traceEvent: TraceEvent;
}

function extractJsonObject(text: string): unknown {
  const trimmed = text.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const raw = fenced ? fenced[1].trim() : trimmed;
  const firstBrace = raw.indexOf("{");
  const lastBrace = raw.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace === -1) {
    throw new Error("No JSON object found in LLM output");
  }
  return JSON.parse(raw.slice(firstBrace, lastBrace + 1));
}

function buildPrompt(
  preferences: ParsedPreferences,
  activities: PlaceCandidate[],
  food: PlaceCandidate[],
  previousPlan?: SaturdayPlan
): string {
  const compactCandidates = [...activities, ...food].map((c) => ({
    id: c.id,
    name: c.name,
    kind: c.kind,
    category: c.category,
    estimatedCostInr: c.estimatedCostInr,
    estimatedDurationMinutes: c.estimatedDurationMinutes,
    dietaryTags: c.dietaryTags,
    crowdLevel: c.crowdLevel,
    distanceFromCenterKm: c.distanceFromCenterKm,
    openingHours: c.openingHours,
    tags: c.tags.slice(0, 4),
  }));

  return [
    `You are a Saturday planner assistant. Select 2 to 4 stops strictly from the provided candidate list.`,
    `NEVER invent places or candidateIds. Every candidateId MUST come from the JSON below.`,
    `Include a meal/cafe break if total time >= 180 minutes, and prefer geographically close stops.`,
    `User preferences:`,
    `- City: ${preferences.city}`,
    `- Hard max budget (including travel): ₹${preferences.budgetInr}`,
    `- Hard max available time (including travel buffers): ${preferences.availableMinutes} minutes`,
    `- Hard dietary constraint: ${preferences.dietary}`,
    `- Soft mood: ${preferences.mood}`,
    `- Soft interests: ${preferences.interests.join(", ")}`,
    `- Soft crowd preference: ${preferences.crowdPreference}`,
    preferences.notes ? `- Notes: ${preferences.notes}` : "",
    preferences.modifyInstruction
      ? `- FOLLOW-UP MODIFICATION REQUEST: "${preferences.modifyInstruction}"`
      : "",
    previousPlan && preferences.modifyInstruction
      ? `- Previous itinerary stops (modify according to request while keeping valid candidateIds): ${JSON.stringify(
          previousPlan.items.map((i) => ({
            candidateId: i.candidateId,
            name: i.name,
            durationMinutes: i.durationMinutes,
          }))
        )}`
      : "",
    ``,
    `Candidates JSON:`,
    JSON.stringify(compactCandidates),
    ``,
    `Return ONLY valid JSON matching:`,
    `{"title":"string","summary":"string","stops":[{"candidateId":"string","durationMinutes":60,"reason":"string","tradeOffNote":"why preferred over alternatives"}]}`,
  ]
    .filter(Boolean)
    .join("\n");
}

async function callGemini(prompt: string): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY not set");
  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  const res = await fetchWithTimeoutAndRetry(
    url,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.3,
          responseMimeType: "application/json",
        },
      }),
    },
    { timeoutMs: 12000, retries: 1 }
  );

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("Empty response from Gemini");
  return text;
}

async function callGroq(prompt: string): Promise<string> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new Error("GROQ_API_KEY not set");
  const model = process.env.GROQ_MODEL || "llama-3.3-70b-versatile";

  const res = await fetchWithTimeoutAndRetry(
    "https://api.groq.com/openai/v1/chat/completions",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.3,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              "You output strictly valid JSON selecting only from provided candidateIds.",
          },
          { role: "user", content: prompt },
        ],
      }),
    },
    { timeoutMs: 12000, retries: 1 }
  );

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content;
  if (!text) throw new Error("Empty response from Groq");
  return text;
}

export async function generatePlan(
  preferences: ParsedPreferences,
  activities: PlaceCandidate[],
  food: PlaceCandidate[],
  previousPlan?: SaturdayPlan
): Promise<GeneratePlanResult> {
  const startedAt = new Date().toISOString();
  const startMs = Date.now();
  const id = `generatePlan-${startMs}`;

  const providerPref = (process.env.LLM_PROVIDER || "auto").toLowerCase();
  const hasGemini = Boolean(process.env.GEMINI_API_KEY);
  const hasGroq = Boolean(process.env.GROQ_API_KEY);

  const providersToTry: Array<"gemini" | "groq"> = [];
  if (providerPref === "gemini" && hasGemini) providersToTry.push("gemini");
  else if (providerPref === "groq" && hasGroq) providersToTry.push("groq");
  else {
    if (hasGemini) providersToTry.push("gemini");
    if (hasGroq) providersToTry.push("groq");
  }

  if (providersToTry.length === 0) {
    const fallback = generateFallbackPlan(preferences, activities, food);
    return {
      plan: fallback.plan,
      usedFallback: true,
      traceEvent: {
        id,
        tool: "generatePlan",
        status: "fallback",
        startedAt,
        durationMs: Math.max(1, Date.now() - startMs),
        candidateCount: fallback.plan.items.length,
        summary:
          "No LLM API key configured; generated plan deterministically from retrieved candidates.",
      },
    };
  }

  const prompt = buildPrompt(preferences, activities, food, previousPlan);
  const allCandidates = [...activities, ...food];
  const candidateMap = new Map(allCandidates.map((c) => [c.id, c]));
  let lastError = "";

  for (const provider of providersToTry) {
    try {
      const rawText =
        provider === "gemini" ? await callGemini(prompt) : await callGroq(prompt);
      const parsedJson = extractJsonObject(rawText);
      const validated = LLMSelectionSchema.parse(parsedJson);

      const selected = validated.stops
        .map((stop) => {
          const candidate = candidateMap.get(stop.candidateId);
          if (!candidate) return null;
          return {
            candidate,
            durationMinutes: stop.durationMinutes,
            reason: stop.reason,
            tradeOffNote: stop.tradeOffNote,
          };
        })
        .filter((s): s is NonNullable<typeof s> => s !== null);

      if (selected.length === 0) {
        throw new Error("LLM selected zero valid candidateIds");
      }

      const plan = buildItineraryFromCandidates(
        selected,
        preferences,
        "llm",
        provider,
        allCandidates
      );
      plan.title = validated.title;
      plan.summary = validated.summary;

      return {
        plan,
        usedFallback: false,
        traceEvent: {
          id,
          tool: "generatePlan",
          status: "ok",
          startedAt,
          durationMs: Math.max(1, Date.now() - startMs),
          candidateCount: plan.items.length,
          summary: `Generated ${plan.items.length}-stop itinerary via ${provider} using retrieved candidates.`,
          metadata: { provider, stops: plan.items.length },
        },
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : "LLM error";
    }
  }

  const fallback = generateFallbackPlan(preferences, activities, food);
  return {
    plan: fallback.plan,
    usedFallback: true,
    traceEvent: {
      id,
      tool: "generatePlan",
      status: "fallback",
      startedAt,
      durationMs: Math.max(1, Date.now() - startMs),
      candidateCount: fallback.plan.items.length,
      summary: `LLM generation failed (${lastError}); used deterministic fallback planner.`,
      metadata: { error: lastError },
    },
  };
}
