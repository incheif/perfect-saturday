import {
  FALLBACK_PLACES,
  getGenericCityFallback,
} from "@/data/fallback-places";
import { ParsedPreferences, PlaceCandidate, TraceEvent } from "@/lib/schemas";
import {
  OverpassElement,
  queryOverpass,
  resolveCityCoordinates,
  searchNominatimPlaces,
} from "@/lib/agent/osm-client";
import { haversineKm } from "@/lib/utils";

export interface ActivityOptionsResult {
  candidates: PlaceCandidate[];
  usedFallback: boolean;
  traceEvent: TraceEvent;
}

function estimateActivityCost(tags: Record<string, string>): number {
  if (tags.fee === "no") return 0;
  if (tags.leisure === "park" || tags.leisure === "garden") return 50;
  if (tags.tourism === "museum" || tags.tourism === "gallery") return 150;
  if (tags.shop === "books") return 400;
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
  if (
    tags.tourism === "museum" ||
    tags.tourism === "gallery" ||
    tags.shop === "books"
  ) {
    return "quiet";
  }
  if (tags.amenity === "marketplace" || tags.tourism === "attraction") {
    return "lively";
  }
  return "moderate";
}

function scoreActivity(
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

function mapOverpassToActivity(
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
  const category =
    tags.tourism || tags.leisure || tags.shop || tags.amenity || "place";

  const derivedTags = [
    category,
    tags.natural,
    tags.historic,
    tags.sport,
  ].filter((t): t is string => Boolean(t));

  const address =
    tags["addr:full"] ||
    [tags["addr:street"], tags["addr:suburb"]].filter(Boolean).join(", ") ||
    undefined;

  const candidate: PlaceCandidate = {
    id: `osm-${el.type}-${el.id}`,
    name,
    kind: "activity",
    category,
    city,
    neighborhood: tags["addr:suburb"] || tags["addr:street"] || undefined,
    address,
    lat,
    lon,
    estimatedCostInr: estimateActivityCost(tags),
    estimatedDurationMinutes: estimateActivityDuration(tags),
    dietaryTags: ["none"],
    crowdLevel: inferCrowdLevel(tags),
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

  candidate.score = scoreActivity(candidate, preferences);
  return candidate;
}

function getFallbackActivities(
  city: string,
  preferences: ParsedPreferences
): PlaceCandidate[] {
  const lower = city.trim().toLowerCase();
  const cityMatches = FALLBACK_PLACES.filter(
    (p) =>
      p.kind === "activity" &&
      (p.city.toLowerCase() === lower ||
        (lower === "bangalore" && p.city === "Bengaluru") ||
        (lower === "delhi" && p.city === "New Delhi"))
  );

  const list =
    cityMatches.length >= 2
      ? cityMatches
      : getGenericCityFallback(city).filter((p) => p.kind === "activity");

  return list
    .map((c) => ({ ...c, score: scoreActivity(c, preferences) }))
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
}

function buildOverpassActivityQuery(
  lat: number,
  lon: number,
  radiusMeters: number
): string {
  return `
    [out:json][timeout:8];
    (
      node["leisure"="park"]["name"](around:${radiusMeters},${lat},${lon});
      way["leisure"="park"]["name"](around:${radiusMeters},${lat},${lon});
      node["tourism"~"museum|gallery|attraction|viewpoint"]["name"](around:${radiusMeters},${lat},${lon});
      way["tourism"~"museum|gallery"]["name"](around:${radiusMeters},${lat},${lon});
      node["shop"="books"]["name"](around:${radiusMeters},${lat},${lon});
      node["amenity"="arts_centre"]["name"](around:${radiusMeters},${lat},${lon});
    );
    out center 25;
  `;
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

    const collectFromElements = (elements: OverpassElement[]) => {
      const seenNames = new Set<string>();
      const out: PlaceCandidate[] = [];
      for (const el of elements) {
        const candidate = mapOverpassToActivity(
          el,
          coords.displayName,
          coords.lat,
          coords.lon,
          preferences
        );
        if (!candidate) continue;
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
          buildOverpassActivityQuery(coords.lat, coords.lon, 8000)
        )
      );

      // Alternative search: widen radius to 15km if initial search is sparse
      if (osmCandidates.length < 2) {
        widened = true;
        osmCandidates = collectFromElements(
          await queryOverpass(
            buildOverpassActivityQuery(coords.lat, coords.lon, 15000)
          )
        );
      }
    } catch {
      // Overpass unavailable (e.g. 406/429/timeout) -> try Nominatim OSM search
    }

    if (osmCandidates.length < 2) {
      usedNominatimBackup = true;
      const nomElements = await searchNominatimPlaces([
        `museum in ${coords.displayName}`,
        `art gallery in ${coords.displayName}`,
        `bookstore in ${coords.displayName}`,
        `park in ${coords.displayName}`,
      ]);
      const nomCandidates = collectFromElements(nomElements);
      const seen = new Set(osmCandidates.map((c) => c.id));
      for (const c of nomCandidates) {
        if (!seen.has(c.id)) osmCandidates.push(c);
      }
      osmCandidates = osmCandidates.slice(0, 12);
    }

    if (osmCandidates.length < 2) {
      const fallback = getFallbackActivities(preferences.city, preferences);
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
          candidateCount: merged.length,
          summary: `Live OSM returned ${osmCandidates.length} activities${widened ? " (after 15km retry)" : ""}; supplemented with local fallback (${merged.length} total).`,
          metadata: {
            osmCount: osmCandidates.length,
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
        tool: "getActivityOptions",
        status: "ok",
        startedAt,
        durationMs: Math.max(1, Date.now() - startMs),
        candidateCount: osmCandidates.length,
        summary: `Retrieved & ranked ${osmCandidates.length} OSM activity candidates${usedNominatimBackup ? " via Nominatim" : widened ? " (expanded 15km search)" : ""}.`,
        metadata: {
          osmCount: osmCandidates.length,
          widened,
          usedNominatimBackup,
        },
      },
    };
  } catch (err) {
    const fallback = getFallbackActivities(preferences.city, preferences);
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
        candidateCount: fallback.length,
        summary: `Overpass failed (${msg}); using ${fallback.length} local fallback activities.`,
        metadata: { error: msg, fallbackCount: fallback.length },
      },
    };
  }
}
