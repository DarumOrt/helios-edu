"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { useSession } from "@/shared/auth/session";
import { fetcher } from "@/shared/lib/api-client";
import { mediaProgress, union } from "@/shared/lib/tracking/media";
import { newSessionId, tracker } from "@/shared/lib/tracking/tracker";
import type { ActivityProgress, ProgressSnapshot, TrackingVerb } from "@/shared/lib/tracking/types";

export function useMediaTracking(
  courseId: string,
  activityId: string,
  activityType: "pdf" | "presentation" | "video",
  onViewed?: () => void,
  onComplete?: (coverage: number) => void,
) {
  const user = useSession((s) => s.user);
  const [sessionId] = useState(newSessionId);
  const {
    data: prior,
    error,
    mutate: refresh,
  } = useSWR<ActivityProgress | null>(
    `/api/tracking/progress?${new URLSearchParams({ courseId, activityId, userId: user.id, sessionId })}`,
    fetcher,
    { refreshInterval: 5000, dedupingInterval: 500 },
  );
  const [draft, setDraft] = useState<ProgressSnapshot>(() => ({
    sessionId,
    userId: user.id,
    activityId,
    activityType,
    coverage: 0,
    completed: false,
    activeTimeSec: 0,
    media: { watched: [], active: [], positionAt: 0 },
    ts: 0,
  }));
  const latest = useRef(draft);
  const sent = useRef(0);
  const [saveFailed, setSaveFailed] = useState(false);
  const opened = useRef(false);
  const notified = useRef(false);
  const stats = mediaProgress(prior, draft);

  function event(verb: TrackingVerb, position?: number, payload?: Record<string, unknown>) {
    tracker.event({
      courseId,
      sessionId,
      userId: user.id,
      activityId,
      activityType,
      verb,
      position,
      payload,
    });
  }

  function record(
    fields: Partial<
      Pick<ProgressSnapshot, "position" | "totalPages" | "durationSec" | "pauses" | "seeks" | "maxRate">
    >,
    watched?: number[],
    active?: number[],
  ) {
    // Вкладка хранит собственные интервалы, даже если первый GET ещё не удался.
    if (!isActiveTab()) return;
    if (watched && !opened.current) {
      opened.current = true;
      event("opened");
      onViewed?.();
    }
    const prev = latest.current;
    const ts = Math.max(Date.now(), prev.ts + 1);
    const media = prev.media!;
    const next = {
      ...prev,
      ...fields,
      ts,
      media: {
        watched: watched ? union(media.watched, [watched]) : media.watched,
        active: active ? union(media.active, [active]) : media.active,
        positionAt: fields.position == null ? media.positionAt : ts,
      },
    };
    latest.current = next;
    setDraft(next);
  }

  function saveNow(beacon = false) {
    const current = latest.current;
    if (prior === undefined || !current.ts || sent.current >= current.ts) return;
    const pending = tracker.progress({ ...current, courseId }, beacon);
    if (pending)
      return pending.then((ok) => {
        if (sent.current >= current.ts || ok === undefined) return;
        setSaveFailed(!ok);
        if (!ok) return;
        sent.current = current.ts;
        const progress = mediaProgress(prior, current);
        if (prior?.completed || notified.current || !progress.completed) return;
        notified.current = true;
        event("completed", current.position);
        onComplete?.(progress.coverage);
        toast.success("Материал засчитан", { description: `Просмотрено ${progress.coverage}%` });
        void refresh();
      });
  }
  const save = useEffectEvent(saveNow);
  const loaded = prior !== undefined;
  // Отправляем накопленное сразу после восстановления чтения или достижения порога.
  useEffect(() => {
    if (loaded) void save();
  }, [loaded, stats.completed]);

  useEffect(() => {
    const id = setInterval(() => save(), 4000);
    const flush = () => save(true);
    const sync = () => void save();
    const hide = () => {
      if (document.hidden) sync();
    };
    window.addEventListener("online", sync);
    window.addEventListener("blur", sync);
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", hide);
    return () => {
      clearInterval(id);
      window.removeEventListener("online", sync);
      window.removeEventListener("blur", sync);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", hide);
      flush();
      if (opened.current) {
        tracker.event({ courseId, sessionId, userId: user.id, activityId, activityType, verb: "closed" });
        tracker.flush(true);
      }
    };
  }, [courseId, sessionId, user.id, activityId, activityType]);

  const syncMessage =
    error || saveFailed
      ? "Не удалось синхронизировать прогресс. Оставьте вкладку открытой, мы повторим попытку автоматически."
      : undefined;
  return { prior, syncMessage, readyToView: loaded || Boolean(error), record, event, stats, saveNow };
}

export function isActiveTab() {
  return document.visibilityState === "visible" && document.hasFocus();
}
