# P5 · Навыки, попытки и адаптивное обучение в C# API

Серверный модуль использует модель навыков BKT и правила выбора задания. Алгоритмы — в [AdaptiveEngine](../../backend/HeliosEdu.Api/Adaptive/AdaptiveEngine.cs), ограничения и проверки — в [отчёте модуля](../modules/adaptive.md).

Идентификаторы модулей и материалов уникальны внутри курса. Например, демотест `mq1` принадлежит курсу `c-dor-ai`.
Всё, что ссылается на материал, — по паре `CourseId` + `ActivityId`. Новые id — `sk-xxxxxxxx`, `q-xxxxxxxx`,
`at-xxxxxxxx`, `rec-xxxxxxxx` (8 hex из GUID).

**Пользователь — только из серверной сессии**, никаких `userId` в теле запроса.

---

## 1. Модель данных (миграция `AdaptiveP5`)

### Навыки

**`Skills`** — навыки курса.

| Поле | Тип | Заметка |
| --- | --- | --- |
| `Id` | string | `sk-…` |
| `CourseId` | string | FK на `Courses` |
| `SectionId` | string? | модуль, к которому относится навык |
| `Code` | string? | код из РПД, например `ОПК-1.2`, до 20 |
| `Title` | string | 2–200 |
| `Description` | string? | до 1000 |
| `Order` | int | порядок в курсе |
| `IsAuto` | bool | создан системой автоматически (см. ниже) |
| `PInit`, `PLearn`, `PSlip`, `PGuess` | double | параметры BKT, по умолчанию `0.3`, `0.15`, `0.1`, `0.2` |

**`SkillPrerequisites`** — что нужно освоить до навыка: `SkillId`, `RequiresSkillId` (оба из одного курса).

**`ActivitySkills`** — какие навыки проверяет материал: `CourseId`, `ActivityId`, `SkillId`.

**Навык по умолчанию.** Для модуля без навыков `EnsureSkills` создаёт навык с `IsAuto = true` и названием модуля. Это возможно и при чтении списка навыков, расчёте прогресса или выборе задания. При добавлении ручного навыка автоматический сохраняется вместе с результатами.

**Какой навык проверяет вопрос** (по порядку, первое найденное):
1. `QuizQuestion.SkillId`, если задан;
2. навыки материала из `ActivitySkills` (если их несколько — ответ обновляет каждый);
3. навыки модуля материала (`Skills.SectionId`), включая авто-навык.

### Тесты и попытки

**`QuizQuestions`** — вопросы текущей редакции теста.

| Поле | Тип | Заметка |
| --- | --- | --- |
| `Id` | string | `q-…` (исходные `mq1q1` и т. п. — оставить как есть) |
| `CourseId`, `ActivityId` | string | материал типа `quiz` |
| `Type` | string | `mcq` / `short` / `boolean` |
| `Text` | string | 1–2000 |
| `Options` | jsonb | для `mcq`: 2–8 вариантов |
| `Correct` | jsonb | индекс / строка / bool |
| `Hints` | jsonb | 0–3 подсказки, строки до 500 |
| `SkillId` | string? | уточняет навык именно этого вопроса |
| `Order` | int | |

**`QuizAttempts`** хранит `Id`, `UserId`, `CourseId`, `ActivityId`, `StartedAt`, `SubmittedAt?`, `Score?`, `Max`, снимок вопросов `Questions` и счётчики подсказок `HintCounts`.

**`AttemptAnswers`**: `AttemptId`, `QuestionId`, `Given` (jsonb), `IsCorrect`, `HintsUsed` (int), `AnsweredAt`.
Ключ — `(AttemptId, QuestionId)`: на вопрос в попытке отвечают один раз.

### Журнал событий

**`LearningEvents`** — только добавление, никаких изменений и удалений.

