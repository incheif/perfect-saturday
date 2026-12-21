import {
  ClarifyingQuestion,
  CrowdPreference,
  DietaryConstraint,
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
  if (lower.includes("tired") || lower.includes("chill") || lower.includes("calm")) {
    return "relaxed";
  }
  if (lower.includes("art") || lower.includes("book")) return "creative";
  if (lower.includes("nature") || lower.includes("park") || lower.includes("walk")) {
    return "outdoorsy";
  }
  if (lower.includes("friend") || lower.includes("lively") || lower.includes("party")) {
    return "social";
  }
  if (lower.includes("museum") || lower.includes("history")) return "cultural";
  if (lower.includes("explore") || lower.includes("thrill") || lower.includes("fun")) {
    return "adventurous";
  }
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

function parseAvailableHours(val: unknown): number | null {
  if (typeof val === "number" && Number.isFinite(val) && val > 0) return val;
  if (typeof val === "string") {
    const lower = val.toLowerCase();
    const num = parsePositiveNumber(lower);
    if (num === null) return null;
    if (lower.includes("min") && !lower.includes("hour") && !lower.includes("hr")) {
      return Math.round((num / 60) * 10) / 10;
    }
    return num;
  }
  return null;
}

function extractFromFreeText(text: string): Partial<PlanRequestInput> {
  const lower = text.toLowerCase();
  const extracted: Partial<PlanRequestInput> = {};

  const cityMatch =
    /\b(bengaluru|bangalore|mumbai|new delhi|delhi|hyderabad|pune|chennai|jaipur|kochi|kolkata|goa)\b/i.exec(
      text
    );
  if (cityMatch) extracted.city = cityMatch[1];

  const budgetMatch = /(?:₹|rs\.?|inr|budget\s*(?:of|is|:)?)\s*(\d{3,6})/i.exec(text);
  if (budgetMatch) extracted.budgetInr = Number(budgetMatch[1]);

  const hoursMatch = /(\d+(?:\.\d+)?)\s*(?:hours?|hrs?)/i.exec(lower);
  if (hoursMatch) extracted.availableHours = Number(hoursMatch[1]);

  const constraints: string[] = [];
  if (/\bjain\b/.test(lower)) constraints.push("jain");
  else if (/\bvegan\b/.test(lower)) constraints.push("vegan");
  else if (/\bveg(?:etarian)?\b/.test(lower)) constraints.push("vegetarian");
  else if (/\bhalal\b/.test(lower)) constraints.push("halal");
  if (/avoid\s+crowd|quiet|less\s+crowd|not\s+crowded/.test(lower)) {
    constraints.push("avoid crowded places");
  }
  if (constraints.length > 0) extracted.constraints = constraints;

  const knownInterests = [
    "food",
    "coffee",
    "parks",
    "books",
    "art",
    "museum",
    "music",
    "walks",
    "walking",
    "nature",
    "heritage",
  ];
  const foundInterests = knownInterests.filter((k) => lower.includes(k));
  if (foundInterests.length > 0) extracted.interests = foundInterests;

  if (lower.includes("tired")) extracted.mood = "tired but relaxed";
  return extracted;
}

function parseConstraintsArray(constraints: string[]): {
  dietary?: DietaryConstraint;
  crowd?: CrowdPreference;
} {
  let dietary: DietaryConstraint | undefined;
  let crowd: CrowdPreference | undefined;

  for (const raw of constraints) {
    const c = raw.trim().toLowerCase();
    if (c.includes("jain")) dietary = "jain";
    else if (c.includes("vegan")) dietary = "vegan";
    else if (c.includes("vegetarian") || c === "veg") dietary = "vegetarian";
    else if (c.includes("eggetarian")) dietary = "eggetarian";
    else if (c.includes("halal")) dietary = "halal";

    if (
      c.includes("avoid crowd") ||
      c.includes("no crowd") ||
      c.includes("quiet") ||
      c.includes("calm")
    ) {
      crowd = "quiet";
    } else if (c.includes("lively")) {
      crowd = "lively";
    } else if (c.includes("moderate")) {
      crowd = "moderate";
    }
  }

  return { dietary, crowd };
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
  const freeExtracted = input.freeText
    ? extractFromFreeText(input.freeText)
    : {};
  const answers = input.clarifyingAnswers ?? {};

  const city = (answers.city || input.city || freeExtracted.city || "").trim();
  let budgetInr = parsePositiveNumber(
    answers.budgetInr ?? input.budgetInr ?? input.budget ?? freeExtracted.budgetInr
  );
  const availableHours = parseAvailableHours(
    answers.availableHours ??
      input.availableHours ??
      input.available_time ??
      freeExtracted.availableHours
  );

  const rawMood = input.mood || freeExtracted.mood || "relaxed";
  const normalizedMood = normalizeMood(rawMood);
  const modifyInstruction = input.modifyInstruction?.trim() || undefined;

  const allConstraints = [
    ...(input.constraints ?? []),
    ...(freeExtracted.constraints ?? []),
  ];
  const fromConstraints = parseConstraintsArray(allConstraints);

  const dietary: DietaryConstraint =
    input.dietary ?? fromConstraints.dietary ?? "none";

  let crowdPreference: CrowdPreference =
    input.crowdPreference ??
    fromConstraints.crowd ??
    (rawMood.toLowerCase().includes("tired") ? "quiet" : "any");

  if (modifyInstruction) {
    const modLower = modifyInstruction.toLowerCase();
    if (modLower.includes("quiet") || modLower.includes("less crowd")) {
      crowdPreference = "quiet";
    }
  }

  let allowPartial = false;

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
    if (questions.length < 3) {
      questions.push({
        id: "q-hours",
        field: "availableHours",
        question: "How many hours do you have available this Saturday (1–16 hrs)?",
        placeholder: "e.g., 6",
        options: ["3", "5", "6", "8"],
      });
    }
  }

  if (
    questions.length < 3 &&
    input.freeText &&
    (!freeExtracted.interests || freeExtracted.interests.length === 0) &&
    !answers.interests
  ) {
    questions.push({
      id: "q-interests",
      field: "interests",
      question: "What kinds of places or activities would you enjoy most?",
      placeholder: "e.g., live music, bookstores, street food",
      options: ["Bookstores & Art", "Live Music & Food", "Trekking & Heritage"],
    });
  }

  if (
    questions.length < 3 &&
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

  if (
    questions.length < 3 &&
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

  const cappedQuestions = questions.slice(0, 3);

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

  const answerInterests = answers.interests
    ? answers.interests
        .split(/[,&]+/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    : [];

  const combinedInterests = [
    ...(input.interests ?? []),
    ...(freeExtracted.interests ?? []),
    ...answerInterests,
  ]
    .map((i) => i.trim().toLowerCase())
    .filter(Boolean);

  const preferences = ParsedPreferencesSchema.parse({
    city,
    budgetInr: Math.round(budgetInr!),
    availableMinutes: Math.round(availableHours! * 60),
    startTimeMinutes: parseHHMMToMinutes(input.startTime ?? "10:00", 600),
    mood: normalizedMood,
    interests:
      combinedInterests.length > 0
        ? Array.from(new Set(combinedInterests))
        : ["coffee", "parks", "culture"],
    dietary,
    crowdPreference,
    notes: (input.notes || input.freeText || "").trim(),
    allowPartial,
    modifyInstruction,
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
