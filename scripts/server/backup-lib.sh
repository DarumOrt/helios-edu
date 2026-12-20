#!/usr/bin/env bash
# Общие проверки backup.sh и restore.sh. Оба сценария запускаются из корня установки.
compose() { bash scripts/server/compose.sh "$@"; }
fail() { echo "ОШИБКА: $*" >&2; exit 1; }

site_version() {
  local version
  version=$(sed -n 's/^HELIOS_VERSION=//p' .version)
  [[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "Не удалось определить версию из .version"
  printf '%s\n' "$version"
}

# Имена задаёт сценарий. Список из самой копии не должен определять, какие файлы проверять.
checksums() (
  cd "$1"
  local files=(version.txt kind.txt db.dump mail-keys.tar)
  if [[ "$2" == full ]]; then files+=(storage.tar); fi
  sha256sum "${files[@]}"
)

check_archive() {
  # Кроме заголовков каталогов в томе должны быть данные.
  tar -tf "$1" | awk '/[^\/]$/ { found=1 } END { exit !found }' ||
    fail "Архив пуст или повреждён: $1"
}

check_contents() {
  local src=$1 kind=$2
  check_archive "$src/mail-keys.tar"
  if [[ "$kind" == full ]]; then check_archive "$src/storage.tar"; fi
  # Читаем дамп целиком без подключения к базе. Одного оглавления для проверки недостаточно.
  compose exec -T db pg_restore --file=/dev/null < "$src/db.dump" || fail "Не удалось прочитать db.dump"
}
