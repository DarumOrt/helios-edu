# P2 · Конструктор курса в C# API

Серверные операции — в [CourseBuilderEndpoints](../../backend/HeliosEdu.Api/Courses/CourseBuilderEndpoints.cs). Зона ответственности и проверки — в [модуле курсов](../modules/courses.md).

| Что | Где смотреть |
| --- | --- |
| Контракт | `src/features/course-builder/api.ts`, `src/shared/types/domain.ts` (`Section`, `Activity`) |
| Права | `canEditCourse` в `src/shared/auth/management.ts` |
| Поля по типам и тексты ошибок | `src/shared/lib/content-validation.ts` (`ACTIVITY_FIELDS`, `validateSection`, `validateActivity`) |
| Режим «Демо» | `src/app/api/courses/[id]/sections/**`, `src/app/api/courses/[id]/activities/[activityId]/route.ts`, `src/mocks/course-store.ts` |

## 1. Модель данных

- `Section` и `Activity` — вложенные коллекции курса в EF Core. Условия задания хранятся в `Description`, максимальный балл в `MaxGrade`. Срок `Due` хранится как `DateTimeOffset?`. API возвращает ISO 8601 в UTC с суффиксом `Z`. Значение `due: null` снимает срок.
- Идентификаторы материалов и модулей уникальны внутри курса. Новые идентификаторы имеют вид `s-xxxxxxxx` и `a-xxxxxxxx`.
- Ключ материала — `(CourseId, SectionId, Id)`. Перенос через `PATCH … { sectionId }` меняет ключ. EF удаляет старую запись и добавляет копию с тем же `Id` в конец целевого модуля. Порядок пересчитывается в транзакции с блокировкой курса.

## 2. Права

Право редактирования определяет `AccessRules.CanEditCourse`. Администратор редактирует курсы организации, организатор — в пределах своих факультетов или всего вуза согласно полномочиям, преподаватель — свои курсы.
Студент — `403`. Курс, который пользователю не виден, — `404 { "error": "not found" }` (как сейчас для GET).
Все изменяющие запросы — с проверкой `X-Helios-Client: web` (иначе `403`), как `/api/auth`.

## 3. Эндпоинты

Ответы в формате `{ error, fields? }`; `400` поля, `403` права, `404` нет курса/модуля/материала, `409` конфликт.

| Метод и путь | Тело | Ответ |
| --- | --- | --- |
| `POST /api/courses/{id}/sections` | `{ title }` | `201 Section` (в конец, `order = n + 1`, `activities: []`) |
| `PATCH /api/courses/{id}/sections/{sectionId}` | `{ title }` | `200 Section` |
| `DELETE /api/courses/{id}/sections/{sectionId}` | — | `204`. При наличии материалов или результатов по навыкам модуля — `409` |
| `PUT /api/courses/{id}/sections/order` | `{ sectionIds }` — все модули курса по одному разу | `200 Section[]` (с пересчитанным `order` 1…n); иначе `400 fields.sectionIds = "Неверный порядок модулей"` |
| `POST /api/courses/{id}/sections/{sectionId}/activities` | `{ type, title, …поля типа }` | `201 Activity` (в конец модуля) |
| `PUT /api/courses/{id}/sections/{sectionId}/activities/order` | `{ activityIds }` — все материалы модуля | `200 Activity[]`; иначе `400 fields.activityIds = "Неверный порядок материалов"` |
| `PATCH /api/courses/{id}/activities/{activityId}` | `{ title?, …поля типа, sectionId? }` | `200 Activity`; `type` в теле, отличный от текущего → `400 fields.type = "Тип материала изменить нельзя"`; нет модуля → `400 fields.sectionId = "Такого модуля нет"` |
| `DELETE /api/courses/{id}/activities/{activityId}` | — | `204`. Если есть сданные работы, [C# возвращает 409](../../backend/HeliosEdu.Api/Courses/CourseBuilderEndpoints.cs) |

Для задания нельзя изменить шкалу так, чтобы хотя бы одна сохранённая оценка превысила новый максимум. Это касается и выбывших студентов. При сбросе `maxGrade` в `null` максимум равен 100. Конфликт возвращает `409` и `fields.maxGrade`, остальные изменения этого запроса тоже отменяются. При равенстве максимума и оценки изменение разрешено.

В режиме «Сервер» Next пересылает запрос в C#. В демо [обработчик Next](../../src/app/api/courses/[id]/activities/[activityId]/route.ts) проверяет сданные работы в моках. Сроки хранения и восстановление — в [P8](p8-trash-accounts.md).

`GET /api/courses/{id}` возвращает модули по `Order`, материалы по `Position`. Неизвестный модуль при сортировке материалов даёт `400 fields.activityIds`.

### Поля по типам (лишние поля отбрасываются молча, как в моке)

| Тип | Поля | Правила создания |
| --- | --- | --- |
| `video` | `title`, `src`, `durationMin` | `src` |
| `pdf` | `title`, `pages`, `src` | конспект PDF, DOC, DOCX, ODT, RTF или TXT. Для просмотра PDF.js определяет число страниц исходного PDF или PDF-копии |
| `presentation` | `title`, `pages`, `src` | нужен `src` или число слайдов `pages`. При наличии PDF для просмотра число слайдов определяет PDF.js |
| `quiz` | `title`, `due`, `durationMin`, `maxAttempts` | `maxAttempts` — 1…20 или пусто (без ограничения): «Попыток — от 1 до 20 или без ограничения» |
| `assignment` | `title`, `due`, `description`, `maxGrade` | — (`maxGrade` по умолчанию 100) |

Создавать можно только эти 5 типов (`type` иначе → `400 fields.type = "Выберите тип материала"`).
Пустая строка в необязательном поле = `null` = поле не задано / убрать.

## 4. Валидация — тексты дословно

| Поле | Правило | Текст |
| --- | --- | --- |
| section.title | 2–120 после trim | Название модуля — от 2 до 120 символов |
| title | 2–120 | Название — от 2 до 120 символов |
| due | парсится как дата | Укажите дату и время сдачи |
| src | `^(https://\|/)\S+$`, до 500 | Ссылка на файл: https://… или путь /media/…, до 500 символов |
| src (video, пусто) | | Укажите ссылку на видеофайл |
| pages | целое 1–500 | Страниц — от 1 до 500 |
| src (presentation, нет файла и числа слайдов) | | Загрузите файл презентации |
| durationMin | целое 1–600 | Длительность — от 1 до 600 минут |
| description | до 4000 | Условие — до 4000 символов |
| maxGrade | целое 1–1000 | Максимальная оценка — от 1 до 1000 |

## 5. Проверки

[Тесты конструктора](../../backend/tests/course-builder.test.mjs) работают напрямую с C# и через Next при заданном `TEST_WEB_URL`. Они проверяют права, типы материалов, перенос, порядок и валидацию на отдельном курсе. Для изменений удаления и восстановления также нужны [тесты корзины](../../backend/tests/trash.test.mjs). Команды запуска — в [модуле курсов](../modules/courses.md).

Первоначальный запрос на разработку сохранён в [истории P2](https://github.com/DarumOrt/helios-edu/blob/9bfb434c24887735ad50d45e62060c63e62d9fb8/docs/backend/p2-course-builder.md).
