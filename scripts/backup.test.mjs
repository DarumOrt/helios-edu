import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const runner = fileURLToPath(new URL("./run-bash.mjs", import.meta.url));

// Настоящие tar, контрольные суммы и очистка в отдельной папке. До Docker вызовы не доходят.
function setup(t) {
  const work = mkdtempSync(join(tmpdir(), "helios-backup-"));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const path = (...parts) => join(work, ...parts);
  mkdirSync(path("scripts/server"), { recursive: true });
  for (const name of ["backup.sh", "backup-lib.sh", "restore.sh"])
    copyFileSync(new URL("./server/" + name, import.meta.url), path("scripts/server", name));
  writeFileSync(path(".version"), "HELIOS_VERSION=0.2.0\n");
  writeFileSync(path(".env"), "BACKUP_DIR=./copies\nBACKUP_KEEP_DAYS=1\n");
  writeFileSync(
    path("scripts/server/compose.sh"),
    `
echo "compose $*" >&2
case "$*" in
  *pg_dump*) echo dump ;;
  *pg_restore*) grep -qx dump ;;
  *"api tar"*) tar -cf - .version ;;
  "ps -q storage") echo storage ;;
  "stop storage"|"start storage") : ;;
  *) exit 99 ;;
esac
`,
  );
  function run(name, ...args) {
    const script = "scripts/server/" + name + ".sh";
    const mocks = `
docker() {
  case "$1" in
    inspect) echo image ;;
    run)
      if [[ -e fail-storage ]]; then return 7; fi
      tar -cf - .version ;;
    *) return 99 ;;
  esac
}
source "$0"
`;
    const result = spawnSync(process.execPath, [runner, "-c", mocks, script, ...args], {
      cwd: work,
      encoding: "utf8",
      timeout: 30000,
    });
    const log = result.stdout + result.stderr;
    assert.ifError(result.error);
    return { status: result.status, log };
  }
  function backup(kind) {
    const { status, log } = run("backup", ...(kind === "quick" ? ["--no-files"] : []));
    assert.equal(status, 0, log);
    const dir = "copies/" + kind;
    const names = readdirSync(path(dir));
    assert.equal(names.length, 1);
    return dir + "/" + names[0];
  }
  return { path, run, backup };
}

test("Быстрая копия очищает только старые быстрые копии", (t) => {
  const { path, run, backup } = setup(t);
  const full = backup("full");
  const old = path("copies/quick/20200101-000000");
  mkdirSync(old, { recursive: true });
  writeFileSync(join(old, "kind.txt"), "quick\n");
  writeFileSync(join(old, "SHA256SUMS"), "old\n");
  for (const dir of [path(full), old]) utimesSync(dir, 1, 1);
  const quick = backup("quick");
  assert.equal(existsSync(old), false);
  for (const args of [[full], [quick, "--no-files"]]) {
    const { status, log } = run("restore", ...args, "--check");
    assert.equal(status, 0, log);
    assert.doesNotMatch(log, /compose (stop|up)|createdb|dropdb/);
  }
});

test("После сбоя архивации хранилище запускается и прошлая полная копия остаётся", (t) => {
  const { path, run, backup } = setup(t);
  const full = backup("full");
  const old = "copies/full/20200101-000000";
  renameSync(path(full), path(old));
  utimesSync(path(old), 1, 1);
  writeFileSync(path("fail-storage"), "");
  const { status, log } = run("backup");
  assert.equal(status, 7, log);
  assert.match(log, /compose stop storage[\s\S]*compose start storage/);
  assert.deepEqual(readdirSync(path("copies/full")), ["20200101-000000"]);
  assert.equal(run("restore", old, "--check").status, 0);
});

test("Подмена типа, повреждение данных и потеря контрольных сумм останавливают восстановление до записи", (t) => {
  const { path, run, backup } = setup(t);
  const full = backup("full");
  function reject(pattern, ...args) {
    const { status, log } = run("restore", full, ...args, "--yes");
    assert.equal(status, 1, log);
    assert.match(log, pattern);
    assert.doesNotMatch(log, /compose (stop|up)|createdb|dropdb/);
  }
  reject(/storage.tar/, "--no-files");
  writeFileSync(path(".version"), "HELIOS_VERSION=0.1.0\n");
  reject(/Версия копии/);
  writeFileSync(path(".version"), "HELIOS_VERSION=0.2.0\n");
  writeFileSync(path(full, "storage.tar"), "damaged");
  reject(/Контрольные суммы/);
  rmSync(path(full, "SHA256SUMS"));
  rmSync(path(full, "kind.txt"));
  reject(/тип копии/);
});
