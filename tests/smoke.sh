#!/usr/bin/env bash
# Smoke test for a running PixelForge AI server.
# Usage: BASE_URL=http://localhost:3000 ./tests/smoke.sh
set -u
B="${BASE_URL:-http://localhost:3000}"
fail=0
check() { # name expected actual
  if [ "$2" = "$3" ]; then echo "PASS  $1 ($3)"; else echo "FAIL  $1 expected=$2 got=$3"; fail=1; fi
}

for p in / /explore /tools /pricing /signin /studio/create /studio/edit /studio/styles /studio/background /studio/logo /studio/poster /studio/product /studio/creations /studio/favorites /studio/settings; do
  check "page $p" 200 "$(curl -s -o /dev/null -w '%{http_code}' "$B$p")"
done
check "unknown studio tool" 404 "$(curl -s -o /dev/null -w '%{http_code}' "$B/studio/nope")"
check "health" 200 "$(curl -s -o /dev/null -w '%{http_code}' "$B/api/health")"
check "models registry" 200 "$(curl -s -o /dev/null -w '%{http_code}' "$B/api/models")"
check "interpret" 200 "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$B/api/interpret" -H 'content-type: application/json' -d '{"prompt":"Make this look like a 90s photo","hasImage":true}')"
check "empty prompt rejected" 400 "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$B/api/generate" -H 'content-type: application/json' -d '{"prompt":" "}')"
check "bad job id rejected" 400 "$(curl -s -o /dev/null -w '%{http_code}' "$B/api/jobs/not-a-uuid")"
check "missing job 404" 404 "$(curl -s -o /dev/null -w '%{http_code}' "$B/api/jobs/00000000-0000-4000-8000-000000000000")"
check "gallery list" 200 "$(curl -s -o /dev/null -w '%{http_code}' "$B/api/gallery")"
check "sample asset" 200 "$(curl -s -o /dev/null -w '%{http_code}' "$B/samples/ghibli-landscape.jpg")"

# Without OPENAI_API_KEY, generation must fail explicitly (503) instead of returning fake images.
if [ -z "${OPENAI_API_KEY:-}" ]; then
  check "generate without provider -> 503" 503 "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$B/api/generate" -H 'content-type: application/json' -d '{"prompt":"a lighthouse"}')"
else
  echo "INFO  OPENAI_API_KEY set: run a manual generation from the studio to verify end-to-end."
fi

if [ $fail -eq 0 ]; then echo "ALL CHECKS PASSED"; else echo "SOME CHECKS FAILED"; exit 1; fi
