using System.Text.Json.Serialization;
using HeliosEdu.Api.Courses;
using HeliosEdu.Api.Data;
using Microsoft.EntityFrameworkCore;
using HeliosEdu.Api.Auth;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Identity;
using System.Threading.RateLimiting;
using HeliosEdu.Api.Management;
using HeliosEdu.Api.Adaptive;
using HeliosEdu.Api.Grades;
using HeliosEdu.Api.Notifications;
using HeliosEdu.Api.Files;
using HeliosEdu.Api.Audit;
using HeliosEdu.Api.Tracking;
using HeliosEdu.Api.Mail;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.OpenApi;

var builder = WebApplication.CreateBuilder(args);
var connectionString = builder.Configuration.GetConnectionString("Database")
    ?? throw new InvalidOperationException("Задайте ConnectionStrings__Database для PostgreSQL.");

builder.Services.AddDbContext<LearningDbContext>(options => options.UseNpgsql(connectionString));
builder.Services.AddScoped<AdaptiveEngine>();
builder.Services.AddSingleton<FileStorage>();
builder.Services.AddHttpClient();
builder.Services.AddHostedService<FileJanitor>();
builder.Services.AddDataProtection().SetApplicationName("HeliosEDU")
    .PersistKeysToFileSystem(new DirectoryInfo(builder.Configuration["Mail:KeyDirectory"] ?? "./mail-keys"));
builder.Services.AddScoped<MailService>();
builder.Services.AddHostedService<MailWorker>();
// Описание API для генерации типов фронтенда (npm run api:types, docs/api/openapi.json).
builder.Services.AddOpenApi(options => options.AddSchemaTransformer((schema, context, _) =>
{
    // В ответах теста JsonElement ограничен типами трёх видов вопросов.
    var type = context.JsonTypeInfo.Type;
    if ((type == typeof(SavedAnswer) || type == typeof(AnswerResult)) && schema.Properties is { } fields)
    {
        foreach (var key in fields.Keys.Where(key => key is "given" or "correct"))
            fields[key] = new OpenApiSchema
            {
                OneOf = [new OpenApiSchema { Type = JsonSchemaType.Integer }, new OpenApiSchema { Type = JsonSchemaType.Boolean },
                    new OpenApiSchema { Type = JsonSchemaType.String }]
            };
    }
    return Task.CompletedTask;
}));
builder.Services.ConfigureHttpJsonOptions(options =>
    options.SerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull);
builder.Services.AddProblemDetails();
builder.Services.AddScoped<IPasswordHasher<Account>, PasswordHasher<Account>>();
builder.Services.AddAuthentication(SessionAuthentication.SchemeName)
    .AddScheme<AuthenticationSchemeOptions, SessionAuthentication>(SessionAuthentication.SchemeName, _ => { });
