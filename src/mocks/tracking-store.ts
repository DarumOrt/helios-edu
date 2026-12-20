import type {
  TrackingEvent,
  ProgressSnapshot,
  ActivityProgress,
  LeaderboardEntry,
  LessonStatRow,
  TrackedActivityType,
} from "@/shared/lib/tracking/types";
import { canTrackMaterial, mediaProgress } from "@/shared/lib/tracking/media";
import { users, cohorts } from "./data";
import { findDemoCourse, listDemoCourses } from "./course-store";

// In-memory "БД" мокапа. Привязана к globalThis, чтобы переживать HMR в dev.
// В проде: ingest → event store (ClickHouse) → агрегация → этот же интерфейс.

interface Store {
  events: (TrackingEvent & { courseId: string })[];
  progress: Map<string, ActivityProgress>; // key: userId::activityId
  seeded: boolean;
}

const g = globalThis as unknown as { __helios_tracking?: Store };
const store: Store =
  g.__helios_tracking ?? (g.__helios_tracking = { events: [], progress: new Map(), seeded: false });

// Материалы курса, участвующие в метриках: видео, PDF, презентации и тесты — из содержания курса,
// поэтому новый материал из конструктора сразу попадает в статистику.
const TRACKED: TrackedActivityType[] = ["video", "pdf", "presentation", "quiz"];

export function courseActivities(
  courseId: string,
): { id: string; type: TrackedActivityType; title: string; totalPages?: number }[] {
  return (findDemoCourse(courseId)?.sections ?? []).flatMap((s) =>
    s.activities
      .filter((a): a is typeof a & { type: TrackedActivityType } =>
        TRACKED.includes(a.type as TrackedActivityType),
      )
      .map((a) => ({ id: a.id, type: a.type, title: a.title, totalPages: a.pages })),
  );
}

/** Курс материала. id уникальны только внутри курса — если курс известен, передайте его как hint */
export function activityCourse(activityId: string, hint?: string | null): string | null {
  if (hint) return courseActivities(hint).some((a) => a.id === activityId) ? hint : null;
  return listDemoCourses().find((c) => courseActivities(c.id).some((a) => a.id === activityId))?.id ?? null;
}

function userInfo(userId: string) {
  const u = users.find((x) => x.id === userId);
  return { name: u?.name ?? "Студент", group: u?.group };
}

function key(userId: string, activityId: string, courseId: string | null) {
  return JSON.stringify([courseId, userId, activityId]);
}

