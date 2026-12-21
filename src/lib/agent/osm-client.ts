import { KNOWN_CITIES, CityCoordinates } from "@/data/fallback-places";
import { fetchWithTimeoutAndRetry } from "@/lib/utils";
import { agentCache } from "@/lib/agent/cache";

export interface OverpassElement {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

interface OverpassResponse {
  elements?: OverpassElement[];
}

interface NominatimItem {
  lat: string;
  lon: string;
  display_name: string;
  name?: string;
  osm_type?: "node" | "way" | "relation";
  osm_id?: number;
  class?: string;
  type?: string;
  extratags?: Record<string, string>;
  address?: Record<string, string>;
}

const DEFAULT_OVERPASS_URL = "https://overpass-api.de/api/interpreter";

export async function resolveCityCoordinates(
  city: string
): Promise<CityCoordinates | null> {
  const key = city.trim().toLowerCase();
  if (!key) return null;
  if (KNOWN_CITIES[key]) {
    return KNOWN_CITIES[key];
  }

  const cached = agentCache.get<CityCoordinates>(`geo:${key}`);
  if (cached) return cached;

  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(city)}`;
    const res = await fetchWithTimeoutAndRetry(
      url,
      {
        headers: {
          "User-Agent": "PerfectSaturdayPlanner/1.0 (hiring-assignment)",
          Accept: "application/json",
        },
      },
      { timeoutMs: 4000, retries: 1 }
    );
    const data = (await res.json()) as NominatimItem[];
    if (!Array.isArray(data) || data.length === 0) return null;
    const lat = Number(data[0].lat);
    const lon = Number(data[0].lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

    const coords: CityCoordinates = {
      lat,
      lon,
      displayName: city.trim(),
    };
    agentCache.set(`geo:${key}`, coords, 30 * 60 * 1000);
    return coords;
  } catch {
    return null;
  }
}

export async function queryOverpass(query: string): Promise<OverpassElement[]> {
  const cacheKey = `overpass:${query.replace(/\s+/g, " ").trim()}`;
  const cached = agentCache.get<OverpassElement[]>(cacheKey);
  if (cached) return cached;

  const endpoint = process.env.OVERPASS_API_URL || DEFAULT_OVERPASS_URL;
  const res = await fetchWithTimeoutAndRetry(
    endpoint,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": "PerfectSaturdayPlanner/1.0 (hiring-assignment)",
      },
      body: `data=${encodeURIComponent(query)}`,
    },
    { timeoutMs: 7000, retries: 1, retryDelayMs: 500 }
  );

  const json = (await res.json()) as OverpassResponse;
  const elements = Array.isArray(json.elements) ? json.elements : [];
  if (elements.length > 0) {
    agentCache.set(cacheKey, elements, 10 * 60 * 1000);
  }
  return elements;
}

export async function searchNominatimPlaces(
  queries: string[],
  limitPerQuery = 5
): Promise<OverpassElement[]> {
  const cacheKey = `nominatim-poi:${queries.join("|")}:${limitPerQuery}`;
  const cached = agentCache.get<OverpassElement[]>(cacheKey);
  if (cached) return cached;

  const results = await Promise.all(
    queries.map(async (q) => {
      try {
        const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&extratags=1&addressdetails=1&limit=${limitPerQuery}&q=${encodeURIComponent(q)}`;
        const res = await fetchWithTimeoutAndRetry(
          url,
          {
            headers: {
              "User-Agent": "PerfectSaturdayPlanner/1.0 (hiring-assignment)",
              Accept: "application/json",
            },
          },
          { timeoutMs: 5000, retries: 0 }
        );
        const items = (await res.json()) as NominatimItem[];
        if (!Array.isArray(items)) return [];

        return items
          .filter((item) => item.name && item.osm_id && item.osm_type)
          .map((item): OverpassElement => {
            const tags: Record<string, string> = {
              ...(item.extratags ?? {}),
              name: item.name!,
            };
            if (item.class && item.type) {
              tags[item.class] = item.type;
            }
            if (item.address?.suburb) tags["addr:suburb"] = item.address.suburb;
            if (item.address?.road) tags["addr:street"] = item.address.road;

            return {
              type: item.osm_type!,
              id: item.osm_id!,
              lat: Number(item.lat),
              lon: Number(item.lon),
              tags,
            };
          });
      } catch {
        return [];
      }
    })
  );

  const flattened = results.flat();
  if (flattened.length > 0) {
    agentCache.set(cacheKey, flattened, 10 * 60 * 1000);
  }
  return flattened;
}
