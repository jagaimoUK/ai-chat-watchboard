#!/usr/bin/env bash
set -euo pipefail
umask 077

: "${ANDROID_KEYSTORE_BASE64:?Missing ANDROID_KEYSTORE_BASE64}"
: "${ANDROID_KEYSTORE_PASSWORD:?Missing ANDROID_KEYSTORE_PASSWORD}"
: "${ANDROID_KEY_ALIAS:?Missing ANDROID_KEY_ALIAS}"
: "${ANDROID_KEY_PASSWORD:?Missing ANDROID_KEY_PASSWORD}"
: "${ANDROID_SIGNER_SHA256:?Missing ANDROID_SIGNER_SHA256}"

cert_digest="${ANDROID_SIGNER_SHA256,,}"
[[ "$cert_digest" =~ ^[0-9a-f]{64}$ ]] || { echo 'Signer SHA-256 must be 64 hex characters' >&2; exit 1; }

[[ $# -eq 2 && -f "$1" && "$2" == *.apk ]] || { echo 'Usage: sign-android.sh unsigned.apk out.apk' >&2; exit 1; }
tools="${ANDROID_HOME:?Set ANDROID_HOME}/build-tools/36.0.0"
key_dir="$(mktemp -d)"
trap 'rm -rf "$key_dir"' EXIT
printf '%s' "$ANDROID_KEYSTORE_BASE64" | base64 --decode >"$key_dir/release.p12"
"$tools/zipalign" -P 16 -f 4 "$1" "$key_dir/aligned.apk"
"$tools/apksigner" sign --ks "$key_dir/release.p12" \
  --ks-key-alias "$ANDROID_KEY_ALIAS" --ks-pass env:ANDROID_KEYSTORE_PASSWORD \
  --key-pass env:ANDROID_KEY_PASSWORD --out "$key_dir/verified.apk" "$key_dir/aligned.apk"
"$tools/zipalign" -c -P 16 4 "$key_dir/verified.apk"
details=$("$tools/apksigner" verify --verbose --print-certs "$key_dir/verified.apk")
verified=$(printf '%s\n' "$details" | sed -n 's/^Signer #[0-9][0-9]* certificate SHA-256 digest: //p')
[[ "${verified,,}" == "$cert_digest" ]] || { echo 'Unexpected Android signer; refusing to publish' >&2; exit 1; }
mkdir -p "$(dirname "$2")"
cp "$key_dir/verified.apk" "$2"
