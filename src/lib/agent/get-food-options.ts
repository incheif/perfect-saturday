import {
  FALLBACK_PLACES,
  getGenericCityFallback,
} from "@/data/fallback-places";
import {
  DietaryConstraint,
  ParsedPreferences,
  PlaceCandidate,
  TraceEvent,
} from "@/lib/schemas";
import {
  OverpassElement,
  queryOverpass,
  resolveCityCoordinates,
} from "@/lib/agent/osm-client";

export interface FoodOptionsResult {
  candidates: PlaceCandidate[];
  usedFallback: boolean;
  traceEvent: TraceEvent;
}

function extractDietaryTags(tags: Record<string, string>): DietaryConstraint[] {
  const result: DietaryConstraint[] = ["none"];
  if (tags["diet:vegetarian"] === "yes" || tags["diet:vegetarian"] === "only") {
    result.push("vegetarian");
  }
  if (tags["diet:vegan"] === "yes" || tags["diet:vegan"] === "only") {
    result.push("vegan");
    if (!result.includes("vegetarian")) result.push("vegetarian");
  }
  if (tags["diet:jain"] === "yes" || tags["diet:jain"] === "only") {
    result.push("jain");
  }
  if (tags["diet:halal"] === "yes" || tags["diet:halal"] === "only") {
    result.push("halal");
  }
  if (result.includes("vegetarian")) {
    result.push("eggetarian");
  }
  return result;
}

function estimateFoodCost(tags: Record<string, string>): number {
  if (tags.amenity === "cafe" || tags.amenity === "bakery") return 400;
  if (tags.amenity === "fast_food") return 300;
  return 600;
}

function mapOverpassToFood(
  el: OverpassElement,
  city: string
): PlaceCandidate | null {
  const tags = el.tags ?? {};
  const name = tags.name?.trim();
  if (!name) return null;

  const lat = el.lat ?? el.center?.lat;
  const lon = el.lon ?? el.center?.lon;
  const category = tags.amenity || "restaurant";
  const derivedTags = [category, tags.cuisine].filter((t): t is string =>
    Boolean(t)
  );

  return {
    id: `osm-${el.type}-${el.id}`,
    name,
    kind: "food",
    category,
    city,
    neighborhood: tags["addr:suburb"] || tags["addr:street"] || undefined,
    lat,
    lon,
    estimatedCostInr: estimateFoodCost(tags),
    estimatedDurationMinutes: 60,
    dietaryTags: extractDietaryTags(tags),
    crowdLevel: category === "cafe" ? "moderate" : "lively",
    source: "osm",
    verifiedPlace: true,
    priceEstimated: true,
    hoursVerified: false,
    osmUrl: `https://www.openstreetmap.org/${el.type}/${el.id}`,
    tags: derivedTags,
  };
}

function getFallbackFood(
  city: string,
  dietary: DietaryConstraint
): PlaceCandidate[] {
  const lower = city.trim().toLowerCase();
  const cityMatches = FALLBACK_PLACES.filter(
    (p) =>
      p.kind === "food" &&
      (p.city.toLowerCase() === lower ||
        (lower === "bangalore" && p.city === "Bengaluru") ||
        (lower === "delhi" && p.city === "New Delhi")) &&
      (dietary === "none" || p.dietaryTags.includes(dietary))
  );

  if (cityMatches.length >= 2) return cityMatches;
  return getGenericCityFallback(city).filter(
    (p) =>
      p.kind === "food" &&
      (dietary === "none" || p.dietaryTags.includes(dietary))
  );
}

export async function getFoodOptions(
  preferences: ParsedPreferences
): Promise<FoodOptionsResult> {
  const startedAt = new Date().toISOString();
  const startMs = Date.now();
  const id = `getFoodOptions-${startMs}`;

  try {
    const coords = await resolveCityCoordinates(preferences.city);
    if (!coords) {
      throw new Error(`Could not geocode city "${preferences.city}"`);
    }

    const query = `
      [out:json][timeout:8];
      (
        node["amenity"~"cafe|restaurant|bakery"]["name"](around:8000,${coords.lat},${coords.lon});
        way["amenity"~"cafe|restaurant"]["name"](around:8000,${coords.lat},${coords.lon});
      );
      out center 30;
    `;

    const elements = await queryOverpass(query);
    const seenNames = new Set<string>();
    const osmCandidates: PlaceCandidate[] = [];

    for (const el of elements) {
      const candidate = mapOverpassToFood(el, coords.displayName);
      if (!candidate) continue;
      if (
        preferences.dietary !== "none" &&
        !candidate.dietaryTags.includes(preferences.dietary)
      ) {
        continue;
      }
      const key = candidate.name.toLowerCase();
      if (seenNames.has(key)) continue;
      seenNames.add(key);
      osmCandidates.push(candidate);
      if (osmCandidates.length >= 12) break;
    }

    if (osmCandidates.length < 2) {
      const fallback = getFallbackFood(preferences.city, preferences.dietary);
      const merged = [...osmCandidates, ...fallback].slice(0, 12);
      return {
        candidates: merged,
        usedFallback: true,
        traceEvent: {
          id,
          tool: "getFoodOptions",
          status: "fallback",
          startedAt,
          durationMs: Math.max(1, Date.now() - startMs),
          summary: `Overpass returned ${osmCandidates.length} food spots matching ${preferences.dietary} diet; supplemented with local fallback (${merged.length} total).`,
          metadata: {
            osmCount: osmCandidates.length,
            dietary: preferences.dietary,
            totalCount: merged.length,
          },
        },
      };
    }

    return {
      candidates: osmCandidates,
      usedFallback: false,
      traceEvent: {
        id,
        tool: "getFoodOptions",
        status: "ok",
        startedAt,
        durationMs: Math.max(1, Date.now() - startMs),
        summary: `Retrieved ${osmCandidates.length} food candidates from OpenStreetMap Overpass (${preferences.dietary} filter).`,
        metadata: {
          osmCount: osmCandidates.length,
          dietary: preferences.dietary,
        },
      },
    };
  } catch (err) {
    const fallback = getFallbackFood(preferences.city, preferences.dietary);
    const msg = err instanceof Error ? err.message : "Overpass error";
    return {
      candidates: fallback,
      usedFallback: true,
      traceEvent: {
        id,
        tool: "getFoodOptions",
        status: "fallback",
        startedAt,
        durationMs: Math.max(1, Date.now() - startMs),
        summary: `Overpass failed (${msg}); using ${fallback.length} local fallback food options.`,
        metadata: { error: msg, fallbackCount: fallback.length },
      },
    };
  }
}
