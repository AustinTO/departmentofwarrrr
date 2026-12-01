#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

for setting in CM_KEYSTORE_PATH CM_KEYSTORE_PASSWORD CM_KEY_ALIAS CM_KEY_PASSWORD; do
    if [[ -z "${!setting:-}" ]]; then
        printf 'Set %s before building a release bundle.\n' "$setting" >&2
        exit 1
    fi
done

if [[ "$CM_KEYSTORE_PATH" != /* || ! -f "$CM_KEYSTORE_PATH" ]]; then
    printf 'CM_KEYSTORE_PATH must be the absolute path to your upload keystore.\n' >&2
    exit 1
fi

pnpm run build
pnpm exec cap sync android
(cd android && ./gradlew --no-daemon :app:bundleRelease "$@")

bundle=android/app/build/outputs/bundle/release/app-release.aab
verification=$(jarsigner -J-Duser.language=en -J-Duser.country=US -verify "$bundle")
if ! grep -qx 'jar verified\.' <<<"$verification"; then
    printf 'The release bundle has no verifiable signature.\n' >&2
    exit 1
fi

printf 'Signed release bundle: %s\n' "$bundle"
