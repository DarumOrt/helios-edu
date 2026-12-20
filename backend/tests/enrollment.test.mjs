import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { apiUrl, get, login } from "./client.mjs";

for (const [name, baseUrl] of [
  ["C#", apiUrl],
  ...(process.env.TEST_WEB_URL ? [["Next.js", process.env.TEST_WEB_URL]] : []),
]) {
  test(`${name}: преподаватель создаёт курс, назначает группы, записывает индивидуально и по слову`, async () => {
    const tutor = await login(baseUrl, "tutor@pspu.ru");
    const organizer = await login(baseUrl, "organizer@pspu.ru");
    const stranger = await login(baseUrl, "tutor2@pspu.ru");
    const student = await login(baseUrl);
    const unique = randomUUID().slice(0, 8);
    const code = [...randomBytes(6)].map((b) => String.fromCharCode(65 + (b % 26))).join("") + "-456";
    const send = (actor, method, path, body) =>
      fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          Cookie: actor.cookie,
          Origin: new URL(baseUrl).origin,
          "Content-Type": "application/json",
          "X-Helios-Client": "web",
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(15000),
      });
    const expect = async (response, status = 200) => {
      const text = await response.text();
      assert.equal(response.status, status, text);
      return text ? JSON.parse(text) : null;
    };
    const users = [],
      groups = [];
    let course;
    try {
      const payload = {
        code,
        title: `Курс преподавателя ${unique}`,
        category: "Практика",
        faculty: "ИНЭК",
        description: "",
      };
      await expect(await send(student, "POST", "/api/courses", payload), 403);
      await expect(await send(tutor, "POST", "/api/courses", { ...payload, tutorId: stranger.user.id }), 403);
      course = await expect(await send(tutor, "POST", "/api/courses", payload), 201);
      assert.equal(course.faculty, "ИНЭК");
      assert.equal(course.tutorId, tutor.user.id);
      assert.equal(course.status, "draft");
      const root = `/api/courses/${course.id}`;
      await expect(await get(baseUrl, `${root}/enrollment`, stranger.cookie), 404);
      await expect(await get(baseUrl, `${root}/enrollment`, student.cookie), 403);
      for (let i = 0; i < 2; i++)
        groups.push(
          await expect(await send(organizer, "POST", "/api/cohorts", { name: `З-${unique}-${i}` }), 201),
        );
      for (let i = 0; i < 4; i++)
        users.push(
          await expect(
            await send(organizer, "POST", "/api/users", {
              name: `Запись Фамилия${unique} ${i}`,
              email: `enrollment-${unique}-${i}@example.org`,
              role: "student",
              ...(i < 2 ? { group: groups[i].name } : {}),
            }),
            201,
          ),
        );
      const grouped = await login(baseUrl, users[0].user.email, users[0].temporaryPassword);
      const manual = await login(baseUrl, users[2].user.email, users[2].temporaryPassword);
      const self = await login(baseUrl, users[3].user.email, users[3].temporaryPassword);
      const ids = groups.map((g) => g.id);
      await expect(await send(tutor, "PATCH", root, { status: "published" }));
      await Promise.all(
        [tutor, organizer].map(async (actor, i) =>
          expect(await send(actor, "PATCH", root, { addCohortIds: [ids[i], ids[i]] })),
        ),
      );
      const roster = async () => expect(await get(baseUrl, `${root}/enrollment`, tutor.cookie));
      assert.deepEqual((await roster()).cohortIds.sort(), [...ids].sort());
      await expect(await send(tutor, "PATCH", root, { addCohortIds: [ids[0]] }));
      await expect(await send(tutor, "PATCH", root, { addCohortIds: ["missing"] }), 400);
      await expect(await send(tutor, "PATCH", root, { addCohortIds: ids, cohortIds: [] }), 400);
      await expect(await send(tutor, "PATCH", root, { cohortIds: [] }), 409);
      await expect(
        await send(organizer, "PATCH", root, {
          title: "Устаревшее название",
          expectedCohortIds: [ids[0]],
          cohortIds: [],
        }),
        409,
      );
      assert.equal((await expect(await get(baseUrl, root, tutor.cookie))).title, payload.title);
      await expect(
        await send(organizer, "PATCH", `/api/cohorts/${ids[0]}`, { courseIds: [], expectedCourseIds: [] }),
        409,
      );
      await expect(await send(tutor, "PATCH", root, { cohortIds: ["missing"] }), 400);
      await expect(await send(tutor, "PATCH", root, { tutorId: stranger.user.id }), 403);
      let info = await expect(await get(baseUrl, `${root}/enrollment`, tutor.cookie));
      assert.equal(info.students.length, 2);
      assert.deepEqual(
        info.students.map((s) => s.sources),
        [["group"], ["group"]],
      );
      const search = await expect(
        await get(
          baseUrl,
          `${root}/enrollment/students?q=${encodeURIComponent(`Фамилия${unique}`)}`,
          tutor.cookie,
        ),
      );
      assert.equal(search.length, 4);
      assert.ok(search.some((s) => s.email === manual.user.email));
      const byEmail = await expect(
        await get(
          baseUrl,
          `${root}/enrollment/students?q=${encodeURIComponent(manual.user.email)}`,
          tutor.cookie,
        ),
      );
      assert.deepEqual(
        byEmail.map((s) => s.id),
        [manual.user.id],
      );
      await expect(
        await send(stranger, "POST", `${root}/enrollment/students`, { userId: manual.user.id }),
        404,
      );
      await expect(
        await send(student, "POST", `${root}/enrollment/students`, { userId: manual.user.id }),
        403,
      );
      await expect(
        await send(tutor, "POST", `${root}/enrollment/students`, { userId: stranger.user.id }),
        400,
      );
      await Promise.all(
        [1, 2].map(async () =>
          expect(await send(tutor, "POST", `${root}/enrollment/students`, { userId: manual.user.id })),
        ),
      );
      assert.equal((await expect(await get(baseUrl, root, manual.cookie))).id, course.id);
      assert.equal((await expect(await get(baseUrl, "/api/auth/me", manual.cookie))).group, undefined);
      await expect(await send(self, "POST", `${root}/enroll`, { keyword: "секрет" }), 403);
      for (const keyword of ["", "кот", true, "я".repeat(65)]) {
        const bad = await expect(await send(tutor, "PUT", `${root}/enrollment/key`, { keyword }), 400);
        assert.equal(bad.fields.keyword, "Кодовое слово — от 4 до 64 символов");
      }
      await expect(await send(tutor, "PUT", `${root}/enrollment/key`, { keyword: "Секрет 2026" }));
      const catalog = (await expect(await get(baseUrl, "/api/catalog", self.cookie))).find(
        (c) => c.id === course.id,
      );
      assert.equal(catalog.selfEnrollment, true);
      assert.equal(catalog.accessible, false);
      assert.ok(!JSON.stringify(catalog).includes("Секрет"));
      const bad = await expect(
        await send(self, "POST", `${root}/enroll`, {
          keyword: "секрет 2026",
          userId: manual.user.id,
          role: "tutor",
        }),
        400,
      );
      assert.equal(bad.fields.keyword, "Неверное кодовое слово");
      await expect(await send(student, "PUT", `${root}/enrollment/key`, { keyword: "Другое" }), 403);
      await expect(await send(stranger, "PUT", `${root}/enrollment/key`, { keyword: "Другое" }), 404);
      await expect(await send(tutor, "POST", `${root}/enroll`, { keyword: "Секрет 2026" }), 403);
      await Promise.all(
        [1, 2].map(async () =>
          expect(
            await send(self, "POST", `${root}/enroll`, {
              keyword: "  Секрет 2026  ",
              userId: student.user.id,
            }),
          ),
        ),
      );
      assert.equal((await expect(await get(baseUrl, root, self.cookie))).id, course.id);
      info = await expect(await get(baseUrl, `${root}/enrollment`, tutor.cookie));
      assert.equal(info.students.length, 4);
      assert.deepEqual(info.students.find((s) => s.id === self.user.id).sources, ["self"]);
      assert.deepEqual(info.students.find((s) => s.id === manual.user.id).sources, ["manual"]);
      assert.ok(!info.students.some((s) => s.id === student.user.id));
      assert.equal((await expect(await get(baseUrl, root, tutor.cookie))).enrolled, 4);
      // Повторная запись через другой способ не удваивает участника; снятие группы не отнимает индивидуальную запись.
      await expect(await send(tutor, "POST", `${root}/enrollment/students`, { userId: users[0].user.id }));
      assert.equal((await expect(await get(baseUrl, root, tutor.cookie))).enrolled, 4);
      const access = (actor, action, target, studentIds = []) =>
        send(actor, "POST", `${root}/enrollment/access/${action}/${target}`, { studentIds });
      for (const [action, target] of [
        ["exclude", grouped.user.id],
        ["restore", grouped.user.id],
        ["exclude-group", groups[0].id],
        ["detach", groups[0].id],
      ]) {
        await expect(await access(student, action, target), 403);
        await expect(await access(stranger, action, target), 404);
      }
      await expect(await access(tutor, "exclude", grouped.user.id), 204);
      await expect(await send(tutor, "PATCH", root, { addCohortIds: ids }));
      await expect(await get(baseUrl, root, grouped.cookie), 404);
      await expect(await send(grouped, "POST", `${root}/enroll`, { keyword: "Секрет 2026" }), 403);
      await expect(
        await send(tutor, "POST", `${root}/enrollment/students`, { userId: grouped.user.id }),
        409,
      );
      info = await expect(await get(baseUrl, `${root}/enrollment`, tutor.cookie));
      assert.deepEqual(
        info.excluded.map((s) => s.id),
        [grouped.user.id],
      );
      assert.equal((await expect(await get(baseUrl, root, tutor.cookie))).enrolled, 3);
      await expect(await access(tutor, "restore", grouped.user.id), 204);
      await expect(await get(baseUrl, root, grouped.cookie));
      // В первой группе теперь два студента, у одного также индивидуальная запись.
      await expect(
        await send(organizer, "PATCH", `/api/users/${users[1].user.id}`, { group: groups[0].name }),
      );
      await expect(await access(tutor, "exclude-group", groups[0].id, [grouped.user.id]), 409);
      await expect(
        await access(tutor, "exclude-group", groups[0].id, [grouped.user.id, users[1].user.id]),
        204,
      );
      info = await expect(await get(baseUrl, `${root}/enrollment`, tutor.cookie));
      assert.equal(info.excluded.length, 2);
      assert.ok(info.cohortIds.includes(groups[0].id));
      await expect(await get(baseUrl, root, manual.cookie));
      await expect(await access(tutor, "restore", grouped.user.id), 204);
      await expect(await access(tutor, "restore", users[1].user.id), 204);
      await expect(await access(tutor, "detach", groups[0].id, [users[1].user.id]), 204);
      await expect(await get(baseUrl, root, grouped.cookie));
      info = await expect(await get(baseUrl, `${root}/enrollment`, tutor.cookie));
      assert.ok(!info.cohortIds.includes(groups[0].id));
      assert.ok(!info.students.some((s) => s.id === users[1].user.id));
      await expect(await send(tutor, "PATCH", root, { addCohortIds: [ids[0]] }));
      const groupedEnrollment = `${root}/enrollment/students/${grouped.user.id}`;
      const manualEnrollment = `${root}/enrollment/students/${manual.user.id}`;
      info = await expect(await get(baseUrl, `${root}/enrollment`, tutor.cookie));
      assert.deepEqual(info.students.find((s) => s.id === grouped.user.id).sources, ["group", "manual"]);
      await expect(await send(stranger, "DELETE", groupedEnrollment), 404);
      await expect(await send(student, "DELETE", groupedEnrollment), 403);
      await Promise.all([1, 2].map(async () => expect(await send(tutor, "DELETE", groupedEnrollment), 204)));
      assert.equal((await expect(await get(baseUrl, root, grouped.cookie))).id, course.id);
      info = await expect(await get(baseUrl, `${root}/enrollment`, tutor.cookie));
      assert.deepEqual(info.students.find((s) => s.id === grouped.user.id).sources, ["group"]);
      await expect(await send(tutor, "DELETE", manualEnrollment), 204);
      await expect(await get(baseUrl, root, manual.cookie), 404);
      await expect(await send(tutor, "POST", `${root}/enrollment/students`, { userId: grouped.user.id }));
      await expect(await send(tutor, "POST", `${root}/enrollment/students`, { userId: manual.user.id }));
      await expect(
        await send(tutor, "PATCH", root, { cohortIds: [], expectedCohortIds: [...ids].reverse() }),
      );
      info = await expect(await get(baseUrl, `${root}/enrollment`, tutor.cookie));
      assert.equal(info.students.length, 3);
      await expect(await send(tutor, "PUT", `${root}/enrollment/key`, { keyword: "Новый секрет" }));
      await expect(await send(student, "POST", `${root}/enroll`, { keyword: "Секрет 2026" }), 400);
      await expect(await send(tutor, "PUT", `${root}/enrollment/key`, { keyword: null }));
      await expect(await send(student, "POST", `${root}/enroll`, { keyword: "Новый секрет" }), 403);
      await expect(await get(baseUrl, root, self.cookie));
      await expect(await send(tutor, "PATCH", root, { status: "archived" }));
      await expect(await get(baseUrl, root, self.cookie), 404);
      await expect(await send(student, "POST", `${root}/enroll`, { keyword: "Новый секрет" }), 404);
    } finally {
      if (course) {
        const current = await expect(
          await get(baseUrl, `/api/courses/${course.id}/enrollment`, tutor.cookie),
        );
        await send(tutor, "PATCH", `/api/courses/${course.id}`, {
          cohortIds: [],
          expectedCohortIds: current.cohortIds,
        });
        await send(tutor, "DELETE", `/api/courses/${course.id}`);
      }
      for (const group of groups) await send(organizer, "DELETE", `/api/cohorts/${group.id}`);
      for (const user of users) await send(organizer, "DELETE", `/api/users/${user.user.id}`);
    }
  });
}
