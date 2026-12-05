#!/usr/bin/env bash
set -euo pipefail
[[ $# -eq 2 && -f "$1" && -f "$2" ]] || { echo 'Usage: check-android-upgrade.sh previous.apk new.apk' >&2; exit 1; }
tools="${ANDROID_HOME:?Set ANDROID_HOME}/build-tools/36.0.0"
digest() {
  "$tools/apksigner" verify --verbose --print-certs "$1" | sed -n 's/^Signer #[0-9][0-9]* certificate SHA-256 digest: //p'
}
version_code() {
  local first
  first=$("$tools/aapt2" dump badging "$1" | sed -n '/^package: /p')
  [[ "$first" =~ ^package:\ name=\'io\.github\.jagaimouk\.aichatwatchboard\'\ versionCode=\'([0-9]+)\' ]] || return 1
  printf '%s\n' "${BASH_REMATCH[1]}"
}
before=$(digest "$1"); after=$(digest "$2")
[[ "$before" =~ ^[0-9a-f]{64}$ && "$before" == "$after" ]] || { echo 'Previous public APK uses a different signer; refusing to publish' >&2; exit 1; }
old_code=$(version_code "$1"); new_code=$(version_code "$2")
(( new_code > old_code )) || { echo 'Update versionCode must increase' >&2; exit 1; }
echo 'Previous release signer and application ID match; versionCode increases'
