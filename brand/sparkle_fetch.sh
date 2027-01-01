#!/bin/bash
# 앱 소스가 build.sh SPARKLE_VER로 정한 Sparkle 공식 묶음을 받아 SHA-256을 확인하고 build/Sparkle에 푼다.
#   사용법: bash brand/sparkle_fetch.sh <Dropfit 소스 폴더>
# 판마다 SHA-256을 여기 적어 둔다. 적지 않은 판은 받지 않는다(바꿔치기 방지). 2026-12-17 2.11.0, 2026-12-26 2.11.1, 2027-01-01 2.11.2 추가.
set -euo pipefail
src=$1
v=$(sed -n 's/^SPARKLE_VER=//p' "$src/build.sh" | head -1)
case "$v" in
  2.10.1) sum=1a856d2a9edb8e628de88121d7be04cf0e2167f8641650b78fca00b14244cf27 ;;
  2.11.0) sum=34940e60a4f8a0b1c3bcbb8a6ecc15a0708b55d0b667e9a3bfc732df354bb89e ;;
  2.11.1) sum=d1ab0b72bb04127d1bc3c530a65521a69399149c772d18937e4b5a18a73ade98 ;;
  2.11.2) sum=5bf1bedbee125ed4de7fa2499969976ba5bd8e2a5bd0c2e3a6ad8757178ac528 ;;
  *) echo "::error::Sparkle ${v:-?} 판의 SHA-256이 brand/sparkle_fetch.sh에 없음" >&2; exit 1 ;;
esac
f="$src/Support/Sparkle/Sparkle-$v.tar.xz"
mkdir -p "$src/Support/Sparkle"
[ -f "$f" ] || curl -fsSL --retry 3 -o "$f" "https://github.com/sparkle-project/Sparkle/releases/download/$v/Sparkle-$v.tar.xz"
echo "$sum  $f" | shasum -a 256 -c - >/dev/null
rm -rf "$src/build/Sparkle" && mkdir -p "$src/build/Sparkle" && tar -xf "$f" -C "$src/build/Sparkle"
echo "Sparkle $v"
