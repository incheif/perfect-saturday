import { z } from "zod";

export const DietaryConstraintSchema = z.enum([
  "none",
  "vegetarian",
  "vegan",
  "jain",
  "eggetarian",
  "halal",
]);
export type DietaryConstraint = z.infer<typeof DietaryConstraintSchema>;

export const CrowdPreferenceSchema = z.enum([
  "any",
  "quiet",
  "moderate",
  "lively",
]);
export type CrowdPreference = z.infer<typeof CrowdPreferenceSchema>;

export const MoodSchema = z.enum([
  "relaxed",
  "creative",
  "adventurous",
  "social",
  "cultural",
  "outdoorsy",
]);
export type Mood = z.infer<typeof MoodSchema>;

export const PlanRequestInputSchema = z.object({
  city: z.string().optional().default(""),
  budgetInr: z.union([z.number(), z.string()]).optional(),
  budget: z.union([z.number(), z.string()]).optional(),
  availableHours: z.union([z.number(), z.string()]).optional(),
  available_time: z.union([z.number(), z.string()]).optional(),
  startTime: z.string().optional().default("10:00"),
  mood: z.string().optional().default("relaxed"),
  interests: z.array(z.string()).optional().default([]),
  dietary: DietaryConstraintSchema.optional(),
  crowdPreference: CrowdPreferenceSchema.optional(),
  constraints: z.array(z.string()).optional().default([]),
  freeText: z.string().optional(),
  notes: z.string().optional().default(""),
  clarifyingAnswers: z.record(z.string(), z.string()).optional(),
  modifyInstruction: z.string().optional(),
  previousPlan: z.lazy(() => SaturdayPlanSchema).optional(),
});
export type PlanRequestInput = z.input<typeof PlanRequestInputSchema>;

export const ClarifyingQuestionSchema = z.object({
  id: z.string(),
  field: z.enum([
    "city",
    "budgetInr",
    "availableHours",
    "interests",
    "dietary",
    "crowdPriority",
    "partialOrBudget",
  ]),
  question: z.string(),
  placeholder: z.string(),
  options: z.array(z.string()).optional(),
});
export type ClarifyingQuestion = z.infer<typeof ClarifyingQuestionSchema>;

export const ParsedPreferencesSchema = z.object({
  city: z.string().min(2),
  budgetInr: z.number().positive(),
  availableMinutes: z.number().int().min(60).max(960),
  startTimeMinutes: z.number().int().min(360).max(1200),
  mood: MoodSchema,
  interests: z.array(z.string()).min(1),
  dietary: DietaryConstraintSchema,
  crowdPreference: CrowdPreferenceSchema,
  notes: z.string(),
  allowPartial: z.boolean().optional().default(false),
  modifyInstruction: z.string().optional(),
});
export type ParsedPreferences = z.infer<typeof ParsedPreferencesSchema>;

export const PlaceCandidateSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.enum(["activity", "food"]),
  category: z.string(),
  city: z.string(),
  neighborhood: z.string().optional(),
  address: z.string().optional(),
  lat: z.number().optional(),
  lon: z.number().optional(),
  estimatedCostInr: z.number().nonnegative(),
  estimatedDurationMinutes: z.number().int().positive(),
  dietaryTags: z.array(DietaryConstraintSchema),
  crowdLevel: z.enum(["quiet", "moderate", "lively"]),
  source: z.enum(["osm", "fallback"]),
  verifiedPlace: z.boolean(),
  priceEstimated: z.boolean(),
  hoursVerified: z.boolean(),
  openingHours: z.string().optional(),
  website: z.string().optional(),
  osmUrl: z.string().optional(),
  tags: z.array(z.string()),
  score: z.number().optional(),
  distanceFromCenterKm: z.number().optional(),
});
export type PlaceCandidate = z.infer<typeof PlaceCandidateSchema>;

