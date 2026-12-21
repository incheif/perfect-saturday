# Perfect Saturday Planner

A lightweight, tool-driven AI itinerary planner for Indian cities that builds a chronological, budget-checked Saturday plan using real OpenStreetMap Overpass places, structured LLM selection (Gemini or Groq), deterministic validation, and graceful local fallbacks.

## Architecture

The agent runs a 7-tool typed pipeline orchestrated in [`src/lib/agent/orchestrator.ts`](src/lib/agent/orchestrator.ts) and exposed via `POST /api/plan`:

1. **`parseUserPreferences`** (`src/lib/agent/parse-preferences.ts`): Validates and normalizes user input with Zod. Emits up to 2 clarifying questions if essential fields (`city`, `budgetInr`, `availableHours`) are missing or invalid.
2. **`getActivityOptions`** (`src/lib/agent/get-activity-options.ts`): Queries OpenStreetMap Overpass API for parks, museums, galleries, bookstores, and cultural spaces. Falls back to `src/data/fallback-places.ts` if Overpass fails or returns fewer than 2 candidates.
3. **`getFoodOptions`** (`src/lib/agent/get-food-options.ts`): Runs **concurrently** with `getActivityOptions` via `Promise.all`. Queries Overpass for cafes/restaurants/bakeries and applies conservative dietary filtering (`diet:*` tags), falling back to the local dataset when needed.
4. **`generatePlan`** (`src/lib/agent/generate-plan.ts`): Calls Gemini or Groq (server-side only) with strict instructions to select **only** from retrieved `candidateId`s. Handles malformed JSON and falls back to `generateFallbackPlan` if no key is configured or the provider fails.
5. **`estimateCost`** (`src/lib/agent/estimate-cost.ts`): Deterministically sums activity, food, and travel buffer costs in INR.
6. **`validatePlan`** (`src/lib/agent/validate-plan.ts`): Deterministically checks total budget, total duration, chronological non-overlapping timestamps, dietary constraints, crowd preferences, and candidate ID references.
7. **`repairPlan` / `generateFallbackPlan`** (`src/lib/agent/repair-plan.ts`): Attempts one deterministic repair if validation fails, or builds a guaranteed-valid itinerary from retrieved candidates.

Every tool records a real `TraceEvent` (`startedAt`, `durationMs`, `status`, `summary`) surfaced in the collapsible execution trace in the UI.

## Local Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env.local` and optionally add your server-side API key:
   ```bash
   cp .env.example .env.local
   ```
   - Without an API key, the app still works end-to-end using the deterministic fallback planner.
   - Set `GEMINI_API_KEY` or `GROQ_API_KEY` to enable LLM-selected itineraries.
3. Run the development server:
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

4. Run tests, typecheck, and production build:
   ```bash
   npm test
   npx tsc --noEmit
   npm run build
   ```

## Deployment (Vercel)

1. Push the repository to GitHub.
2. Import the project in Vercel.
3. Add `GEMINI_API_KEY` and/or `GROQ_API_KEY` (and optional `LLM_PROVIDER`) in Vercel Environment Variables.
4. Deploy — `POST /api/plan` runs on the Node.js runtime with zero database or external state requirements.

## Design Decisions & Truthfulness

- **Grounded selection over generation**: The LLM never invents place names; `validatePlan` rejects any `candidateId` not present in the retrieved Overpass/fallback pool.
- **Explicit uncertainty**: OSM Overpass does not provide live INR ticket/menu prices or guaranteed Saturday opening hours. Every stop clearly labels **Estimated price** and **Hours unverified**, while differentiating **Verified OSM Place**, **Curated Landmark**, and **Fallback Suggestion**.
- **Bounded resilience**: External HTTP calls (`Overpass`, `Nominatim`, `Gemini`, `Groq`) use `AbortController` timeouts and bounded retries (`retries: 1`).

## Limitations

- Opening hours are not live-verified against Google Places or venue websites.
- Travel buffers use a fixed 20-minute / ~₹120 heuristic rather than live traffic routing.
- Overpass API coverage of `diet:jain` or `diet:vegetarian` tags varies by city, so strict dietary filters frequently supplement with the curated local dataset.

## AI Tool Usage

Built using an AI coding assistant to scaffold the Next.js App Router project, author Zod schemas, implement the 7-tool agent pipeline, build the Tailwind dashboard, and write Vitest unit tests. All generated code was verified with `vitest`, `tsc --noEmit`, and `next build`.
