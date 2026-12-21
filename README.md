# Perfect Saturday Planner

A lightweight, tool-driven AI itinerary planner for Indian cities that builds a chronological, budget-checked Saturday plan using real OpenStreetMap Overpass places, structured LLM selection (Gemini or Groq), live SSE execution traces, deterministic validation, and graceful local fallbacks.

## Architecture

The agent runs a 7-tool typed pipeline orchestrated in [`src/lib/agent/orchestrator.ts`](src/lib/agent/orchestrator.ts) and exposed via `POST /api/plan` (supporting both `text/event-stream` SSE streaming and standard `application/json`):

1. **`parseUserPreferences`** (`src/lib/agent/parse-preferences.ts`): Validates and normalizes user input with Zod. Detects missing, contradictory (e.g., `quiet` crowd + `social` mood), or ultra-tight budget preferences, emitting up to 2 targeted clarifying questions while preserving all previously provided preferences.
2. **`getActivityOptions`** (`src/lib/agent/get-activity-options.ts`): Queries Nominatim + OpenStreetMap Overpass API with a 10-minute TTL cache (`src/lib/agent/cache.ts`), extracts `opening_hours`, `website`, `addr:*`, and coordinates, and ranks candidates by interest match, crowd fit, and proximity. Expands search radius (8 km -> 15 km) if sparse, and falls back to `src/data/fallback-places.ts` on failure.
3. **`getFoodOptions`** (`src/lib/agent/get-food-options.ts`): Runs **concurrently** with `getActivityOptions` via `Promise.all`. Applies conservative `diet:*` tag filtering (never silently relaxing dietary constraints) and falls back to the local dataset when needed.
4. **`generatePlan`** (`src/lib/agent/generate-plan.ts`): Calls Gemini or Groq (server-side only) to select **only** from retrieved `candidateId`s. Handles malformed JSON and falls back to `generateFallbackPlan` if no key is configured or the provider fails.
5. **`estimateCost`** (`src/lib/agent/estimate-cost.ts`): Deterministically sums activity, food, and proximity-based travel buffer costs in INR.
6. **`validatePlan`** (`src/lib/agent/validate-plan.ts`): Deterministically checks total budget, total duration, chronological non-overlapping timestamps, dietary constraints, crowd preference, and candidate ID references.
7. **`repairPlan` / `generateFallbackPlan`** (`src/lib/agent/repair-plan.ts`): Clusters stops by Haversine proximity, computes realistic travel buffers/costs, generates trade-off notes and optional over-budget upgrades, runs up to 2 bounded repair attempts on validation failure, or returns a valid partial plan when full constraints cannot be met.

## Live Streaming Execution Trace

When the UI submits a plan, `POST /api/plan?stream=1` streams real `TraceEvent`s (`running`, `ok`, `fallback`, `error`) over Server-Sent Events as each tool starts and completes, displaying live durations, candidate counts, and concise summaries without exposing private model reasoning.

## Evaluation Results

Evaluated via [`src/lib/agent/eval.test.ts`](src/lib/agent/eval.test.ts) (11 representative scenarios) + [`src/lib/agent/agent.test.ts`](src/lib/agent/agent.test.ts) (8 unit tests):

- **Total Tests**: 19/19 passed (`vitest run`)
- **Budget Compliance**: 11/11 scenarios within hard `budgetInr` (including ₹40 ultra-tight budget returning a valid partial plan)
- **Time Compliance**: 11/11 scenarios within `availableMinutes`
- **Constraint Adherence**: 11/11 scenarios pass deterministic dietary (`vegetarian`, `vegan`, `jain`) and crowd checks
- **Place Grounding**: 100% of itinerary items reference retrieved `candidateId`s (zero fabricated places)
- **Fallback & Clarification**: Verified Overpass failure fallback, malformed LLM JSON fallback, dynamic city geocoding (Jaipur), contradictory preference clarification, and real-time streaming trace events.

## Local Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env.local` and optionally add `GEMINI_API_KEY` or `GROQ_API_KEY`.
3. Run the development server:
   ```bash
   npm run dev
   ```
4. Run tests, typecheck, and production build:
   ```bash
   npm test
   npx tsc --noEmit
   npm run build
   ```

## Deployment (Vercel)

1. Push to GitHub and import into Vercel.
2. Add `GEMINI_API_KEY` and/or `GROQ_API_KEY` (and optional `LLM_PROVIDER`) in Vercel Environment Variables.
3. Deploy — `POST /api/plan` runs serverless with zero database requirements.

## Known Limitations

- Opening hours are only marked verified when OSM `opening_hours` tags are present; otherwise they are explicitly flagged as `Hours unverified`.
- Travel time and INR cost use a Haversine distance heuristic rather than live traffic APIs.
- Overpass `diet:jain` and `diet:vegetarian` tag coverage varies by city, so strict dietary queries frequently supplement with the curated local dataset.

## AI Tool Usage

Built with Antigravity (AI coding assistant) to scaffold the Next.js App Router project, author Zod schemas, implement the 7-tool agent pipeline, build the streaming Tailwind dashboard, and write the 19-case Vitest evaluation and unit test suite. Every generated module was verified with `vitest`, `tsc --noEmit`, and `next build`.
