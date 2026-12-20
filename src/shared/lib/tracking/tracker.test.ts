import { afterEach, expect, it, vi } from "vitest";
import { tracker } from "./tracker";

const snapshot = {
  sessionId: "session",
  courseId: "course",
  userId: "student",
  activityId: "doc",
  activityType: "pdf" as const,
  coverage: 0,
  completed: false,
  activeTimeSec: 0,
  ts: 1,
  totalPages: 5,
  media: { watched: [[0, 4]], active: [], positionAt: 1 },
};

afterEach(() => {
  vi.unstubAllGlobals();
});

it("после ошибки записи подтверждает только принятый снимок", async () => {
  const send = vi
    .fn()
    .mockRejectedValueOnce(new TypeError("offline"))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ ok: true, accepted: 1 }));
  vi.stubGlobal("fetch", send);
  expect(await tracker.progress(snapshot)).toBe(false);
  expect(await tracker.progress(snapshot)).toBe(false);
  expect(await tracker.progress(snapshot)).toBe(true);
});

it("в режиме инспекции успешный ответ не подтверждает запись", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ ok: true, accepted: 0 }));
  expect(await tracker.progress(snapshot)).toBeUndefined();
});
