#!/usr/bin/env bash
set -euo pipefail

# Runner images differ on whether their Android tools are exported in PATH.
root="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-/usr/local/lib/android/sdk}}"
if [[ ! -d "$root" ]]; then
  root="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/watchboard-android-sdk"
fi
mkdir -p "$root"
root="$(cd "$root" && pwd -P)"

sdk_ready() {
  [[ -s "$root/platforms/android-36/android.jar" &&
     -x "$root/build-tools/36.0.0/aapt2" &&
     -x "$root/build-tools/36.0.0/zipalign" &&
     -x "$root/build-tools/36.0.0/apksigner" ]]
}
if ! sdk_ready; then
  shopt -s nullglob
  manager=''
  for candidate in "$root"/cmdline-tools/latest/bin/sdkmanager "$root"/cmdline-tools/*/bin/sdkmanager "$root"/tools/bin/sdkmanager; do
    if [[ -x "$candidate" ]]; then manager="$candidate"; break; fi
  done
  if [[ -z "$manager" ]]; then
    manager="$(command -v sdkmanager || true)"
  fi
  if [[ -z "$manager" ]]; then
    work="$(mktemp -d)"
    trap 'rm -rf "$work"' EXIT
    archive='commandlinetools-linux-13114758_latest.zip'
    curl --proto '=https' --proto-redir '=https' --retry 2 --max-time 180 -fsSL \
      "https://dl.google.com/android/repository/$archive" -o "$work/$archive"
    echo "7ec965280a073311c339e571cd5de778b9975026cfcbe79f2b1cdcb1e15317ee  $work/$archive" | sha256sum -c
    unzip -q "$work/$archive" -d "$work"
    mkdir -p "$root/cmdline-tools"
    mv "$work/cmdline-tools" "$root/cmdline-tools/watchboard-19.0"
    manager="$root/cmdline-tools/watchboard-19.0/bin/sdkmanager"
  fi
  # Ignore SIGPIPE for yes, but retain sdkmanager's actual error status.
  set +o pipefail
  yes | "$manager" --sdk_root="$root" --licenses >/dev/null
  set -o pipefail
  "$manager" --sdk_root="$root" 'platforms;android-36' 'build-tools;36.0.0'
fi
sdk_ready || { echo 'Android SDK 36 build files missing after setup' >&2; exit 1; }
echo "Android SDK is ready at $root"
if [[ -n "${GITHUB_ENV:-}" ]]; then
  printf 'ANDROID_HOME=%s\nANDROID_SDK_ROOT=%s\n' "$root" "$root" >>"$GITHUB_ENV"
fi
