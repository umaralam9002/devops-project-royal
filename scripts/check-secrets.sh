#!/usr/bin/env bash
set -euo pipefail

found=0
shopt -s nullglob
env_files=(.env .env.*)

if [ "${#env_files[@]}" -eq 0 ]; then
  echo "no env files found"
  exit 0
fi

for f in "${env_files[@]}"; do
  [ -f "$f" ] || continue
  case "$f" in
    .env.example) continue ;;
  esac

  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in
      ''|\#*) continue ;;
    esac
    key="${line%%=*}"
    val="${line#*=}"
    val="${val%\"}"
    val="${val#\"}"
    val="${val%\'}"
    val="${val#\'}"
    [ "${#val}" -ge 6 ] || continue

    b64_plain=$(printf '%s' "$val" | base64 | tr -d '\n')
    b64_nl=$(printf '%s\n' "$val" | base64 | tr -d '\n')

    commits=$(git log --all --format='%H' | while read -r sha; do
      if git grep -qF "$val" "$sha" 2>/dev/null \
        || git grep -qF "$b64_plain" "$sha" 2>/dev/null \
        || git grep -qF "$b64_nl" "$sha" 2>/dev/null; then
        printf '%s ' "${sha:0:7}"
      fi
    done)

    if [ -n "$commits" ]; then
      echo "FOUND $key from $f in commit(s): $commits"
      found=1
    fi
  done < "$f"
done

if [ "$found" -eq 0 ]; then
  echo "clean: no secrets found in git history"
  exit 0
fi
exit 1