| Поле | Тип |
| --- | --- |
| `Id` | bigint, identity |
| `At` | timestamptz |
| `UserId` | string — ученик, к которому относится событие |
| `ActorId` | string — кто сделал (ученик или преподаватель) |
| `CourseId` | string |
| `ActivityId`, `SkillId` | string? |
| `Type` | string |
| `Payload` | jsonb |

Типы событий:

| `Type` | Когда | `Payload` |
| --- | --- | --- |
| `activity.viewed` / `activity.completed` | присылает клиент при просмотре материала | `{ coverage? }`, покрытие в процентах от 0 до 100 |
| `attempt.started` / `attempt.submitted` | начал / завершил тест | `{ attemptId, score?, max? }` |
| `answer.submitted` | ответ на вопрос | `{ attemptId, questionId, isCorrect, hintsUsed }` |
| `hint.requested` | взял подсказку | `{ attemptId, questionId, level }` |
| `skill.updated` | пересчитан BKT | `{ before, after }` |
| `skill.mastered` | навык освоен | `{ pKnown }` |
| `recommendation.shown` / `.accepted` / `.skipped` | рекомендация | `{ recommendationId, reason }` |
| `teacher.override` | преподаватель изменил решение | `{ action, reason }` |

Событие пишется **в той же транзакции**, что и само действие.

### Модель ученика и рекомендации

**`SkillMastery`**: `UserId`, `SkillId`, `PKnown` (double), `Attempts`, `Correct`, `Status`
(`locked` / `learning` / `mastered`), `UnlockedByTeacher` (bool), `MasteredAt?`, `UpdatedAt`.
Ключ — `(UserId, SkillId)`. Нет строки = ещё не начинал, `PKnown = PInit`.

**`Recommendations`**: `Id`, `UserId`, `CourseId`, `ActivityId?`, `SkillId?`, `ReasonCode`, `ReasonText`,
`Status` (`shown` / `accepted` / `skipped` / `overridden`), `CreatedAt`.

**`StudentPins`** — задание, закреплённое преподавателем: `UserId`, `CourseId`, `ActivityId`, `Reason`,
`CreatedBy`, `CreatedAt`. Ключ — `(UserId, CourseId)`.

**`Course.AdaptiveEnabled`** (bool, по умолчанию `true`) — адаптивный режим курса.

---

## 2. Алгоритмы

### 2.1. BKT — пересчёт освоения после ответа

Для каждого навыка вопроса (`p` = текущий `PKnown`, `S` = `PSlip`, `G` = угадывание, `T` = `PLearn`):

```
если ответ верный и подсказок не было:
    p' = p·(1−S) / ( p·(1−S) + (1−p)·G )
иначе (ошибка или взята подсказка — как в Cognitive Tutor):
    p' = p·S / ( p·S + (1−p)·(1−G) )

PKnown = p' + (1−p')·T
```

- Угадывание `G` зависит от вопроса: `mcq` — `1 / число вариантов`, `boolean` — `0.5`, `short` — `0.05`.
  `Skills.PGuess` используется, только если тип вопроса неизвестен.
- `PKnown ≥ 0.95` → `Status = mastered`, `MasteredAt`, событие `skill.mastered`. Освоенный навык обратно в
  `learning` сам не возвращается (только преподаватель — «сбросить»).
- Результат округлять до 4 знаков при сохранении.

### 2.2. Статус навыка

- `mastered` — освоен (по BKT или отметил преподаватель);
- `learning` — все пререквизиты освоены **или** `UnlockedByTeacher = true`;
- `locked` — иначе.

### 2.3. Прогресс по курсу

```
skillsShare    = освоенные навыки / все навыки курса
materialsShare = число пройденных материалов / все материалы курса
progress       = round(100 · (0.7·skillsShare + 0.3·materialsShare))
```