builder.Services.AddAuthorization(options =>
{
    foreach (var permission in new[] { AccessRules.ManageUsers, AccessRules.ManageCohorts, AccessRules.ManageCourses })
        options.AddPolicy(permission, policy => policy.RequireRole("admin", "organizer"));
    options.AddPolicy(AccessRules.ReadCohorts, policy => policy.RequireRole("admin", "organizer", "tutor"));
    options.AddPolicy(AccessRules.EditCourse, policy => policy.RequireRole("admin", "organizer", "tutor"));
    options.AddPolicy(AccessRules.CreateCourses, policy => policy.RequireRole("admin", "organizer", "tutor"));
    options.AddPolicy(AccessRules.EnrollSelf, policy => policy.RequireRole("student"));
    options.AddPolicy(AccessRules.ManageSystem, policy => policy.RequireRole("admin"));
});
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = 429;
    options.AddPolicy("enrollment", context => RateLimitPartition.GetFixedWindowLimiter(
        context.User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 15, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    options.AddPolicy("mail", context => RateLimitPartition.GetFixedWindowLimiter(
        context.User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value ?? ClientAddress.Of(context),
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 20, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    options.AddPolicy("login", context => RateLimitPartition.GetFixedWindowLimiter(
        ClientAddress.Of(context), _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = 60, Window = TimeSpan.FromMinutes(1), QueueLimit = 0
        }));
});
var app = builder.Build();
app.UseExceptionHandler();
app.Use(async (context, next) =>
{
    context.Response.Headers.CacheControl = "no-store";
    await next(context);
});
app.UseAuthentication();
app.UseRateLimiter();
app.UseAuthorization();
app.Use(RolePreview.RouteRequest);
app.MapRolePreview();
app.MapAuthEndpoints();
app.MapManagementEndpoints();
app.MapCourseBuilderEndpoints();
app.MapCatalogEndpoints();
app.MapCatalogCollectionEndpoints();
app.MapEnrollmentEndpoints();
app.MapAdaptiveEndpoints();
app.MapGradesEndpoints();
app.MapNotificationsEndpoints();
app.MapFilesEndpoints();
app.MapAuditEndpoints();
app.MapBrandingEndpoints();
app.MapTrackingEndpoints();
app.MapCourseTrashEndpoints();
app.MapMailEndpoints();
app.MapImportEndpoints();
app.MapOpenApi();

// Миграции и моки включаются явно: production не должен заполняться демоданными.
if (app.Configuration.GetValue<bool>("Database:ApplyMigrations"))
{
    await using var scope = app.Services.CreateAsyncScope();
    var db = scope.ServiceProvider.GetRequiredService<LearningDbContext>();
    await db.Database.MigrateAsync();
    if (app.Configuration.GetValue<bool>("Database:SeedDemoData"))
    {
        db.SuppressMail = true;
        await DemoData.SeedAsync(db, app.Configuration, CancellationToken.None);
    }
    // Чистая база (сервер организации): первый администратор из Admin__Email и Admin__Password.
    await FirstAdmin.EnsureAsync(db, app.Configuration, app.Logger, CancellationToken.None);
}

app.MapGet("/api/health", () => Results.Ok(new { status = "ok" }));
app.MapGet("/api/health/ready", async (LearningDbContext db, CancellationToken cancellationToken) =>
{
    try
    {
        // Проверяем и подключение, и наличие схемы после миграции.
        await db.Courses.AnyAsync(cancellationToken);
        await db.Accounts.AnyAsync(cancellationToken);
        await db.LoginSessions.AnyAsync(cancellationToken);
        await db.Cohorts.AnyAsync(cancellationToken);
        await db.CohortCourses.AnyAsync(cancellationToken);
        return Results.Ok(new { status = "ok" });
    }
    catch (Exception exception) when (exception is not OperationCanceledException)
    {
        app.Logger.LogWarning(exception, "База данных недоступна.");
        return Results.Json(new { status = "unavailable" }, statusCode: 503);
    }
});

app.MapGet("/api/courses", async (LearningDbContext db, HttpContext context, CancellationToken cancellationToken) =>
{
    var courses = await AccessRules.VisibleCourses(db, context.User).AsNoTracking().OrderBy(course => EF.Property<int>(course, "Position"))
        .ToListAsync(cancellationToken);
    var stats = await CourseProgress.ForViewer(db, (Account)context.Items[typeof(Account)]!,
        courses.Select(course => course.Id).ToList(), cancellationToken);
    return Results.Ok(courses.Select(course => CourseSummary.From(course, stats.GetValueOrDefault(course.Id, CourseStats.Empty))));
}).RequireAuthorization().Produces<CourseSummary[]>();

app.MapGet("/api/courses/{id}", async (string id, LearningDbContext db, HttpContext context, CancellationToken cancellationToken) =>
{
    var course = await AccessRules.VisibleCourses(db, context.User).AsNoTracking().AsSplitQuery()
        .Include(course => course.Sections.OrderBy(section => section.Order))
        .ThenInclude(section => section.Activities.OrderBy(activity => EF.Property<int>(activity, "Position")))
        .SingleOrDefaultAsync(course => course.Id == id, cancellationToken);
    return course is null
        ? Results.NotFound(new { error = "not found" })
        : Results.Ok(CourseDetail.FromDetail(course, (await CourseProgress.ForViewer(db,
            (Account)context.Items[typeof(Account)]!, [course.Id], cancellationToken))[course.Id]));
}).RequireAuthorization().Produces<CourseDetail>();

app.Run();
