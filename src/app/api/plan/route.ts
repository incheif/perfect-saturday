import { NextRequest, NextResponse } from "next/server";
import { runSaturdayPlannerAgent } from "@/lib/agent/orchestrator";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const wantsStream =
      req.nextUrl.searchParams.get("stream") === "1" ||
      req.headers.get("accept")?.includes("text/event-stream");

    if (!wantsStream) {
      const result = await runSaturdayPlannerAgent(body);
      return NextResponse.json(result, { status: 200 });
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const sendEvent = (event: string, data: unknown) => {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
          );
        };

        try {
          const result = await runSaturdayPlannerAgent(body, (traceEvent) => {
            sendEvent("trace", traceEvent);
          });
          sendEvent("result", result);
        } catch (err) {
          const message =
            err instanceof Error ? err.message : "Unexpected server error";
          sendEvent("result", {
            status: "error",
            error: message,
            trace: [],
          });
        } finally {
          controller.close();
        }
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Unexpected server error";
    return NextResponse.json(
      {
        status: "error",
        error: message,
        trace: [],
      },
      { status: 500 }
    );
  }
}