Материал учитывается один раз. Достаточно события `activity.completed`, завершённой попытки, сданной работы или зачёта [по трекингу](p7-tracking.md). Доля с пустым знаменателем равна нулю. Без тестов `progress = round(100 · materialsShare)`. Эту же формулу использует [CourseProgress](../../backend/HeliosEdu.Api/Courses/CourseProgress.cs) для карточек курсов.

### 2.4. Выбор следующего задания

По порядку, первое сработавшее правило:

| # | Правило | `ReasonCode` | Пример `ReasonText` |
| --- | --- | --- | --- |
| 1 | Есть действующее закрепление преподавателя | `pinned_by_teacher` | «Задание назначил преподаватель: {reason}» |
| 2 | `AdaptiveEnabled = false` → первый незавершённый материал по порядку курса | `linear_order` | «Следующий материал по порядку курса» |
| 3 | В курсе есть навыки и все освоены | `all_mastered` | «Все навыки курса освоены» (`activityId: null`) |
| 4 | Среди навыков `learning` выбирается навык с наименьшим `PKnown`. Для него — тест с нерешёнными вопросами, где больше вопросов этого навыка и меньше верных ответов | `weakest_skill` | «Навык «{title}» освоен на 42%, пререквизиты пройдены» |
| 5 | Подходящего теста нет → непросмотренное видео, PDF или презентация этого навыка | `review_material` | «Повторите материал по навыку «{title}»» |

Для обычной рекомендации тест с исчерпанным лимитом пропускается. Сначала выбирается другой подходящий тест по слабому навыку, затем материал для повторения. Если подходящего материала или доступного навыка нет, `review_material` возвращается с `activityId: null` и объяснением причины.

У закреплённого теста при исчерпании попыток остаётся `pinned_by_teacher`, но `activityId: null` убирает переход. Ученик видит название теста и предложение обратиться к преподавателю. Само закрепление сохраняется. Если лимит увеличить или снять, маршрут снова ведёт на этот тест.

Начатую попытку можно завершить даже после снижения лимита ниже числа завершённых попыток. Это правило действует и для закрепления. Остаток новых попыток ограничен снизу нулём. Изменение лимита не влияет на лучший балл.

**Персональные рекомендации:** для каждого навыка `learning` с `PKnown < 0.6` — материалы этого навыка, которые
ученик ещё не завершил (видео/PDF/презентации). Это просто список, в `Recommendations` не пишется.

**Без дублей:** если последняя рекомендация ученика по курсу в статусе `shown` и указывает на тот же материал —
вернуть её, а не создавать новую (`reasonCode`, `reasonText` и `skillId` обновить по текущему освоению). Иначе — новая запись и событие `recommendation.shown`.

---

## 3. Эндпоинты

Ответы ошибок — `{ error, fields? }`: `400` поля, `403` права, `404` нет курса/навыка/материала/попытки,
`409` конфликт. Курс, который пользователю не виден, — `404`. Изменяющие запросы — с `X-Helios-Client: web`.

Права проверяет [AdaptiveScopeFilter](../../backend/HeliosEdu.Api/Adaptive/AdaptiveScopeFilter.cs). Для преподавателя действует `AccessRules.CanEditCourse`. Для студента необходимы публикация и доступ по `AccessRules.IsCourseStudent` с учётом [индивидуальных записей, групп и исключений](course-enrollment.md). Если доступ к курсу утрачен, запросы `/api/me/…` и `/api/attempts/…` для своего объекта возвращают `403`. Чужая попытка возвращает `404`.

### 3.1. Навыки (преподаватель курса; читать могут и ученики курса)

