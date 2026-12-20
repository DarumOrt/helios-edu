import { audit } from "@/mocks/audit-store";
import { NextResponse } from "next/server";
import { setGrade } from "@/mocks/gradebook-store";
import { findActivity } from "@/mocks/course-store";
import { backendForward } from "@/shared/lib/backend";
import { demoCourseReviewer, readJson } from "@/mocks/management-guards";

// POST { courseId, userId, itemId, grade } — оценка в журнале (grade: null — снять). Сервер — C#.
export async function POST(req: Request) {
  const forwarded = await backendForward(req, "/api/gradebook/grade");
  if (forwarded) return forwarded;
  const body = (await readJson(req)) as {
    courseId?: unknown;
    userId?: unknown;
    itemId?: unknown;
    grade?: unknown;
  } | null;
  if (
    !body ||
    typeof body.courseId !== "string" ||
    typeof body.userId !== "string" ||
    typeof body.itemId !== "string"
  )
    return NextResponse.json({ error: "Некорректный запрос" }, { status: 400 });
  // как в C#: ставит администратор или преподаватель своего курса
  const access = await demoCourseReviewer("grade.edit", body.courseId);
  if (access instanceof NextResponse) return access;
  const grade = body.grade ?? null;
  const max = findActivity(body.courseId, body.itemId)?.activity.maxGrade ?? 100;
  if (grade !== null && (typeof grade !== "number" || !Number.isFinite(grade) || grade < 0 || grade > max))
    return NextResponse.json(
      { error: "Проверьте поля формы", fields: { grade: `Оценка — число от 0 до ${max}` } },
      { status: 400 },
    );
  const row = setGrade(body.courseId, body.userId, body.itemId, grade);
  if (!row) return NextResponse.json({ error: "not found" }, { status: 404 });
  await audit("grade.updated", `${row.userName} · ${access.course.code} · ${body.itemId}`, [
    { field: "Оценка", ...(grade !== null && { after: String(grade) }) },
  ]);
  return NextResponse.json(row);
}
