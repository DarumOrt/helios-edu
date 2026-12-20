#!/usr/bin/env bash
# Полная копия останавливает хранилище на время архивации. Перед выкладкой — backup.sh --no-files.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
source scripts/server/backup-lib.sh
setting() { sed -n "s/^$1=//p" .env | tail -n 1; }

kind=full
if [[ $# == 1 && "$1" == --no-files ]]; then kind=quick
elif [[ $# != 0 ]]; then fail "Использование: backup.sh [--no-files]"
fi

dir=$(setting BACKUP_DIR); dir=${dir:-/var/backups/heliosedu}
keep=$(setting BACKUP_KEEP_DAYS); keep=${keep:-14}
if [[ "$kind" == full ]]; then
  full_keep=$(setting BACKUP_FULL_KEEP_DAYS)
  keep=${full_keep:-$keep}
fi
[[ "$keep" =~ ^[0-9]+$ ]] || fail "Срок хранения должен быть целым числом дней"
upload=$(setting BACKUP_UPLOAD_CMD)
version=$(site_version)
folder="$dir/$kind"
mkdir -p -- "$folder"
chmod 700 -- "$folder"
out="$folder/$(date +%Y%m%d-%H%M%S)"
[[ ! -e "$out" ]] || fail "Копия уже существует: $out"

# Незавершённая копия не участвует в ротации.
work=$(mktemp -d "$folder/.pending-XXXXXXXX")
restart_storage=false
cleanup() {
  if [[ "$restart_storage" == true ]]; then compose start storage >/dev/null; fi
  if [[ -d "$work" ]]; then rm -rf -- "$work"; fi
}
trap cleanup EXIT
printf '%s\n' "$version" > "$work/version.txt"
printf '%s\n' "$kind" > "$work/kind.txt"
compose exec -T db pg_dump -U helios -d helios_edu -Fc > "$work/db.dump"
compose exec -T api tar -C /var/helios-mail-keys -cf - . > "$work/mail-keys.tar"

if [[ "$kind" == full ]]; then
  storage=$(compose ps -q storage)
  [[ -n "$storage" ]] || fail "Хранилище не запущено"
  image=$(docker inspect -f '{{.Config.Image}}' "$storage")
  restart_storage=true
  compose stop storage >/dev/null
  docker run --rm --volumes-from "$storage:ro" --entrypoint tar "$image" -C /data -cf - . > "$work/storage.tar"
  compose start storage >/dev/null
  restart_storage=false
fi

check_contents "$work" "$kind"
checksums "$work" "$kind" > "$work/SHA256SUMS"
mv -T "$work" "$out"
echo "Копия: $out ($(du -sh "$out" | cut -f1))"
if [[ -n "$upload" ]]; then
  $upload "$out"
  echo "Копия отправлена"
fi

# Только после создания и проверки замены того же типа. Старый плоский архив не трогаем.
while IFS= read -r -d '' old; do
  [[ "${old##*/}" =~ ^[0-9]{8}-[0-9]{6}$ && "$old" != "$out" ]] || continue
  [[ -s "$old/SHA256SUMS" && -f "$old/kind.txt" && "$(<"$old/kind.txt")" == "$kind" ]] || continue
  rm -rf -- "$old"
done < <(find "$folder" -mindepth 1 -maxdepth 1 -type d -mtime "+$keep" -print0)