| Метод и путь | Тело | Ответ |
| --- | --- | --- |
| `GET /api/courses/{id}/skills` | — | `200 Skill[]` с `prerequisiteIds` и `activityIds`, по `order` |
| `POST /api/courses/{id}/skills` | `{ title, code?, description?, sectionId?, prerequisiteIds? }` | `201 Skill` |
| `PATCH /api/courses/{id}/skills/{skillId}` | те же поля, все необязательны | `200 Skill` |
| `DELETE /api/courses/{id}/skills/{skillId}` | — | `204`; есть данные учеников в `SkillMastery` → `409 { error: "По навыку уже есть результаты учеников" }` |
| `POST /api/courses/{id}/skills/import` | `{ text, sectionId? }` — по навыку на строку; `ОПК-1.2 Уметь …` → `code` + `title` | `201 Skill[]`; пустые строки пропускать; больше 50 строк → `400` |
| `PUT /api/courses/{id}/activities/{activityId}/skills` | `{ skillIds }` | `200 { activityId, skillIds }` |

### 3.2. Вопросы тестов

| Метод и путь | Кто | Ответ |
| --- | --- | --- |
| `GET /api/courses/{id}/quizzes/{activityId}/questions` | преподаватель — всё; ученик — без `correct` и `hints`, но с `hintsCount` | `200 Question[]` |
| `PUT /api/courses/{id}/quizzes/{activityId}/questions` | преподаватель | тело — весь список; `200 Question[]`. Материал не `quiz` → `400 fields.activityId = "Это не тест"` |

### 3.3. Попытки (ученик курса)

| Метод и путь | Тело | Ответ |
| --- | --- | --- |
| `POST /api/courses/{id}/quizzes/{activityId}/attempts` | — | `201 { attemptId, questions }` (вопросы как для ученика). Есть незавершённая попытка этого теста — вернуть её, `200`. Завершено `maxAttempts` попыток — `409 { error: "Попытки закончились" }` |
| `GET /api/courses/{id}/quizzes/{activityId}/attempts` | — | `200 AttemptsSummary { maxAttempts?, used, open, current?, bestPercent? }` — только свои попытки, чтение не начинает новую |
| `POST /api/attempts/{attemptId}/answers` | `{ questionId, given }` | `200 { isCorrect, correct, skills: [{ skillId, before, after, status }] }`. Повторный ответ → `409`; попытка завершена → `409` |
| `POST /api/attempts/{attemptId}/hint` | `{ questionId }` | `200 { level, text, hintsLeft }`; подсказок больше нет → `409 { error: "Подсказок больше нет" }` |
| `POST /api/attempts/{attemptId}/submit` | — | `200 { score, max, percent }`; вопросы без ответа считаются неверными, но BKT по ним **не** пересчитывается |

При `open: true` поле `current` и повторный POST возвращают один и тот же `AttemptStart` со снимком вопросов на момент старта. У вопроса есть `hintsCount`. В `revealedHints` попадают только уже открытые подсказки. Только проверенный вопрос содержит `answer { given, isCorrect, correct }`. Чтение сохраняет исходный ввод, включая `0` и `false`, и не вызывает пересчёт BKT. После завершения `current` отсутствует.

Страница загружает сводку через GET при открытии и возврате во вкладку. Только кнопка старта вызывает POST. При конфликте ответов клиент заново запрашивает сводку. Неотправленные черновики и изменение вероятности освоения за конкретный ответ живут в текущей вкладке.

У `short` [сервер](../../backend/HeliosEdu.Api/Adaptive/AdaptiveQuizEndpoints.cs) и [демо](../../src/mocks/adaptive-store.ts) сравнивают строки целиком. Регистр и пробелы по краям игнорируются, несколько пробельных символов между словами считаются одним пробелом. Числа тоже сравниваются как текст. При эталоне «2» ответы «12» и «2.0» неверны. Сохранённые результаты не пересчитываются.

### 3.4. Ученик: прогресс и следующее задание

| Метод и путь | Ответ |
| --- | --- |
| `GET /api/me/courses/{id}/progress` | `{ progress, skills: [{ id, title, code, pKnown, status }], materials: { done, total } }` |
| `GET /api/me/courses/{id}/next` | `{ recommendation: { id, activityId, skillId, reasonCode, reasonText }, personal: [{ skillId, activityIds }] }` |
| `POST /api/me/recommendations/{id}` | тело `{ status: "accepted" \| "skipped" }` → `204` |
| `POST /api/me/courses/{id}/events` | тело `{ type: "activity.viewed" \| "activity.completed", activityId, coverage? }` → `204`. Другие типы → `400` |

