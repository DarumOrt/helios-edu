import { getDemoActor } from "@/mocks/demo-actor";
import { NextResponse } from "next/server";
import { canTrackActivity, ingest } from "@/mocks/tracking-store";
import { backendForward } from "@/shared/lib/backend";
import type { TrackingEvent } from "@/shared/lib/tracking/types";

// POST { courseId, events } — события просмотра. Сервер — C# («пульс» не хранится), демо — моки.
export async function POST(req: Request) {
  const forwarded = await backendForward(req, "/api/tracking/events");
  if (forwarded) return forwarded;
  if ((await getDemoActor()).role === "admin") return NextResponse.json({ ok: true, accepted: 0 });
  try {
    const body = (await req.json()) as { events: TrackingEvent[]; courseId: string };
    const events = body.events.filter((e) => canTrackActivity(body.courseId, e.activityId));
    ingest(events, body.courseId);
    return NextResponse.json({ ok: true, accepted: events.length });
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
}
