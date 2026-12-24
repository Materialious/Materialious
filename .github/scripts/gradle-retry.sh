#!/usr/bin/env bash
# Runs ./gradlew with the given arguments, retrying only when the failure is a
# download problem (Maven Central regularly answers CI runners with HTTP 429).
# Genuine build errors fail straight away.
set -uo pipefail

max_attempts=${GRADLE_MAX_ATTEMPTS:-4}
base_delay=${GRADLE_RETRY_DELAY:-30}
network_errors='Received status code (408|429|5[0-9][0-9]) from server|Could not (GET|HEAD) |Connection reset|Connect(ion)? timed out|Read timed out|UnknownHostException|Downloading from .* failed'

log=$(mktemp)
trap 'rm -f "$log"' EXIT

for ((attempt = 1; ; attempt++)); do
  bash gradlew "$@" 2>&1 | tee "$log"
  status=${PIPESTATUS[0]}
  if ((status == 0)); then exit 0; fi
  if ((attempt >= max_attempts)) || ! grep -Eq "$network_errors" "$log"; then
    exit "$status"
  fi
  delay=$((base_delay * attempt))
  echo "::warning::Gradle download failed (attempt $attempt/$max_attempts), retrying in ${delay}s"
  sleep "$delay"
done
