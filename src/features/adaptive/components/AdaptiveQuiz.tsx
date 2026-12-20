"use client";

import { useState } from "react";
import Link from "next/link";
import useSWR, { mutate } from "swr";
import { toast } from "sonner";
import { ArrowRight, CheckCircle2, ClipboardList, Lightbulb, RotateCcw, Trophy, XCircle } from "lucide-react";
import { ApiError, fetcher, previewHeaders } from "@/shared/lib/api-client";
import { remainingAttempts } from "@/shared/lib/content-validation";
import { Badge, Button, Card, CardBody, DataState, Progress, buttonVariants } from "@/shared/ui";
import { cn } from "@/shared/lib/utils";
import { useSession } from "@/shared/auth/session";
import { newSessionId } from "@/shared/lib/tracking/tracker";
import { revalidateCourseProgress } from "@/shared/lib/revalidate-course-progress";
import type {
  AttemptItem,
  AnswerResult,
  AttemptResult,
  AttemptStart,
  AttemptsSummary,
  Skill,
} from "@/shared/types/domain";
import { adaptiveApi, adaptiveKeys, masteryPercent } from "../api";
import { AnswerInput } from "./AnswerInput";

interface QuestionState {
  draft?: unknown;
  hints?: string[];
  result?: AnswerResult;
  error?: string;
}

export function AdaptiveQuiz({ courseId, activityId }: { courseId: string; activityId: string }) {
  const user = useSession((s) => s.user);
  const {
    data: summary,
    error,
    mutate: refresh,
  } = useSWR<AttemptsSummary>(
    [adaptiveKeys.attempts(courseId, activityId), user.id],
    ([url]: [string, string]) => fetcher(url),
    { focusThrottleInterval: 0 },
  );
  const [starting, setStarting] = useState(false);
  const [finished, setFinished] = useState<AttemptResult | null>(null);

  // Только явный старт расходует попытку. При переходе в другую вкладку SWR обновляет сводку через GET.
  async function start() {
    if (!summary || starting) return;
    setStarting(true);
    try {
      const current = await adaptiveApi.startAttempt(courseId, activityId);
      await refresh({ ...summary, open: true, current }, { revalidate: false });
      setFinished(null);
    } catch (e) {
      const latest = await refresh().catch(() => undefined);
      if (e instanceof ApiError && e.status === 409 && latest && !latest.open) {
        toast.error(
          remainingAttempts(latest.maxAttempts, latest.used) === 0
            ? "Попытки закончились"
            : "В тесте пока нет вопросов",
        );
      } else if (!latest?.open) toast.error("Не удалось начать тест");
    } finally {
      setStarting(false);
    }
  }

  if (!summary || error)
    return (
      <DataState loading={!error} error={error}>
        {null}
      </DataState>
    );
  const left = remainingAttempts(summary.maxAttempts, summary.used);
  if (summary.current)
    return (
      <AttemptForm
        key={summary.current.attemptId}
        courseId={courseId}
        activityId={activityId}
        attempt={summary.current}
        onRefresh={() => void refresh()}
        onFinish={(result) => {
          setFinished(result);
          void refresh({ ...summary, open: false, current: undefined, used: summary.used + 1 });
        }}
      />
    );
  if (finished)
    return (
      <QuizResult
        result={finished}
        courseId={courseId}
        left={left}
        onAgain={left === 0 ? undefined : start}
        starting={starting}
      />
    );
  return <QuizStart summary={summary} left={left} onStart={start} starting={starting} />;
}