### 3.5. Преподаватель: контроль адаптации

| Метод и путь | Тело | Ответ |
| --- | --- | --- |
| `GET /api/courses/{id}/adaptive` | — | `{ enabled, skills, students: [{ id, name, progress, skills: { [skillId]: { pKnown, status, unlockedByTeacher } }, pin? }] }` |
| `PATCH /api/courses/{id}/adaptive` | `{ enabled }` | `200 { enabled }` |
| `PUT /api/courses/{id}/adaptive/students/{userId}/skills/{skillId}` | `{ action: "master" \| "reset" \| "unlock", reason }` | `200` строка `SkillMastery`. `reset` → `PKnown = PInit`, `learning`/`locked` |
| `PUT /api/courses/{id}/adaptive/students/{userId}/pin` | `{ activityId, reason }`, `activityId: null` — снять | `200` или `204` |
| `GET /api/courses/{id}/events?userId=&type=&limit=` | — | `200 Event[]`, новые сверху, `limit` до 500 (по умолчанию 100). Ученик может звать только со своим `userId` |

Каждое действие преподавателя — событие `teacher.override`, а текущая рекомендация ученика по курсу в статусе
`shown` → `overridden`. **Решение преподавателя всегда важнее алгоритма.** `userId` не ученик курса → `404`.

---

## 4. Валидация — тексты дословно

| Поле | Правило | Текст |
| --- | --- | --- |
| skill.title | 2–200 после trim | Название навыка — от 2 до 200 символов |
| skill.code | до 20 | Код — до 20 символов |
| skill.description | до 1000 | Описание — до 1000 символов |
| skill.sectionId | модуль этого курса | Такого модуля нет |
| prerequisiteIds | навыки этого курса | Пререквизит должен быть навыком этого курса |
| prerequisiteIds | без циклов и без самого себя | Пререквизиты не должны образовывать цикл |
| skillIds | навыки этого курса | Навык должен быть из этого курса |
| question.text | 1–2000 | Текст вопроса — до 2000 символов |
| question.options | `mcq`: 2–8 непустых | У вопроса с выбором — от 2 до 8 вариантов |
| question.correct | соответствует типу | Укажите правильный ответ |
| question.hints | 0–3, каждая до 500 | Не больше 3 подсказок до 500 символов |
| override.reason | 3–500 | Укажите причину — от 3 до 500 символов |

Ошибки поля вопроса — в `fields` с ключом `questions.{index}.{поле}`.

---

## 5. Демоданные

[AdaptiveSeed](../../backend/HeliosEdu.Api/Adaptive/AdaptiveSeed.cs) включает адаптацию в курсе `c-dor-ai`. Модуль `s1` содержит четыре навыка по цифровым образовательным ресурсам и ИИ. В `mq1` двенадцать вопросов. Если у курса уже есть навыки или вопросы, начальное заполнение их сохраняет.

## 6. Проверки

[Серверные тесты](../../backend/tests/adaptive.test.mjs) запускаются [в CI](../../.github/workflows/ci.yml) и [локально](../../scripts/test-backend.sh). Набор создаёт отдельный курс и учеников. Проверяет права, BKT, пререквизиты, подсказки, лимит попыток, прогресс, рекомендации и действия преподавателя. При заданном `TEST_WEB_URL` сводка открытой попытки через Next сверяется с прямым ответом C#. [Проверка в браузере](../modules/e2e.md).

Первоначальный запрос на разработку сохранён в [истории P5](https://github.com/DarumOrt/helios-edu/blob/9bfb434c24887735ad50d45e62060c63e62d9fb8/docs/backend/p5-adaptive.md).
