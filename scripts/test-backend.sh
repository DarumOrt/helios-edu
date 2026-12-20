#!/usr/bin/env bash
# Локально и в CI запускаем одинаковые наборы на отдельной базе. Нужны Docker и npm run build.
set -euo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1
# Это же имя используют команды docker compose внутри backend/tests.
export COMPOSE_PROJECT_NAME=heliostest
export TEST_API_URL=http://127.0.0.1:18080
export TEST_WEB_URL=http://127.0.0.1:3100
LOGS=.test-backend

stack() {
  docker compose -p heliostest -f compose.yaml -f compose.testing.yaml --profile backend "$@"
}

cleanup() {
  local status=$?
  trap - EXIT
  trap '' INT TERM HUP
  if [[ -n "${NEXT_PID:-}" ]]; then
    kill "$NEXT_PID" 2>/dev/null || true
    wait "$NEXT_PID" 2>/dev/null || true
  fi
  if (( status != 0 )); then
    stack logs --tail 80 > "$LOGS/docker.log" 2>&1 || true
    echo "Прогон прерван или завершился с ошибкой. Журналы в $LOGS/" >&2
  fi
  if ! stack down -v; then
    echo "Не удалось остановить heliostest. Проверьте Docker." >&2
    if (( status == 0 )); then status=1; fi
  fi
  if (( status == 0 )); then echo "Все серверные тесты прошли"; fi
  exit "$status"
}

wait_ready() {
  local url=$1 attempts=$2 i
  for (( i=0; i<attempts; i++ )); do
    if curl -fsS --max-time 3 "$url" >/dev/null 2>&1; then return 0; fi
    sleep 1
  done
  echo "Сервис не ответил вовремя ($url)" >&2
  return 1
}

restart_api() {
  stack restart api
  wait_ready "$TEST_API_URL/api/health/ready" 90
}

run() {
  local log="$LOGS/${2:-$1}.test.mjs.log"
  echo "== $1"
  node --test "backend/tests/$1.test.mjs" 2>&1 | tee "$log"
}

if [[ ! -f .next/standalone/server.js ]]; then echo "Сначала выполните npm run build" >&2; exit 1; fi
running=$(stack ps -q)
if [[ -n "$running" ]]; then echo "Стек heliostest уже запущен" >&2; exit 1; fi
if curl -s --max-time 2 "$TEST_WEB_URL/api/health" >/dev/null 2>&1; then
  echo "Порт тестового Next (3100) уже занят" >&2
  exit 1
fi

mkdir -p "$LOGS"
NEXT_PID=
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP
stack down -v
stack up -d --build db storage api
wait_ready "$TEST_API_URL/api/health/ready" 90
API_URL="$TEST_API_URL" node scripts/api-types.mjs --check

rm -rf .next/standalone/public .next/standalone/.next/static
cp -r public .next/standalone/public
cp -r .next/static .next/standalone/.next/static
BACKEND_API_URL="$TEST_API_URL" HOSTNAME=127.0.0.1 PORT=3100 node .next/standalone/server.js > "$LOGS/next.log" 2>&1 &
NEXT_PID=$!
wait_ready "$TEST_WEB_URL/api/health" 30
kill -0 "$NEXT_PID"

# Перезапуски сбрасывают ограничение входов с одного адреса.
run api
run auth
run lifecycle
run management
run course-builder
run adaptive
run catalog
restart_api
run enrollment
run grades
run notifications
run files
restart_api
run settings
run audit
run tracking
restart_api
run trash
run accounts
run api api-after-accounts
restart_api
run bulk-mail
