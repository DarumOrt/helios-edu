#!/usr/bin/env bash
# restore.sh ПАПКА --check — проверка. --yes заменяет данные. Для быстрой копии добавьте --no-files.
set -euo pipefail
cd "$(dirname "$0")/../.."
source scripts/server/backup-lib.sh

[[ -n "${1:-}" && -d "$1" ]] || fail "Укажите папку копии"
src=$(cd "$1" && pwd)
shift
kind=full
if [[ "${1:-}" == --no-files ]]; then kind=quick; shift; fi
[[ $# == 1 && ( "$1" == --check || "$1" == --yes ) ]] ||
  fail "Использование: restore.sh ПАПКА [--no-files] --check или --yes для замены текущих данных"

version=$(site_version)
[[ -s "$src/version.txt" && "$(<"$src/version.txt")" == "$version" ]] ||
  fail "Версия копии не совпадает с установленной $version. Проверьте version.txt и .version"
[[ -s "$src/db.dump" && -s "$src/mail-keys.tar" ]] || fail "Нет базы или ключей почты"
if [[ "$kind" == full ]]; then
  [[ -s "$src/storage.tar" ]] || fail "Требуется полная копия с storage.tar. Для быстрой копии укажите --no-files"
elif [[ -e "$src/storage.tar" ]]; then
  fail "В быстрой копии не должно быть storage.tar"
fi

parent=$(dirname "$src")
if [[ "${parent##*/}" == full || "${parent##*/}" == quick || -e "$src/kind.txt" || -e "$src/SHA256SUMS" ]]; then
  [[ -s "$src/kind.txt" && "$(<"$src/kind.txt")" == "$kind" ]] || fail "Неверный тип копии"
  [[ -s "$src/SHA256SUMS" ]] || fail "Нет контрольных сумм"
  checksums "$src" "$kind" | cmp -s - "$src/SHA256SUMS" || fail "Контрольные суммы копии не совпадают"
else
  echo "Старая копия без контрольных сумм. Проверяем читаемость архивов." >&2
fi

check_contents "$src" "$kind"
echo "Копия проверена: $kind, версия $version"
if [[ "$1" == --check ]]; then exit 0; fi

# Если восстановление не удаётся, исходная БД всё ещё доступна под своим именем.
db() { compose exec -T db "$@"; }
stage="helios_restore_$$"
previous="helios_previous_$$"
db createdb -U helios -O helios "$stage"
trap 'db dropdb -U helios --if-exists "$stage"' EXIT
db pg_restore -U helios -d "$stage" --exit-on-error --no-owner < "$src/db.dump"
db psql -U helios -d "$stage" -v ON_ERROR_STOP=1 -c 'SELECT 1 FROM "Courses" LIMIT 0' >/dev/null

# Распаковываем во временную папку тома до удаления прежних файлов.
restore_volume() {
  local container=$1 target=$2 archive=$3 image
  [[ -n "$container" ]] || fail "Не найден контейнер для $target"
  image=$(docker inspect -f '{{.Config.Image}}' "$container")
  docker run --rm -i --volumes-from "$container" --user 0 --entrypoint sh "$image" -ec '
    cd "$1"
    tmp=$(mktemp -d .restore-XXXXXXXX)
    tar -C "$tmp" -xf -
    if [ "$1" = /var/helios-mail-keys ]; then chown -R "$APP_UID:$APP_UID" "$tmp"; fi
    find . -mindepth 1 -maxdepth 1 ! -name "$tmp" -exec rm -rf -- {} +
    find "$tmp" -mindepth 1 -maxdepth 1 -exec mv {} . \;
    rmdir "$tmp"
  ' sh "$target" < "$archive"
}

echo "== останавливаю сайт"
compose stop caddy web api >/dev/null
restore_volume "$(compose ps -aq api)" /var/helios-mail-keys "$src/mail-keys.tar"
if [[ "$kind" == full ]]; then
  compose stop storage >/dev/null
  restore_volume "$(compose ps -aq storage)" /data "$src/storage.tar"
else
  echo "== быстрая копия, хранилище файлов остаётся без изменений"
fi

# Переименования проходят вместе. Прежняя база остаётся до успешного запуска служб.
db psql -U helios -d postgres -v ON_ERROR_STOP=1 <<SQL
BEGIN;
ALTER DATABASE helios_edu RENAME TO $previous;
ALTER DATABASE $stage RENAME TO helios_edu;
COMMIT;
SQL
trap - EXIT
compose up -d --wait >/dev/null
for _ in $(seq 1 60); do
  if compose exec -T web wget -q -T 3 -O /dev/null http://api:8080/api/health/ready 2>/dev/null; then
    db dropdb -U helios "$previous"
    echo "ГОТОВО: данные из $src. Проверьте вход, оценку и скачивание контрольного файла."
    exit 0
  fi
  sleep 2
done
fail "API не готов. Прежняя база сохранена под именем $previous. Проверьте журналы служб."
