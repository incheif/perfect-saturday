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

      // Retry on transient 429 or 5xx responses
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

export interface TracedOutcome<T> {
  result: T;
  traceEvent: TraceEvent;
}

export async function executeWithTrace<T>(
  tool: string,
  fn: () => Promise<{
    result: T;
    status: TraceEvent["status"];
    summary: string;
    metadata?: Record<string, unknown>;
  }>
): Promise<TracedOutcome<T>> {
  const startedAt = new Date().toISOString();
  const startMs = Date.now();
  const id = `${tool}-${startMs}-${Math.random().toString(36).slice(2, 7)}`;

  try {
    const outcome = await fn();
    return {
      result: outcome.result,
      traceEvent: {
        id,
        tool,
        status: outcome.status,
        startedAt,
        durationMs: Math.max(1, Date.now() - startMs),
        summary: outcome.summary,
        metadata: outcome.metadata,
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    throw Object.assign(new Error(message), {
      traceEvent: {
        id,
        tool,
        status: "error",
        startedAt,
        durationMs: Math.max(1, Date.now() - startMs),
        summary: `Failed: ${message}`,
      } satisfies TraceEvent,
    });
  }
}