// ---- сид: правдоподобная активность группы М1227 по курсу c-dor-ai ----
function seed() {
  if (store.seeded) return;
  store.seeded = true;

  const roster = (cohorts.find((c) => c.name === "М1227")?.memberIds ?? []).filter(
    (id) => id !== "u-stud-2", // текущего пользователя оставим "в процессе", он наберёт сам
  );

  // профили вовлечённости: [videoCov, presPages, pdfPages, quizScore]
  const profiles: Record<string, [number, number, number, number]> = {
    "u-stud-1": [100, 14, 8, 95], // Соколова — отличница
    "u-stud-3": [96, 13, 8, 88], // Кузьмин
    "u-stud-5": [74, 9, 6, 70],
    "u-stud-6": [88, 12, 7, 82],
    "u-stud-7": [40, 5, 3, 55], // отстаёт
    "u-stud-8": [62, 10, 4, 64],
    "u-stud-9": [91, 13, 8, 86],
    "u-stud-10": [55, 6, 5, 61],
    "u-stud-11": [100, 14, 8, 92],
    "u-stud-12": [33, 4, 2, 48], // отстаёт
    "u-stud-13": [80, 11, 6, 77],
    "u-stud-14": [68, 9, 5, 72],
    "u-stud-15": [85, 12, 7, 80],
    "u-stud-16": [47, 6, 3, 58],
    "u-stud-17": [93, 14, 8, 90],
  };

  const now = Date.now();
  for (const userId of roster) {
    const p = profiles[userId] ?? [50, 7, 4, 60];
    const [vCov, presPages, pdfPages, quiz] = p;
    upsert({
      sessionId: "seed",
      userId,
      activityId: "mv1",
      activityType: "video",
      coverage: vCov,
      activeTimeSec: Math.round((vCov / 100) * 700),
      completed: vCov >= 90,
      seeks: Math.floor(Math.random() * 4),
      pauses: Math.floor(Math.random() * 3),
      maxRate: Math.random() > 0.6 ? 1.5 : 1,
      durationSec: 720,
      ts: now - Math.random() * 4 * 86400000,
    });
    upsert({
      sessionId: "seed",
      userId,
      activityId: "mp1",
      activityType: "presentation",
      coverage: Math.round((presPages / 14) * 100),
      activeTimeSec: presPages * 25,
      completed: presPages / 14 >= 0.8,
      pagesViewed: presPages,
      totalPages: 14,
      ts: now - Math.random() * 3 * 86400000,
    });
    upsert({
      sessionId: "seed",
      userId,
      activityId: "md1",
      activityType: "pdf",
      coverage: Math.round((pdfPages / 8) * 100),
      activeTimeSec: pdfPages * 30,
      completed: pdfPages / 8 >= 0.8,
      pagesViewed: pdfPages,
      totalPages: 8,
      ts: now - Math.random() * 3 * 86400000,
    });
    upsert({
      sessionId: "seed",
      userId,
      activityId: "mq1",
      activityType: "quiz",
      coverage: quiz,
      activeTimeSec: 200 + Math.floor(Math.random() * 300),
      completed: true,
      ts: now - Math.random() * 2 * 86400000,
    });
  }

  // текущий пользователь (Вагулин) — частичный старт, остальное наберёт вживую
  upsert({
    sessionId: "seed",
    userId: "u-stud-2",
    activityId: "md1",
    activityType: "pdf",
    coverage: 50,
    activeTimeSec: 120,
    completed: false,
    pagesViewed: 4,
    totalPages: 8,
    ts: now - 86400000,
  });
}

export function canTrackActivity(courseId: string, activityId: string) {
  return (
    findDemoCourse(courseId)?.sections?.some((section) =>
      section.activities.some((a) => a.id === activityId && canTrackMaterial(a)),
    ) ?? false
  );
}

export function upsert(s: ProgressSnapshot, courseId = "c-dor-ai") {
  const k = key(s.userId, s.activityId, courseId);
  const prev = store.progress.get(k);
  const info = userInfo(s.userId);
  const merged: ActivityProgress = {
    ...s,
    userName: info.name,
    group: info.group,
    firstAt: prev?.firstAt ?? s.ts,
    lastAt: s.ts,
    sessions: prev && prev.sessionId !== s.sessionId ? prev.sessions + 1 : (prev?.sessions ?? 1),
    // покрытие/время не должны уменьшаться (объединение сессий)
    coverage: Math.max(prev?.coverage ?? 0, s.coverage),
    activeTimeSec: Math.max(prev?.activeTimeSec ?? 0, s.activeTimeSec),
    pagesViewed: Math.max(prev?.pagesViewed ?? 0, s.pagesViewed ?? 0),
    completed: (prev?.completed ?? false) || s.completed,
    ...(s.media && mediaProgress(prev, s)),
  };
  store.progress.set(k, merged);
}

export function ingest(events: TrackingEvent[], courseId: string) {
  store.events.push(...events.map((e) => ({ ...e, courseId })));
  if (store.events.length > 5000) store.events = store.events.slice(-5000);
}

export function getProgress(
  userId: string,
  activityId: string,
  courseId: string | null,
): ActivityProgress | null {
  seed();
  return store.progress.get(key(userId, activityId, courseId)) ?? null;
}

export function getActivityEvents(
  activityId: string,
  courseId: string | null,
  userId?: string,
): TrackingEvent[] {
  seed();
  return store.events
    .filter((e) => e.activityId === activityId && e.courseId === courseId && (!userId || e.userId === userId))
    .sort((a, b) => a.ts - b.ts);
}

