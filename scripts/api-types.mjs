// Типы TypeScript из описания C# API (OpenAPI). Запуск: npm run api:types (нужен запущенный API).
//   API_URL=http://127.0.0.1:8080 — откуда брать описание (по умолчанию локальный Docker);
//   --from-file — не ходить в API, пересобрать типы из сохранённого docs/api/openapi.json.
//   --check — только сравнить с файлами рабочей копии, не перезаписывая их.
// Результат: docs/api/openapi.json и src/shared/types/api.gen.ts. Их коммитят вместе с изменением C#;
// CI сравнивает с тем, что отдаёт свежий API, а src/shared/types/contract.ts сверяет с типами интерфейса.
import { readFileSync, writeFileSync } from "node:fs";
import { format, resolveConfig } from "prettier";

const SPEC = "docs/api/openapi.json";
const OUT = "src/shared/types/api.gen.ts";
const check = process.argv.includes("--check");

async function output(path, content) {
  const formatted = await format(content, { ...(await resolveConfig(path)), filepath: path });
  if (!check) writeFileSync(path, formatted);
  else if (readFileSync(path, "utf8") !== formatted) {
    console.error(`Расхождение в ${path}. Сверьте изменения API и выполните npm run api:types.`);
    process.exitCode = 1;
  }
}

let spec;
if (process.argv.includes("--from-file")) spec = JSON.parse(readFileSync(SPEC, "utf8"));
else {
  const base = (process.env.API_URL ?? "http://127.0.0.1:8080").replace(/\/$/, "");
  const response = await fetch(`${base}/openapi/v1.json`);
  if (!response.ok) throw new Error(`Описание API недоступно: ${response.status} ${base}/openapi/v1.json`);
  spec = await response.json();
  // адрес сервера зависит от того, где запущен API, — в сохранённое описание не попадает
  delete spec.servers;
  await output(SPEC, JSON.stringify(spec, null, 2));
}

/** JSON Schema → тип TypeScript. Числа .NET описывает как ["integer", "string"] — это число. */
function toType(schema) {
  if (!schema) return "unknown";
  if (schema.$ref) return schema.$ref.split("/").at(-1);
  // необязательный объект .NET описывает как oneOf: [{ type: "null" }, { $ref }]
  if (schema.oneOf) {
    const members = schema.oneOf
      .filter((member) => member.type !== "null")
      .map((member) => wrap(toType(member)));
    return members.join(" | ") + (members.length < schema.oneOf.length ? " | null" : "");
  }
  const types = [schema.type ?? []].flat();
  const nullable = types.includes("null") ? " | null" : "";
  if (types.includes("integer") || types.includes("number")) return `number${nullable}`;
  if (types.includes("boolean")) return `boolean${nullable}`;
  if (types.includes("array")) return `${wrap(toType(schema.items))}[]${nullable}`;
  // поле со своим JsonConverter (срок сдачи) .NET описывает без type, только с format — это строка
  if (types.includes("string") || (!types.length && schema.format)) return `string${nullable}`;
  if (types.includes("object") || schema.properties) {
    if (schema.properties) return objectType(schema) + nullable;
    if (schema.additionalProperties)
      return `Record<string, ${toType(schema.additionalProperties)}>${nullable}`;
    return `Record<string, unknown>${nullable}`;
  }
  return "unknown";
}

const wrap = (t) => (/[|&]/.test(t) ? `(${t})` : t);

function objectType(schema) {
  const required = new Set(schema.required ?? []);
  const fields = Object.entries(schema.properties ?? {}).map(
    ([name, prop]) => `  ${name}${required.has(name) ? "" : "?"}: ${toType(prop)};`,
  );
  return `{\n${fields.join("\n")}\n}`;
}

const schemas = Object.entries(spec.components?.schemas ?? {}).sort(([a], [b]) => a.localeCompare(b));
const body = schemas.map(([name, schema]) => `export type ${name} = ${toType(schema)};`).join("\n\n");
await output(
  OUT,
  `// Сгенерировано scripts/api-types.mjs из ${SPEC} — не править руками.\n// C# не пишет null в ответы (JsonIgnoreCondition.WhenWritingNull): поле «| null» на деле просто отсутствует.\n\n${body}\n`,
);
process.stdout.write(`Схем: ${schemas.length} → ${OUT}\n`);
