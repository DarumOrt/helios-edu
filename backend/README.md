# HeliosEDU — сервер

ASP.NET Core и EF Core на .NET 10, PostgreSQL, SeaweedFS и Gotenberg. Точка входа — [Program.cs](HeliosEdu.Api/Program.cs). Общие правила работы — в [AGENTS.md](../AGENTS.md), состояние пилота — в [STATUS.md](../docs/STATUS.md).

## Локальный запуск

Из корня репозитория при работающем Docker Desktop с Linux-контейнерами выполните

```bash
docker compose -p heliosedu --profile backend up -d --build db storage api
```

API запускает конвертер документов как зависимость. Готовность базы и API проверяет [health/ready](http://127.0.0.1:8080/api/health/ready). Пока база недоступна, маршрут возвращает `503`. Адрес [health](http://127.0.0.1:8080/api/health) проверяет только процесс.

Для сайта укажите в корневом `.env.local`

```dotenv
BACKEND_API_URL=http://127.0.0.1:8080
```

После `npm ci` запустите `npm run dev`, откройте [страницу входа](http://localhost:3000/login) и выберите «Сервер». При изменении переменной перезапустите Next. Без адреса API доступно демо. При сбое подключённого сервера Next возвращает ошибку, данные из моков при этом не подставляются.

Сайт можно собрать вместе с API в Docker. Остановите локальный Next перед запуском этого варианта.

```bash
docker compose -p heliosedu -f compose.yaml -f compose.backend.yaml --profile backend --profile web up -d --build
```

[Памятка Codex](../docs/codex.md) описывает запуск и остановку. Рабочие копии используют один локальный стек `heliosedu`. Изменения в нём видны всем копиям.

## Локальные учётные записи

| Роль | Почта |
| --- | --- |
| Студент | `student@student.pspu.ru` |
| Преподаватель | `tutor@pspu.ru` |
| Организатор | `organizer@pspu.ru` |
| Администратор | `admin@pspu.ru` |

Первоначальный пароль локальных аккаунтов задаёт `DEMO_PASSWORD` в [примере окружения](../.env.example). Значения по умолчанию для пароля и `POSTGRES_PASSWORD` указаны в [compose.yaml](../compose.yaml). Переопределите их в `.env` до первого запуска. Смена переменных не обновляет существующие пароли. Порт PostgreSQL на хост не публикуется, данные сохраняются в томе `postgres_data`.

При запуске локального API применяются миграции и [заполняются демоданные](HeliosEdu.Api/Data/DemoData.cs). Для проверки студента подойдёт группа М1227 и курс `c-dor-ai`. В [рабочей конфигурации](../compose.prod.yaml) миграции также применяются при старте API, демоданные отключены. Первую установку и резервные копии описывает [инструкция по выкладке](../docs/deploy.md).

## Как проверить поведение

- Браузер обращается к `/api/*` в Next. [Обработчики Next](../src/app/api/) проверяют запросы и передают их в [C#](HeliosEdu.Api/). Изменяющие запросы к API используют `X-Helios-Client: web`. Роль и пользователя сервер определяет по сессии `helios-auth`. После выхода сессия отзывается.
- Если открыт приём заявок, `POST /api/auth/register` принимает `{ name, email, consent }` и возвращает `202 { status: "pending" }` без входа. После одобрения заявки пользователь задаёт пароль по приглашению. При закрытом приёме сервер возвращает `403`. См. [обработчики](HeliosEdu.Api/Auth/AuthEndpoints.cs) и [тесты](tests/auth.test.mjs).
- В `GET /api/courses` студент видит опубликованные курсы по назначенной группе или индивидуальной записи. Исключение закрывает доступ по обоим основаниям. [AccessRules](HeliosEdu.Api/Auth/AccessRules.cs) определяет видимость и право редактирования. [CourseProgress](HeliosEdu.Api/Courses/CourseProgress.cs) считает персональный прогресс студента и среднее по участникам для сотрудников. `GET /api/courses/{id}` также возвращает содержание.
- При изменении API сверяйте [сохранённую схему](../docs/api/openapi.json), обработчик и вызывающий код. Часть ответов адаптивного модуля ещё не имеет схемы. Для обновления схемы и типов с запущенным сервером используйте `npm run api:types`.

| Задача | Контракт и проверки |
| --- | --- |
| Пользователи, роли, факультеты, группы и заявки | [Управление](../docs/backend/p1-management.md), [вход](../docs/modules/auth.md), [настройки и аудит](../docs/backend/p3-p4-notes.md) |
| Курсы и доступ | [Запись на курс](../docs/backend/course-enrollment.md), [конструктор](../docs/backend/p2-course-builder.md), [каталог и тесты](../docs/modules/courses.md) |
| Тесты, навыки, рекомендации | [Адаптивное обучение](../docs/backend/p5-adaptive.md) |
| Работы, оценки, уведомления | [Модуль оценок](../docs/modules/grades.md) |
| Загрузка, просмотр, прогресс | [Файлы](../docs/backend/p6-files.md), [трекинг и аналитика](../docs/backend/p7-tracking.md) |
| Корзины, удаление аккаунтов, смена пароля | [Сохранность результатов](../docs/backend/p8-trash-accounts.md) |
| CSV, активация и SMTP | [Импорт и почта](../docs/backend/bulk-import-mail.md), [очередь писем](../docs/adr/0002-mail-outbox.md) |

## Сборка и серверные тесты

- `npm run build:backend` собирает API в контейнере .NET SDK. Сборку и серверные тесты запускайте по очереди, по одному процессу на машину.
- `npm run verify:backend` собирает Next и запускает `npm run test:backend`. Если актуальная сборка Next уже есть, достаточно второй команды. Сначала остановите `npm run dev`.
- [Сценарий](../scripts/test-backend.sh) временно останавливает локальные службы и пересоздаёт тестовый стек `heliostest`. Наборы меняют данные и перезапускают API. Для них нужна отдельная тестовая база. После прерывания проверьте состояние `heliosedu`. Подробные логи находятся в `.test-backend/`.
- [Тестовый клиент](tests/client.mjs) учитывает `TEST_API_URL` и `TEST_DEMO_PASSWORD`. Для наборов с проверкой через Next сценарий задаёт `TEST_WEB_URL`. [CI](../.github/workflows/ci.yml) дополнительно проверяет отсутствие расхождений в сгенерированных типах и схеме.

## Запуск API без контейнера

Нужны .NET 10 SDK и доступный PostgreSQL. Задайте `ConnectionStrings__Database` и `ASPNETCORE_URLS=http://127.0.0.1:8080`. Для миграций при запуске укажите `Database__ApplyMigrations=true`. Только в демосреде с включёнными миграциями задайте `Database__SeedDemoData=true` и `Auth__DemoPassword`. Для локального HTTP установите `Auth__AllowInsecureCookies=true`.

```bash
dotnet run --project backend/HeliosEdu.Api
```

NuGet-зависимости зафиксированы в `packages.lock.json`. Docker использует `dotnet restore --locked-mode`. При обновлении пакетов пересоберите lock-файл через `dotnet restore` и проверьте сборку.
