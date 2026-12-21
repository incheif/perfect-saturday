import {
  ClarifyingQuestion,
  CrowdPreference,
  Mood,
  MoodSchema,
  ParsedPreferences,
  ParsedPreferencesSchema,
  PlanRequestInput,
  PlanRequestInputSchema,
  TraceEvent,
} from "@/lib/schemas";
import { parseHHMMToMinutes } from "@/lib/utils";

export interface ParsePreferencesResult {
  needsClarification: boolean;
  questions: ClarifyingQuestion[];
  preferences?: ParsedPreferences;
  traceEvent: TraceEvent;
}

function normalizeMood(rawMood: string): Mood {
  const lower = rawMood.trim().toLowerCase();
  const parsed = MoodSchema.safeParse(lower);
  if (parsed.success) return parsed.data;
  if (lower.includes("art") || lower.includes("book")) return "creative";
  if (lower.includes("nature") || lower.includes("park")) return "outdoorsy";
  if (lower.includes("friend") || lower.includes("lively")) return "social";
  if (lower.includes("museum") || lower.includes("history")) return "cultural";
  if (lower.includes("explore") || lower.includes("thrill")) return "adventurous";
  return "relaxed";
}

function parsePositiveNumber(val: unknown): number | null {
  if (typeof val === "number" && Number.isFinite(val) && val > 0) return val;
  if (typeof val === "string") {
    const cleaned = val.replace(/[^0-9.]/g, "");
    if (!cleaned) return null;
    const n = Number(cleaned);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

export async function parseUserPreferences(
  rawInput: unknown
): Promise<ParsePreferencesResult> {
  const startedAt = new Date().toISOString();
  const startMs = Date.now();
  const id = `parseUserPreferences-${startMs}`;

  const parsedRaw = PlanRequestInputSchema.safeParse(rawInput ?? {});
  if (!parsedRaw.success) {
    return {
      needsClarification: true,
      questions: [
        {
          id: "q-city",
          field: "city",
          question: "Which city in India are you planning your Saturday in?",
          placeholder: "e.g., Bengaluru, Mumbai, New Delhi",
          options: ["Bengaluru", "Mumbai", "New Delhi", "Hyderabad", "Pune"],
        },
        {
          id: "q-budget",
          field: "budgetInr",
          question: "What is your total budget in INR for the day?",
          placeholder: "e.g., 2500",
          options: ["1000", "2500", "4000", "6000"],
        },
      ],
      traceEvent: {
        id,
        tool: "parseUserPreferences",
        status: "ok",
        startedAt,
        durationMs: Math.max(1, Date.now() - startMs),
        summary: "Input payload incomplete; requested up to 2 clarifying questions.",
      },
    };
  }

  const input: PlanRequestInput = parsedRaw.data;
  const answers = input.clarifyingAnswers ?? {};

  const city = (answers.city ?? input.city ?? "").trim();
  let budgetInr = parsePositiveNumber(answers.budgetInr ?? input.budgetInr);
  const availableHours = parsePositiveNumber(
    answers.availableHours ?? input.availableHours
  );
  const normalizedMood = normalizeMood(input.mood ?? "relaxed");
  let crowdPreference: CrowdPreference = input.crowdPreference ?? "any";
  let allowPartial = false;

  // Apply follow-up answers while preserving existing preferences
  if (answers.crowdPriority) {
    const cp = answers.crowdPriority.toLowerCase();
    if (cp.includes("quiet")) crowdPreference = "quiet";
    else if (cp.includes("lively") || cp.includes("social"))
      crowdPreference = "lively";
    else crowdPreference = "moderate";
  }

  if (answers.partialOrBudget) {
    const pb = answers.partialOrBudget.toLowerCase();
    if (pb.includes("partial") || pb.includes("free")) {
      allowPartial = true;
    } else {
      const maybeNum = parsePositiveNumber(answers.partialOrBudget);
      if (maybeNum !== null) budgetInr = maybeNum;
    }
  }

  const questions: ClarifyingQuestion[] = [];

  if (city.length < 2) {
    questions.push({
      id: "q-city",
      field: "city",
      question: "Which city are you planning your Saturday in?",
      placeholder: "e.g., Bengaluru, Mumbai, New Delhi",
      options: ["Bengaluru", "Mumbai", "New Delhi", "Hyderabad", "Pune"],
    });
  }

  if (budgetInr === null || budgetInr <= 0) {
    questions.push({
      id: "q-budget",
      field: "budgetInr",
      question: "What is your total Saturday budget in INR?",
      placeholder: "e.g., 2500",
      options: ["1000", "2500", "4000", "6000"],
    });
  }

  if (availableHours === null || availableHours < 1 || availableHours > 16) {
    if (questions.length < 2) {
      questions.push({
        id: "q-hours",
        field: "availableHours",
        question: "How many hours do you have available this Saturday (1–16 hrs)?",
        placeholder: "e.g., 6",
        options: ["3", "5", "6", "8"],
      });
    }
  }

  // Detect contradictory preferences when essential fields are present
  if (
    questions.length < 2 &&
    crowdPreference === "quiet" &&
    normalizedMood === "social" &&
    !answers.crowdPriority
  ) {
    questions.push({
      id: "q-crowd-contradiction",
      field: "crowdPriority",
      question:
        "You selected both a 'Social' mood and 'Quiet & calm' crowd preference. Which should take priority?",
      placeholder: "e.g., Quiet & calm",
      options: [
        "Prioritize Quiet & calm",
        "Allow Moderate crowds",
        "Prioritize Social & lively",
      ],
    });
  }

  // Detect ultra-tight budget for a long day
  if (
    questions.length < 2 &&
    budgetInr !== null &&
    budgetInr < 250 &&
    availableHours !== null &&
    availableHours >= 4 &&
    !answers.partialOrBudget &&
    !allowPartial
  ) {
    questions.push({
      id: "q-tight-budget",
      field: "partialOrBudget",
      question: `Your budget (₹${budgetInr}) is very tight for a ${availableHours}h day. Would you like a free/partial plan or to raise the budget?`,
      placeholder: "e.g., 1500 or Partial free plan",
      options: ["Accept free/partial plan", "1000", "2000"],
    });
  }

  const cappedQuestions = questions.slice(0, 2);

  if (cappedQuestions.length > 0) {
    return {
      needsClarification: true,
      questions: cappedQuestions,
      traceEvent: {
        id,
        tool: "parseUserPreferences",
        status: "ok",
        startedAt,
        durationMs: Math.max(1, Date.now() - startMs),
        summary: `Detected ${cappedQuestions.length} missing or contradictory preference(s); asking clarifying question(s).`,
        metadata: { fields: cappedQuestions.map((q) => q.field) },
      },
    };
  }

  const normalizedInterests = (input.interests ?? [])
    .map((i) => i.trim().toLowerCase())
    .filter(Boolean);

  const preferences = ParsedPreferencesSchema.parse({
    city,
    budgetInr: Math.round(budgetInr!),
    availableMinutes: Math.round(availableHours! * 60),
    startTimeMinutes: parseHHMMToMinutes(input.startTime ?? "10:00", 600),
    mood: normalizedMood,
    interests:
      normalizedInterests.length > 0
        ? normalizedInterests
        : ["coffee", "parks", "culture"],
    dietary: input.dietary ?? "none",
    crowdPreference,
    notes: (input.notes ?? "").trim(),
    allowPartial,
  });

  return {
    needsClarification: false,
    questions: [],
    preferences,
    traceEvent: {
      id,
      tool: "parseUserPreferences",
      status: "ok",
      startedAt,
      durationMs: Math.max(1, Date.now() - startMs),
      summary: `Parsed preferences for ${preferences.city}: ₹${preferences.budgetInr}, ${Math.round(preferences.availableMinutes / 60)}h, ${preferences.dietary} diet.`,
      metadata: {
        city: preferences.city,
        budgetInr: preferences.budgetInr,
        availableMinutes: preferences.availableMinutes,
        dietary: preferences.dietary,
      },
    },
  };
}
