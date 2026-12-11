#!/usr/bin/env bash
# build.sh: compile the thesis locally (latexmk + pdflatex + biber)
#
#   ./build.sh                     compile main.tex
#   ./build.sh clean               remove build artefacts (keeps the PDF)
#   ./build.sh cleanall            remove build artefacts including the PDF
#   ./build.sh [clean] FILE.tex    work on another document
#
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# MiKTeX is not on PATH by default on this machine (Git Bash path)
for d in "/c/Program Files/MiKTeX/miktex/bin/x64"; do
  if [ -d "$d" ]; then
    export PATH="$d:$PATH"
    break
  fi
done

if ! command -v latexmk >/dev/null 2>&1; then
  echo "latexmk not found. Install MiKTeX / TeX Live or put its bin directory on PATH." >&2
  exit 1
fi

mode="build"
file="main.tex"
for arg in "$@"; do
  case "$arg" in
    clean)    mode="clean" ;;
    cleanall) mode="cleanall" ;;
    *)        file="$arg" ;;
  esac
done

# The script may be started from anywhere (the project root, a parent shell,
# an editor task): a relative FILE is taken from the caller's directory when
# it exists there, otherwise from the directory holding this script, which is
# also where the default main.tex lives.
if [ -f "$file" ]; then
  file="$(cd "$(dirname "$file")" && pwd)/$(basename "$file")"
else
  file="$script_dir/$file"
fi
if [ ! -f "$file" ]; then
  echo "No such document: $file" >&2
  exit 1
fi

cd "$(dirname "$file")"
name="$(basename "$file")"

case "$mode" in
  clean)    latexmk -c "$name" ;;
  cleanall) latexmk -C "$name" ;;
  # -g forces a full rebuild so that added/removed signed scans (checked with
  # \IfFileExists in thesis.sty) are always picked up
  build)    latexmk -g -pdf -interaction=nonstopmode -halt-on-error "$name" ;;
esac
