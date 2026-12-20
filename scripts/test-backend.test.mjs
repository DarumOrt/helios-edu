import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const runner = fileURLToPath(new URL("./run-bash.mjs", import.meta.url));
const script = fileURLToPath(new URL("./test-backend.sh", import.meta.url));

// Запускаем настоящий сценарий в пустой копии сборки. Ни одна ветка теста не обращается к Docker.
const mocks = `
docker() {
  if [[ "$*" != *" ps -q" ]]; then echo "$*"; fi
  case "$*" in
    *" ps -q") [[ "$fault" == busy ]] && echo active ;;
    *" up "*) if [[ "$fault" == up ]]; then return 7; fi ;;
    *" down -v") if [[ "$fault" == cleanup && -n "$NEXT_PID" ]]; then return 8; fi ;;
  esac
  return 0
}
curl() {
  [[ "$*" == *18080* && "$fault" != timeout ]] || [[ -n "\${NEXT_PID:-}" ]]
}
sleep() { :; }
node() {
  case "$1" in
    scripts/api-types.mjs)
      [[ "$2" == --check ]] || return 10
      if [[ "$fault" == schema ]]; then return 9; fi
      if [[ "$fault" == signal ]]; then kill -TERM "$$"; fi ;;
    .next/standalone/server.js) exec sleep 15 ;;
    --test)
      echo "ℹ fail 0"
      if [[ "$fault" == suite ]]; then return 11; fi ;;
  esac
  return 0
}
source "$1"
`;

for (const [fault, expected] of Object.entries({
  busy: 1,
  up: 7,
  timeout: 1,
  schema: 9,
  signal: 143,
  suite: 11,
  cleanup: 1,
  success: 0,
})) {
  test(`Серверный прогон — ${fault}`, (t) => {
    const work = mkdtempSync(join(tmpdir(), "helios-test-"));
    t.after(() => rmSync(work, { recursive: true, force: true }));
    for (const folder of ["scripts", ".next/standalone/.next", ".next/static", "public"])
      mkdirSync(join(work, folder), { recursive: true });
    writeFileSync(join(work, ".next/standalone/server.js"), "");
    const result = spawnSync(process.execPath, [runner, "-c", mocks, "scripts/test-backend.sh", script], {
      cwd: work,
      env: { ...process.env, fault },
      encoding: "utf8",
      timeout: 10000,
    });
    const log = result.stdout + result.stderr;
    assert.equal(result.status, expected, log);
    assert.doesNotMatch(log, /heliosedu\b/);
    const stops = result.stdout.match(/compose -p heliostest .* down -v/g) ?? [];
    assert.equal(stops.length, fault === "busy" ? 0 : 2, log);
    if (fault !== "success") assert.doesNotMatch(log, /Все серверные тесты прошли/);
  });
}
