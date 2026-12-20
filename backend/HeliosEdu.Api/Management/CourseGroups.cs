using HeliosEdu.Api.Courses;
using HeliosEdu.Api.Data;
using Microsoft.EntityFrameworkCore;
using static HeliosEdu.Api.Management.ManagementValidation;

namespace HeliosEdu.Api.Management;

public static partial class ManagementEndpoints
{
    private const string GroupLimit = "Выберите существующие группы (не более 200)";

    private static async Task ValidateAndLockCourseGroups(ManagementInput input, HttpContext context,
        LearningDbContext db, Dictionary<string, string> fields)
    {
        var adding = input.Has("addCohortIds");
        var expected = input.Has("expectedCohortIds");
        if ((adding && input.Has("cohortIds")) || (expected && !input.Has("cohortIds")) ||
            ((adding || expected) && !HttpMethods.IsPatch(context.Request.Method)))
        {
            fields["cohortIds"] = "Укажите один способ изменения групп";
            return;
        }
        var key = adding ? "addCohortIds" : "cohortIds";
        if (!input.Has(key)) return;
        var ids = input.Ids(key);
        var original = input.Ids("expectedCohortIds");
        if (ids is null || input.Value(key)!.Value.GetArrayLength() > 200 ||
            (expected && (original is null || input.Value("expectedCohortIds")!.Value.GetArrayLength() > 200)))
        {
            fields["cohortIds"] = GroupLimit;
            return;
        }

        // Сначала группы в едином порядке, затем курс. Проверяем доступ под той же блокировкой.
        var affected = ids.Union(original ?? []).ToArray();
        if (affected.Length == 0) return;
        var available = await db.Cohorts.FromSqlInterpolated($"""
            SELECT * FROM "Cohorts" WHERE "TenantId" = {Actor(context).TenantId} AND "Id" = ANY({affected})
            ORDER BY "Id" FOR UPDATE
            """).Select(g => g.Id).ToListAsync(context.RequestAborted);
        if (ids.Except(available).Any()) fields["cohortIds"] = GroupLimit;
    }

    private static async Task<IResult?> SetCourseGroups(ManagementInput input, Course course, HttpContext context, LearningDbContext db)
    {
        var additions = input.Ids("addCohortIds");
        var ids = additions ?? input.Ids("cohortIds");
        if (ids is null) return null;
        var current = await db.CohortCourses.Where(l => l.CourseId == course.Id &&
            db.Cohorts.Any(g => g.Id == l.CohortId && g.TenantId == Actor(context).TenantId))
            .ToListAsync(context.RequestAborted);
        var assigned = current.Select(l => l.CohortId).ToHashSet();
        if (additions is not null)
        {
            ids = assigned.Union(additions).ToArray();
            if (ids.Length > 200) return Invalid(new() { ["cohortIds"] = GroupLimit });
        }
        else if (HttpMethods.IsPatch(context.Request.Method) &&
            (input.Ids("expectedCohortIds") is not { } expected || !assigned.SetEquals(expected)))
        {
            const string message = "Группы курса изменились. Откройте карточку заново и проверьте список.";
            return Fail(409, message, new() { ["cohortIds"] = message });
        }
        if (assigned.SetEquals(ids)) return null;
        db.CohortCourses.RemoveRange(current.Where(l => !ids.Contains(l.CohortId)));
        foreach (var id in ids.Except(assigned))
            db.CohortCourses.Add(new CohortCourse { CohortId = id, CourseId = course.Id, Position = 100000 });
        Audit.AuditLog.Write(db, context, "course.updated", "course", course.Id, course.Title,
            [new Audit.AuditChange("Группы", string.Join(", ", assigned), string.Join(", ", ids))]);
        return null;
    }
}
