import { NextRequest, NextResponse } from "next/server";
import { runSaturdayPlannerAgent } from "@/lib/agent/orchestrator";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const result = await runSaturdayPlannerAgent(body);
    return NextResponse.json(result, { status: 200 });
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
