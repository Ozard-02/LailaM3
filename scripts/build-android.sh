#!/usr/bin/env bash
# Build a release APK for one ABI, or both ARM ABIs, with the JDK/SDK that the
# project needs. Keep x86_64 out of release builds: it is emulator-only and
# adds a native build to every release.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT/android"

JAVA_HOME="${JAVA_HOME:-/usr/lib/jvm/java-17-openjdk}"
ANDROID_HOME="${ANDROID_HOME:-$HOME/Android}"
ANDROID_SDK_ROOT="${ANDROID_SDK_ROOT:-$ANDROID_HOME}"
export JAVA_HOME ANDROID_HOME ANDROID_SDK_ROOT

if [[ ! -x "$JAVA_HOME/bin/java" ]]; then
  echo "JDK 17 not found at $JAVA_HOME (set JAVA_HOME)." >&2
  exit 1
fi
if [[ ! -d "$ANDROID_HOME" ]]; then
  echo "Android SDK not found at $ANDROID_HOME (set ANDROID_HOME)." >&2
  exit 1
fi

usage() {
  cat <<'EOF'
Usage: scripts/build-android.sh [arm64|armeabi|all] [--fast] [--offline]

  arm64      arm64-v8a (default: phone/tablet)
  armeabi    armeabi-v7a (Lenovo TB-7305X)
  all        both ARM ABIs in one Gradle run

  --fast     unminified test APK, skip lintVitalRelease
  --offline  fail instead of downloading missing Gradle dependencies
EOF
}

mode="arm64"
fast=0
offline=0

if [[ $# -gt 0 && "$1" != --* ]]; then
  mode="$1"
  shift
fi
for arg in "$@"; do
  case "$arg" in
    --fast) fast=1 ;;
    --offline) offline=1 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $arg" >&2; usage >&2; exit 2 ;;
  esac
done

case "$mode" in
  arm64) architectures="arm64-v8a" ;;
  armeabi) architectures="armeabi-v7a" ;;
  all) architectures="arm64-v8a,armeabi-v7a" ;;
  *) echo "Unknown ABI mode: $mode" >&2; usage >&2; exit 2 ;;
esac

args=(
  app:assembleRelease
  "--console=plain"
  "--build-cache"
  "-PreactNativeArchitectures=$architectures"
  "-PlailaReleaseAbis=$architectures"
)
if [[ "$fast" == 1 ]]; then
  args+=(
    -Pandroid.enableMinifyInReleaseBuilds=false
    -Pandroid.enableShrinkResourcesInReleaseBuilds=false
    -x lintVitalRelease
  )
fi
if [[ "$offline" == 1 ]]; then
  args+=(--offline)
fi

echo "Building Android release: $architectures"
if [[ "$fast" == 1 ]]; then
  echo "Fast mode: R8/shrinking/lintVital skipped (test APK only)."
fi
exec ./gradlew "${args[@]}"