export const ItineraryItemSchema = z.object({
  order: z.number().int().positive(),
  candidateId: z.string(),
  name: z.string(),
  kind: z.enum(["activity", "food"]),
  category: z.string(),
  startTime: z.string(),
  endTime: z.string(),
  durationMinutes: z.number().int().positive(),
  travelBufferMinutes: z.number().int().nonnegative(),
  estimatedCostInr: z.number().nonnegative(),
  estimatedTravelCostInr: z.number().nonnegative(),
  distanceFromPrevKm: z.number().nonnegative().optional(),
  reason: z.string(),
  tradeOffNote: z.string().optional(),
  source: z.enum(["osm", "fallback"]),
  verifiedPlace: z.boolean(),
  priceEstimated: z.boolean(),
  hoursVerified: z.boolean(),
  openingHours: z.string().optional(),
  website: z.string().optional(),
  osmUrl: z.string().optional(),
  dietaryTags: z.array(DietaryConstraintSchema),
  crowdLevel: z.enum(["quiet", "moderate", "lively"]),
});
export type ItineraryItem = z.infer<typeof ItineraryItemSchema>;

export const OptionalUpgradeSchema = z.object({
  candidateId: z.string(),
  name: z.string(),
  kind: z.enum(["activity", "food"]),
  category: z.string(),
  estimatedCostInr: z.number().nonnegative(),
  extraOverRemainingBudgetInr: z.number().nonnegative(),
  reason: z.string(),
  osmUrl: z.string().optional(),
});
export type OptionalUpgrade = z.infer<typeof OptionalUpgradeSchema>;

export const SaturdayPlanSchema = z.object({
  title: z.string(),
  summary: z.string(),
  city: z.string(),
  items: z.array(ItineraryItemSchema).min(1),
  totalDurationMinutes: z.number().int().nonnegative(),
  totalTravelMinutes: z.number().int().nonnegative(),
  plannerMode: z.enum(["llm", "deterministic_fallback", "repaired"]),
  provider: z.string().optional(),
  isPartial: z.boolean().optional().default(false),
  partialReason: z.string().optional(),
  hardVsSoftSummary: z
    .object({
      hardConstraints: z.array(z.string()),
      softPreferences: z.array(z.string()),
    })
    .optional(),
  optionalUpgrades: z.array(OptionalUpgradeSchema).optional(),
});
export type SaturdayPlan = z.infer<typeof SaturdayPlanSchema>;

export const CostBreakdownSchema = z.object({
  activitiesCostInr: z.number().nonnegative(),
  foodCostInr: z.number().nonnegative(),
  travelCostInr: z.number().nonnegative(),
  totalCostInr: z.number().nonnegative(),
  budgetInr: z.number().positive(),
  remainingBudgetInr: z.number(),
  withinBudget: z.boolean(),
  utilizationPercent: z.number().nonnegative(),
});
export type CostBreakdown = z.infer<typeof CostBreakdownSchema>;

export const ValidationResultSchema = z.object({
  valid: z.boolean(),
  errors: z.array(z.string()),
  warnings: z.array(z.string()),
  checks: z.object({
    budgetOk: z.boolean(),
    durationOk: z.boolean(),
    chronologicalOk: z.boolean(),
    dietaryOk: z.boolean(),
    crowdOk: z.boolean(),
    candidateRefsOk: z.boolean(),
  }),
});
export type ValidationResult = z.infer<typeof ValidationResultSchema>;

export const TraceEventSchema = z.object({
  id: z.string(),
  tool: z.string(),
  status: z.enum(["running", "ok", "fallback", "error", "skipped"]),
  startedAt: z.string(),
  durationMs: z.number().nonnegative(),
  candidateCount: z.number().int().nonnegative().optional(),
  summary: z.string(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});
export type TraceEvent = z.infer<typeof TraceEventSchema>;

export const PlanApiResponseSchema = z.object({
  status: z.enum(["needs_clarification", "ok", "error"]),
  questions: z.array(ClarifyingQuestionSchema).optional(),
  preferences: ParsedPreferencesSchema.optional(),
  plan: SaturdayPlanSchema.optional(),
  cost: CostBreakdownSchema.optional(),
  validation: ValidationResultSchema.optional(),
  trace: z.array(TraceEventSchema),
  fallbacksUsed: z
    .object({
      activitiesFallback: z.boolean(),
      foodFallback: z.boolean(),
      llmFallback: z.boolean(),
    })
    .optional(),
  error: z.string().optional(),
});
export type PlanApiResponse = z.infer<typeof PlanApiResponseSchema>;
