import {
  FALLBACK_PLACES,
  getGenericCityFallback,
} from "@/data/fallback-places";
import { ParsedPreferences, PlaceCandidate, TraceEvent } from "@/lib/schemas";
import {
  OverpassElement,
  queryOverpass,
  resolveCityCoordinates,
} from "@/lib/agent/osm-client";

export interface ActivityOptionsResult {
  candidates: PlaceCandidate[];
  usedFallback: boolean;
  traceEvent: TraceEvent;
}

function estimateActivityCost(tags: Record<string, string>): number {
  const leisure = tags.leisure;
  const tourism = tags.tourism;
  const shop = tags.shop;
  if (tags.fee === "no") return 0;
  if (leisure === "park" || leisure === "garden") return 50;
  if (tourism === "museum" || tourism === "gallery") return 150;
  if (shop === "books") return 400;
  if (tags.amenity === "arts_centre" || tags.amenity === "cinema") return 350;
  return 200;
}

function estimateActivityDuration(tags: Record<string, string>): number {
  if (tags.leisure === "park" || tags.leisure === "garden") return 90;
  if (tags.tourism === "museum" || tags.tourism === "gallery") return 90;
  if (tags.shop === "books") return 60;
  return 75;
}

function inferCrowdLevel(
  tags: Record<string, string>
): "quiet" | "moderate" | "lively" {
  if (tags.tourism === "museum" || tags.tourism === "gallery" || tags.shop === "books") {
    return "quiet";
  }
  if (tags.amenity === "marketplace" || tags.tourism === "attraction") {
    return "lively";
  }
  return "moderate";
}

function mapOverpassToActivity(
  el: OverpassElement,
  city: string
): PlaceCandidate | null {
  const tags = el.tags ?? {};
  const name = tags.name?.trim();
  if (!name) return null;

  const lat = el.lat ?? el.center?.lat;
  const lon = el.lon ?? el.center?.lon;
  const category =
    tags.tourism || tags.leisure || tags.shop || tags.amenity || "place";

  const derivedTags = [
    category,
    tags.natural,
    tags.historic,
    tags.sport,
  ].filter((t): t is string => Boolean(t));

  return {
    id: `osm-${el.type}-${el.id}`,
    name,
    kind: "activity",
    category,
    city,
    neighborhood: tags["addr:suburb"] || tags["addr:street"] || undefined,
    lat,
    lon,
    estimatedCostInr: estimateActivityCost(tags),
    estimatedDurationMinutes: estimateActivityDuration(tags),
    dietaryTags: ["none"],
    crowdLevel: inferCrowdLevel(tags),
    source: "osm",
    verifiedPlace: true,
    priceEstimated: true,
    hoursVerified: false,
    osmUrl: `https://www.openstreetmap.org/${el.type}/${el.id}`,
    tags: derivedTags,
  };
}

function getFallbackActivities(city: string): PlaceCandidate[] {
  const lower = city.trim().toLowerCase();
  const cityMatches = FALLBACK_PLACES.filter(
    (p) =>
      p.kind === "activity" &&
      (p.city.toLowerCase() === lower ||
        (lower === "bangalore" && p.city === "Bengaluru") ||
        (lower === "delhi" && p.city === "New Delhi"))
  );

  if (cityMatches.length >= 2) return cityMatches;
  return getGenericCityFallback(city).filter((p) => p.kind === "activity");
}

export async function getActivityOptions(
  preferences: ParsedPreferences
): Promise<ActivityOptionsResult> {
  const startedAt = new Date().toISOString();
  const startMs = Date.now();
  const id = `getActivityOptions-${startMs}`;

  try {
    const coords = await resolveCityCoordinates(preferences.city);
    if (!coords) {
      throw new Error(`Could not geocode city "${preferences.city}"`);
    }

    const query = `
      [out:json][timeout:8];
      (
        node["leisure"="park"]["name"](around:8000,${coords.lat},${coords.lon});
        way["leisure"="park"]["name"](around:8000,${coords.lat},${coords.lon});
        node["tourism"~"museum|gallery|attraction|viewpoint"]["name"](around:8000,${coords.lat},${coords.lon});
        way["tourism"~"museum|gallery"]["name"](around:8000,${coords.lat},${coords.lon});
        node["shop"="books"]["name"](around:8000,${coords.lat},${coords.lon});
        node["amenity"="arts_centre"]["name"](around:8000,${coords.lat},${coords.lon});
      );
      out center 25;
    `;

    const elements = await queryOverpass(query);
    const seenNames = new Set<string>();
    const osmCandidates: PlaceCandidate[] = [];

    for (const el of elements) {
      const candidate = mapOverpassToActivity(el, coords.displayName);
      if (!candidate) continue;
      const key = candidate.name.toLowerCase();
      if (seenNames.has(key)) continue;
      seenNames.add(key);
      osmCandidates.push(candidate);
      if (osmCandidates.length >= 12) break;
    }

    if (osmCandidates.length < 2) {
      const fallback = getFallbackActivities(preferences.city);
      const merged = [...osmCandidates, ...fallback].slice(0, 12);
      return {
        candidates: merged,
        usedFallback: true,
        traceEvent: {
          id,
          tool: "getActivityOptions",
          status: "fallback",
          startedAt,
          durationMs: Math.max(1, Date.now() - startMs),
          summary: `Overpass returned ${osmCandidates.length} activities; supplemented with local fallback dataset (${merged.length} total).`,
          metadata: { osmCount: osmCandidates.length, totalCount: merged.length },
        },
      };
    }

    return {
      candidates: osmCandidates,
      usedFallback: false,
      traceEvent: {
        id,
        tool: "getActivityOptions",
        status: "ok",
        startedAt,
        durationMs: Math.max(1, Date.now() - startMs),
        summary: `Retrieved ${osmCandidates.length} verified activity candidates from OpenStreetMap Overpass.`,
        metadata: { osmCount: osmCandidates.length },
      },
    };
  } catch (err) {
    const fallback = getFallbackActivities(preferences.city);
    const msg = err instanceof Error ? err.message : "Overpass error";
    return {
      candidates: fallback,
      usedFallback: true,
      traceEvent: {
        id,
        tool: "getActivityOptions",
        status: "fallback",
        startedAt,
        durationMs: Math.max(1, Date.now() - startMs),
        summary: `Overpass failed (${msg}); using ${fallback.length} local fallback activities.`,
        metadata: { error: msg, fallbackCount: fallback.length },
      },
    };
  }
}
