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
