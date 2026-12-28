#!/usr/bin/env bash
# Smoke test for a running PIXELSGEN server.
# Usage: BASE_URL=http://localhost:3000 ./tests/smoke.sh
set -u
B="${BASE_URL:-http://localhost:3000}"
fail=0
check() { # name expected actual
  if [ "$2" = "$3" ]; then echo "PASS  $1 ($3)"; else echo "FAIL  $1 expected=$2 got=$3"; fail=1; fi
}
check_in() { # name needle haystack
  if printf '%s' "$3" | grep -q "$2"; then echo "PASS  $1"; else echo "FAIL  $1 missing '$2' in: $3"; fail=1; fi
}
check_status_in() { # name expected_csv actual
  case ",$2," in *,"$3",*) echo "PASS  $1 ($3)";; *) echo "FAIL  $1 expected one of=$2 got=$3"; fail=1;; esac
}

for p in / /explore /tools /pricing /signin /studio/create /studio/edit /studio/styles /studio/background /studio/logo /studio/poster /studio/product /studio/creations /studio/favorites /studio/settings; do
  check "page $p" 200 "$(curl -s -o /dev/null -w '%{http_code}' "$B$p")"
done
check "unknown studio tool" 404 "$(curl -s -o /dev/null -w '%{http_code}' "$B/studio/nope")"

# Public API endpoints and sample artwork.
check "health" 200 "$(curl -s -o /dev/null -w '%{http_code}' "$B/api/health")"
check_in "health body ok" '"ok":true' "$(curl -s "$B/api/health")"
models_body="$(curl -s "$B/api/models")"
check "models registry" 200 "$(curl -s -o /dev/null -w '%{http_code}' "$B/api/models")"
check_in "models list" '"models"' "$models_body"
interpret_body="$(curl -s -X POST "$B/api/interpret" -H 'origin: '"$B" -H 'content-type: application/json' -d '{"prompt":"Remove the background from this photo","hasImage":true}')"
check "interpret" 200 "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$B/api/interpret" -H 'origin: '"$B" -H 'content-type: application/json' -d '{"prompt":"Remove the background from this photo","hasImage":true}')"
check_in "interpret route" '"background-remove"' "$interpret_body"
check "sample asset /samples/ghibli-landscape.jpg" 200 "$(curl -s -o /dev/null -w '%{http_code}' "$B/samples/ghibli-landscape.jpg")"

# Auth protection: all studio data endpoints require a session.
check "gallery requires auth" 401 "$(curl -s -o /dev/null -w '%{http_code}' "$B/api/gallery")"
check "generate requires auth" 401 "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$B/api/generate" -H 'origin: '"$B" -H 'content-type: application/json' -d '{"prompt":"a lighthouse"}')"
check "jobs require auth" 401 "$(curl -s -o /dev/null -w '%{http_code}' "$B/api/jobs/00000000-0000-4000-8000-000000000000")"

# End-to-end auth + gallery smoke (cookie jar).
jar="$(mktemp)"
trap 'rm -f "$jar"' EXIT
email="smoke-$(date +%s%N)@pixelsgen.test"
check_status_in "register" "200,201" "$(curl -s -o /dev/null -w '%{http_code}' -c "$jar" -b "$jar" -X POST "$B/api/auth/register" -H 'origin: '"$B" -H 'content-type: application/json' -d "{\"email\":\"$email\",\"password\":\"PixelsgenSmoke!2026\",\"name\":\"Smoke User\"}")"
me_body="$(curl -s -b "$jar" "$B/api/auth/me")"
check "auth/me" 200 "$(curl -s -o /dev/null -w '%{http_code}' -b "$jar" "$B/api/auth/me")"
check_in "auth/me email" "$email" "$me_body"
gallery_body="$(curl -s -b "$jar" "$B/api/gallery")"
check "authenticated gallery" 200 "$(curl -s -o /dev/null -w '%{http_code}' -b "$jar" "$B/api/gallery")"
check_in "gallery creations key" '"creations"' "$gallery_body"

# Without a real inference provider, generation must fail honestly (503) rather than return a fake image.
if [ -z "${OPENAI_API_KEY:-}" ] && [ -z "${INFERENCE_URL:-}" ] && [ -z "${HF_SPACE_URL:-}" ]; then
  gen_body="$(curl -s -b "$jar" -X POST "$B/api/generate" -H 'origin: '"$B" -H 'content-type: application/json' -d '{"prompt":"a lighthouse"}')"
  check "generate without provider -> 503" 503 "$(curl -s -o /dev/null -w '%{http_code}' -b "$jar" -X POST "$B/api/generate" -H 'origin: '"$B" -H 'content-type: application/json' -d '{"prompt":"a lighthouse"}')"
  check_in "503 has error message" '"error"' "$gen_body"
else
  echo "INFO  inference provider env set: run a manual generation from the studio to verify end-to-end."
fi

check_status_in "signout" "200,204" "$(curl -s -o /dev/null -w '%{http_code}' -c "$jar" -b "$jar" -X POST "$B/api/auth/signout" -H 'origin: '"$B")"
check "gallery blocked after signout" 401 "$(curl -s -o /dev/null -w '%{http_code}' -b "$jar" "$B/api/gallery")"

if [ $fail -eq 0 ]; then echo "ALL CHECKS PASSED"; else echo "SOME CHECKS FAILED"; exit 1; fi