// статистика по уроку (одна активность) — для преподавателя
export function lessonStats(activityId: string, courseId: string | null): LessonStatRow[] {
  seed();
  const roster = rosterForCourse(courseId);
  return roster.map((userId) => {
    const p = store.progress.get(key(userId, activityId, courseId));
    const info = userInfo(userId);
    const status: LessonStatRow["status"] = !p ? "not_started" : p.completed ? "completed" : "in_progress";
    return {
      userId,
      userName: info.name,
      group: info.group,
      coverage: p?.coverage ?? 0,
      activeTimeSec: p?.activeTimeSec ?? 0,
      completed: p?.completed ?? false,
      seeks: p?.seeks,
      pagesViewed: p?.pagesViewed,
      totalPages: p?.totalPages,
      lastAt: p?.lastAt ?? null,
      status,
    };
  });
}

function rosterForCourse(_courseId: string | null): string[] {
  // в мокапе все метрики идут по М1227
  return (cohorts.find((c) => c.name === "М1227")?.memberIds ?? []).slice();
}

// агрегированная статистика курса: по каждой активности
export function courseStats(courseId: string) {
  seed();
  const acts = courseActivities(courseId);
  const roster = rosterForCourse(courseId);
  return acts.map((a) => {
    const rows = roster.map((u) => store.progress.get(key(u, a.id, courseId)));
    const present = rows.filter(Boolean) as ActivityProgress[];
    const completed = present.filter((r) => r.completed).length;
    const avgCoverage = present.length
      ? Math.round(present.reduce((s, r) => s + r.coverage, 0) / present.length)
      : 0;
    const avgTime = present.length
      ? Math.round(present.reduce((s, r) => s + r.activeTimeSec, 0) / present.length)
      : 0;
    return {
      activityId: a.id,
      title: a.title,
      type: a.type,
      started: present.length,
      completed,
      total: roster.length,
      avgCoverage,
      avgTimeSec: avgTime,
    };
  });
}

// таблица лидеров по группе/курсу
export function leaderboard(courseId: string, currentUserId?: string): LeaderboardEntry[] {
  seed();
  const acts = courseActivities(courseId);
  const content = acts.filter((a) => a.type !== "quiz");
  const quizzes = acts.filter((a) => a.type === "quiz");
  const roster = rosterForCourse(courseId);

  const entries = roster.map((userId) => {
    const info = userInfo(userId);
    const contentCovs = content.map((a) => store.progress.get(key(userId, a.id, courseId))?.coverage ?? 0);
    const avgCoverage = contentCovs.length
      ? Math.round(contentCovs.reduce((s, c) => s + c, 0) / contentCovs.length)
      : 0;
    const quizScores = quizzes
      .map((a) => store.progress.get(key(userId, a.id, courseId))?.coverage)
      .filter((v): v is number => v != null);
    const quizAvg = quizScores.length
      ? Math.round(quizScores.reduce((s, c) => s + c, 0) / quizScores.length)
      : null;
    const materialsCompleted = acts.filter(
      (a) => store.progress.get(key(userId, a.id, courseId))?.completed,
    ).length;

    // композитный балл: 50% покрытие материалов + 30% тесты + 20% доля завершённого
    const completionRate = (materialsCompleted / acts.length) * 100;
    const score = Math.round(avgCoverage * 0.5 + (quizAvg ?? 0) * 0.3 + completionRate * 0.2);

    // streak — псевдослучайный, но стабильный по id
    const streak = (userId.charCodeAt(userId.length - 1) % 6) + (materialsCompleted > 2 ? 4 : 1);

    return {
      userId,
      userName: info.name,
      group: info.group ?? "—",
      score,
      materialsCompleted,
      materialsTotal: acts.length,
      avgCoverage,
      quizAvg,
      streak,
      isCurrentUser: userId === currentUserId,
    };
  });

  entries.sort((a, b) => b.score - a.score || b.avgCoverage - a.avgCoverage);
  return entries.map((e, i) => ({ ...e, rank: i + 1 }));
}
