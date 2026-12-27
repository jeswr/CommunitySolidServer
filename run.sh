#!/usr/bin/env bash
# Start a conformance run: ./run.sh <full commit> "<label>" [latest]
set -euo pipefail
cd "$(dirname "$0")"
[ $# -ge 2 ] && [ "${#1}" = 40 ] || { echo 'usage: ./run.sh <full commit> "<label>" [latest]' >&2; exit 1; }
git pull -q --rebase origin ci/lws-conformance
sed -i "s|^CSS_REF=.*|CSS_REF=$1|; s|^LABEL=.*|LABEL=${2//[|&\\]/ }|" versions.env
if [ "${3:-}" = latest ]; then
  touchstone=$(git ls-remote https://github.com/ebremer/touchstone HEAD | cut -f1)
  sed -i "s|^TOUCHSTONE_REF=.*|TOUCHSTONE_REF=$touchstone|" versions.env
fi
git diff --quiet versions.env && { echo 'nothing changed: this commit was the last one tested'; exit 0; }
git commit -qm "Test ${1:0:9}: $2" versions.env
git push -q origin HEAD:ci/lws-conformance
git log --oneline -1
