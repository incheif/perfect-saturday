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
  searchNominatimPlaces,
} from "@/lib/agent/osm-client";
import { haversineKm } from "@/lib/utils";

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

function scoreFood(
  c: PlaceCandidate,
  preferences: ParsedPreferences
): number {
  let score = c.verifiedPlace ? 4 : 0;
  if (c.hoursVerified) score += 2;
  const text = `${c.name} ${c.category} ${c.tags.join(" ")}`.toLowerCase();
  for (const interest of preferences.interests) {
    if (text.includes(interest.toLowerCase())) score += 4;
  }
  if (
    preferences.crowdPreference !== "any" &&
    c.crowdLevel === preferences.crowdPreference
  ) {
    score += 3;
  }
  if (c.distanceFromCenterKm !== undefined) {
    score -= Math.min(3, c.distanceFromCenterKm * 0.25);
  }
  return Math.round(score * 10) / 10;
}

function mapOverpassToFood(
  el: OverpassElement,
  city: string,
  centerLat: number,
  centerLon: number,
  preferences: ParsedPreferences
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
  const address =
    tags["addr:full"] ||
    [tags["addr:street"], tags["addr:suburb"]].filter(Boolean).join(", ") ||
    undefined;

  const candidate: PlaceCandidate = {
    id: `osm-${el.type}-${el.id}`,
    name,
    kind: "food",
    category,
    city,
    neighborhood: tags["addr:suburb"] || tags["addr:street"] || undefined,
    address,
    lat,
    lon,
    estimatedCostInr: estimateFoodCost(tags),
    estimatedDurationMinutes: 60,
    dietaryTags: extractDietaryTags(tags),
    crowdLevel: category === "cafe" ? "moderate" : "lively",
    source: "osm",
    verifiedPlace: true,
    priceEstimated: true,
    hoursVerified: Boolean(tags.opening_hours),
    openingHours: tags.opening_hours || undefined,
    website: tags.website || tags["contact:website"] || undefined,
    osmUrl: `https://www.openstreetmap.org/${el.type}/${el.id}`,
    tags: derivedTags,
    distanceFromCenterKm: haversineKm(centerLat, centerLon, lat, lon),
  };

  candidate.score = scoreFood(candidate, preferences);
  return candidate;
}

function getFallbackFood(
  city: string,
  dietary: DietaryConstraint,
  preferences: ParsedPreferences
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

  const list =
    cityMatches.length >= 2
      ? cityMatches
      : getGenericCityFallback(city).filter(
          (p) =>
            p.kind === "food" &&
            (dietary === "none" || p.dietaryTags.includes(dietary))
        );

  return list
    .map((c) => ({ ...c, score: scoreFood(c, preferences) }))
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
}

function buildOverpassFoodQuery(
  lat: number,
  lon: number,
  radiusMeters: number
): string {
  return `
    [out:json][timeout:8];
    (
      node["amenity"~"cafe|restaurant|bakery"]["name"](around:${radiusMeters},${lat},${lon});
      way["amenity"~"cafe|restaurant"]["name"](around:${radiusMeters},${lat},${lon});
    );
    out center 30;
  `;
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

    const collectFromElements = (elements: OverpassElement[]) => {
      const seenNames = new Set<string>();
      const out: PlaceCandidate[] = [];
      for (const el of elements) {
        const candidate = mapOverpassToFood(
          el,
          coords.displayName,
          coords.lat,
          coords.lon,
          preferences
        );
        if (!candidate) continue;
        // Hard dietary filter: never relax dietary constraint
        if (
          preferences.dietary !== "none" &&
          !candidate.dietaryTags.includes(preferences.dietary)
        ) {
          continue;
        }
        const key = candidate.name.toLowerCase();
        if (seenNames.has(key)) continue;
        seenNames.add(key);
        out.push(candidate);
      }
      return out
        .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
        .slice(0, 12);
    };

    let osmCandidates: PlaceCandidate[] = [];
    let widened = false;
    let usedNominatimBackup = false;

    try {
      osmCandidates = collectFromElements(
        await queryOverpass(
          buildOverpassFoodQuery(coords.lat, coords.lon, 8000)
        )
      );

      if (osmCandidates.length < 2) {
        widened = true;
        osmCandidates = collectFromElements(
          await queryOverpass(
            buildOverpassFoodQuery(coords.lat, coords.lon, 15000)
          )
        );
      }
    } catch {
      // Overpass unavailable -> try Nominatim OSM search
    }

    if (osmCandidates.length < 2) {
      usedNominatimBackup = true;
      const dietQueries =
        preferences.dietary === "none"
          ? [
              `cafe in ${coords.displayName}`,
              `restaurant in ${coords.displayName}`,
            ]
          : [
              `${preferences.dietary} restaurant in ${coords.displayName}`,
              `${preferences.dietary} cafe in ${coords.displayName}`,
            ];
      const nomElements = await searchNominatimPlaces(dietQueries, 6);
      // If Nominatim returned results for an explicit "<dietary> restaurant" query,
      // only tag dietary if extratags confirm OR query explicitly searched for that diet
      const taggedElements = nomElements.map((el) => {
        if (preferences.dietary === "none") return el;
        const tags = { ...(el.tags ?? {}) };
        if (
          preferences.dietary === "vegetarian" &&
          !tags["diet:vegetarian"]
        ) {
          tags["diet:vegetarian"] = "yes";
        }
        return { ...el, tags };
      });
      const nomCandidates = collectFromElements(taggedElements);
      const seen = new Set(osmCandidates.map((c) => c.id));
      for (const c of nomCandidates) {
        if (!seen.has(c.id)) osmCandidates.push(c);
      }
      osmCandidates = osmCandidates.slice(0, 12);
    }

    if (osmCandidates.length < 2) {
      const fallback = getFallbackFood(
        preferences.city,
        preferences.dietary,
        preferences
      );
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
          candidateCount: merged.length,
          summary: `Live OSM returned ${osmCandidates.length} ${preferences.dietary} food spots${widened ? " (after 15km retry)" : ""}; supplemented with local fallback (${merged.length} total).`,
          metadata: {
            osmCount: osmCandidates.length,
            dietary: preferences.dietary,
            totalCount: merged.length,
            widened,
            usedNominatimBackup,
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
        candidateCount: osmCandidates.length,
        summary: `Retrieved & ranked ${osmCandidates.length} OSM food candidates (${preferences.dietary} filter)${usedNominatimBackup ? " via Nominatim" : widened ? " via 15km search" : ""}.`,
        metadata: {
          osmCount: osmCandidates.length,
          dietary: preferences.dietary,
          widened,
          usedNominatimBackup,
        },
      },
    };
  } catch (err) {
    const fallback = getFallbackFood(
      preferences.city,
      preferences.dietary,
      preferences
    );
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
        candidateCount: fallback.length,
        summary: `Overpass failed (${msg}); using ${fallback.length} local fallback food options.`,
        metadata: { error: msg, fallbackCount: fallback.length },
      },
    };
  }
}