function AttemptForm({
  courseId,
  activityId,
  attempt,
  onRefresh,
  onFinish,
}: {
  courseId: string;
  activityId: string;
  attempt: AttemptStart;
  onRefresh: () => void;
  onFinish: (result: AttemptResult) => void;
}) {
  const { data: skills } = useSWR<Skill[]>(`/api/courses/${encodeURIComponent(courseId)}/skills`, fetcher);
  const user = useSession((s) => s.user);
  const [state, setState] = useState<Record<string, QuestionState>>({});
  const [busy, setBusy] = useState<string | null>(null);
  // завершение с пропущенными вопросами — только после подтверждения
  const [confirmedCount, setConfirmedCount] = useState<number | null>(null);

  const questions = attempt.questions;
  const answered = questions.filter((q) => q.answer || state[q.id]?.result).length;
  const confirming = confirmedCount === answered;
  const hintsFor = (q: AttemptItem) => {
    const saved = q.revealedHints ?? [];
    const local = state[q.id]?.hints ?? [];
    return saved.length >= local.length ? saved : local;
  };
  const skillTitle = (id: string) => skills?.find((s) => s.id === id)?.title ?? "Навык";
  const patch = (id: string, p: Partial<QuestionState>) =>
    setState((s) => ({ ...s, [id]: { ...s[id], ...p } }));

  const refreshRoute = () =>
    Promise.all([mutate(adaptiveKeys.progress(courseId)), mutate(adaptiveKeys.next(courseId))]);

  async function check(q: AttemptItem) {
    setBusy(q.id);
    try {
      const result = await adaptiveApi.answer(attempt.attemptId, q.id, state[q.id]?.draft);
      patch(q.id, { result, error: undefined });
      void refreshRoute();
    } catch (e) {
      onRefresh();
      if (e instanceof ApiError && e.status === 409) toast.info("Ответы обновлены в другой вкладке");
      else patch(q.id, { error: "Не удалось проверить ответ" });
    } finally {
      setBusy(null);
    }
  }

  async function takeHint(q: AttemptItem) {
    setBusy(q.id);
    try {
      const hint = await adaptiveApi.hint(attempt.attemptId, q.id);
      const hints = hintsFor(q);
      if (hint.level === hints.length + 1) patch(q.id, { hints: [...hints, hint.text] });
      else onRefresh();
    } catch (e) {
      onRefresh();
      toast.error(
        e instanceof ApiError && e.status === 409
          ? "Подсказка больше недоступна"
          : "Не удалось получить подсказку",
      );
    } finally {
      setBusy(null);
    }
  }

  async function finish() {
    if (answered < questions.length && !confirming) {
      setConfirmedCount(answered);
      return;
    }
    setConfirmedCount(null);
    setBusy("submit");
    try {
      const result = await adaptiveApi.submit(attempt.attemptId);
      onFinish(result);
      void revalidateCourseProgress(courseId);
      // результат теста — и в рейтинг группы (трекинг), как раньше
      void fetch("/api/tracking/progress", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...previewHeaders() },
        body: JSON.stringify({
          courseId,
          sessionId: newSessionId(),
          userId: user.id,
          activityId,
          activityType: "quiz",
          coverage: result.percent,
          activeTimeSec: 0,
          completed: true,
        }),
      }).catch(() => undefined);
      void refreshRoute();
    } catch {
      toast.error("Не удалось завершить тест");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardBody className="py-3">
          <div className="mb-1.5 flex items-center justify-between text-sm">
            <span className="font-medium">Отвечено</span>
            <span className="text-muted-foreground tabular-nums">
              {answered} из {questions.length}
            </span>
          </div>
          <Progress value={questions.length ? (answered / questions.length) * 100 : 0} />
          <p className="mt-2 text-xs text-muted-foreground">
            Ответ проверяется сразу. Подсказка помогает, но такой ответ не повышает освоение навыка.
          </p>
        </CardBody>
      </Card>

      {questions.map((q, idx) => {
        const s = state[q.id] ?? {};
        const result = s.result ?? (q.answer && { ...q.answer, skills: [] });
        const hints = hintsFor(q);
        const hintsLeft = q.hintsCount - hints.length;
        const done = Boolean(result);
        return (
          <Card
            key={q.id}
            className={cn(result && (result.isCorrect ? "ring-1 ring-success/40" : "ring-1 ring-danger/40"))}
          >
            <CardBody>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-md bg-primary-soft text-xs font-semibold text-primary">
                  {idx + 1}
                </span>
                <span className="text-xs text-muted-foreground">
                  Вопрос {idx + 1} из {questions.length}
                </span>
                {q.skillId && (
                  <Badge
                    tone="outline"
                    className="ml-auto max-w-full rounded-lg wrap-anywhere whitespace-normal"
                  >
                    {skillTitle(q.skillId)}
                  </Badge>
                )}
              </div>
              <div className="mb-4 text-base font-medium">{q.text}</div>

              <AnswerInput
                question={q}
                value={q.answer?.given ?? s.draft}
                disabled={done || busy === q.id}
                onChange={(draft) => patch(q.id, { draft, error: undefined })}
                correct={result?.correct}
              />

              {hints.length > 0 && (
                <ol className="mt-3 space-y-1.5">
                  {hints.map((h, i) => (
                    <li key={i} className="flex gap-2 rounded-md bg-sun-soft px-3 py-2 text-sm">
                      <Lightbulb size={16} className="mt-0.5 shrink-0 text-warning" aria-hidden />
                      <span>
                        <span className="font-medium">Подсказка {i + 1}.</span> {h}
                      </span>
                    </li>
                  ))}
                </ol>
              )}

              {result && <Feedback result={result} skillTitle={skillTitle} hinted={hints.length > 0} />}
              {!done && s.error && (
                <p role="alert" className="mt-3 text-sm text-danger">
                  {s.error}
                </p>
              )}

              {!done && (
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button
                    onClick={() => check(q)}
                    disabled={s.draft === undefined || s.draft === "" || busy !== null}
                  >
                    Проверить
                  </Button>
                  {hintsLeft > 0 && (
                    <Button variant="ghost" onClick={() => takeHint(q)} disabled={busy !== null}>
                      <Lightbulb size={16} aria-hidden /> Подсказка ({hintsLeft})
                    </Button>
                  )}
                </div>
              )}
            </CardBody>
          </Card>
        );
      })}

      <div className="sticky bottom-0 z-10 flex flex-col gap-2 border-t bg-background py-3">
        {confirming && (
          <p
            role="alert"
            className="rounded-md bg-warning-soft px-4 py-2 text-sm text-warning shadow-elevate"
          >
            Без ответа {questions.length - answered} из {questions.length} — они засчитаются как неверные.
            Завершить?
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          {confirming && (
            <Button variant="outline" onClick={() => setConfirmedCount(null)} className="shadow-elevate">
              Продолжить тест
            </Button>
          )}
          <Button onClick={finish} disabled={busy !== null} size="lg" className="shadow-elevate">
            {busy === "submit"
              ? "Завершаем…"
              : confirming
                ? "Да, завершить"
                : answered < questions.length
                  ? "Завершить досрочно"
                  : "Завершить тест"}
          </Button>
        </div>
      </div>
    </div>
  );
}

function Feedback({
  result,
  skillTitle,
  hinted,
}: {
  result: AnswerResult;
  skillTitle: (id: string) => string;
  hinted: boolean;
}) {
  return (
    <div aria-live="polite" className="mt-4 space-y-2">
      <p
        className={cn(
          "flex items-center gap-2 text-sm font-medium",
          result.isCorrect ? "text-success" : "text-danger",
        )}
      >
        {result.isCorrect ? <CheckCircle2 size={16} aria-hidden /> : <XCircle size={16} aria-hidden />}
        {result.isCorrect ? (hinted ? "Верно, с подсказкой" : "Верно") : "Неверно"}
      </p>
      {result.skills.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {result.skills.map((c) => (
            <li
              key={c.skillId}
              className="rounded-full bg-muted px-2.5 py-1 font-mono text-xs text-muted-foreground"
              title="Вероятность, что навык освоен (модель BKT)"
            >
              {skillTitle(c.skillId)}: {masteryPercent(c.before)} → {masteryPercent(c.after)}
              {c.status === "mastered" && " (освоен)"}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const attemptsLeft = (left: number | null) =>
  left == null ? "Попыток — без ограничения" : left > 0 ? `Осталось попыток: ${left}` : "Попытки закончились";

function QuizStart({
  summary,
  left,
  onStart,
  starting,
}: {
  summary: AttemptsSummary;
  left: number | null;
  onStart: () => void;
  starting: boolean;
}) {
  return (
    <Card>
      <CardBody className="py-10 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-primary-soft text-primary">
          <ClipboardList size={24} aria-hidden />
        </div>
        <p className="mt-4 text-sm text-muted-foreground">
          {attemptsLeft(left)}
          {summary.used > 0 && `. Завершено: ${summary.used}`}
        </p>
        {summary.bestPercent != null && (
          <p className="mt-1 text-sm">
            Лучший результат: <span className="font-mono font-semibold">{summary.bestPercent}%</span> — он
            идёт в оценку
          </p>
        )}
        <Button className="mt-6" size="lg" onClick={onStart} disabled={starting || left === 0}>
          {left === 0 ? "Попытки закончились" : summary.used > 0 ? "Начать заново" : "Начать тест"}
        </Button>
      </CardBody>
    </Card>
  );
}

function QuizResult({
  result,
  courseId,
  onAgain,
  starting,
  left,
}: {
  result: AttemptResult;
  courseId: string;
  /** нет — попытки закончились */
  onAgain?: () => void;
  starting: boolean;
  /** сколько попыток осталось (сводка обновляется после завершения); null — без ограничения */
  left: number | null;
}) {
  return (
    <Card className="overflow-hidden">
      <CardBody className="py-12 text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-success-soft text-success">
          <Trophy size={28} aria-hidden />
        </div>
        <div className="mt-4 text-sm text-muted-foreground">Тест завершён</div>
        <div className="mt-2 text-5xl font-bold tabular-nums">
          {result.score}
          <span className="text-2xl text-muted-foreground"> / {result.max}</span>
        </div>
        <Badge tone={result.percent >= 80 ? "success" : "warning"} className="mt-3">
          {result.percent}%
        </Badge>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Link href={`/courses/${courseId}`} className={buttonVariants()}>
            К курсу <ArrowRight size={16} aria-hidden />
          </Link>
          {onAgain && (
            <Button variant="outline" onClick={onAgain} disabled={starting}>
              <RotateCcw size={16} aria-hidden /> Пройти ещё раз
            </Button>
          )}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">{attemptsLeft(left)}</p>
      </CardBody>
    </Card>
  );
}
