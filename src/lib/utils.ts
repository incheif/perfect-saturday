import { TraceEvent } from "@/lib/schemas";

export interface RetryOptions {
  timeoutMs: number;
  retries: number;
  retryDelayMs?: number;
}

export async function fetchWithTimeoutAndRetry(
  url: string,
  init: RequestInit,
  options: RetryOptions
): Promise<Response> {
  const { timeoutMs, retries, retryDelayMs = 400 } = options;
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        ...init,
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (response.ok) {
        return response;
      }

      if ((response.status === 429 || response.status >= 500) && attempt < retries) {
        await new Promise((r) => setTimeout(r, retryDelayMs * (attempt + 1)));
        continue;
      }

      throw new Error(`HTTP ${response.status} ${response.statusText}`);
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, retryDelayMs * (attempt + 1)));
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Network request failed after retries");
}

export function formatMinutesToHHMM(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const hours = Math.floor(clamped / 60);
  const mins = clamped % 60;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

export function parseHHMMToMinutes(value: string, fallbackMinutes = 600): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return fallbackMinutes;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return fallbackMinutes;
  return h * 60 + m;
}

export function haversineKm(
  lat1?: number,
  lon1?: number,
  lat2?: number,
  lon2?: number
): number | undefined {
  if (
    lat1 === undefined ||
    lon1 === undefined ||
    lat2 === undefined ||
    lon2 === undefined
  ) {
    return undefined;
  }
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

export function estimateTravelBetweenStops(
  prevLat?: number,
  prevLon?: number,
  nextLat?: number,
  nextLon?: number,
  budgetInr = 2500
): { minutes: number; costInr: number; distanceKm?: number } {
  const dist = haversineKm(prevLat, prevLon, nextLat, nextLon);
  if (dist === undefined) {
    return {
      minutes: 20,
      costInr: Math.min(120, Math.round(budgetInr * 0.05)),
    };
  }
  if (dist <= 1.0) {
    return { minutes: 12, costInr: 0, distanceKm: dist };
  }
  const minutes = Math.max(12, Math.min(45, Math.round(10 + dist * 4.5)));
  const rawCost = Math.min(250, Math.round(35 + dist * 22));
  const costInr = Math.min(rawCost, Math.max(0, Math.round(budgetInr * 0.12)));
  return { minutes, costInr, distanceKm: dist };
}

export type TraceEmitter = (event: TraceEvent) => void;
