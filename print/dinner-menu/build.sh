#!/bin/sh
# ./build.sh          -> dinner-menu.pdf (the chosen menu)
# ./build.sh options  -> options.pdf      (all layouts). Black ink only.
# Needs: uv, ghostscript (brew install ghostscript)
set -e
cd "$(dirname "$0")"
name=${1:-menu}; case $name in menu*) out=dinner-$name;; *) out=$name;; esac
tmp=$(mktemp -d)
uv run -q --no-project --with typst python -c "import typst,sys; typst.compile(sys.argv[1], output=sys.argv[2], font_paths=['fonts'])" "$name.typ" "$tmp/m.pdf"
gs -q -dNOPAUSE -dBATCH -dSAFER -sDEVICE=pdfwrite -dCompatibilityLevel=1.6 \
  -sColorConversionStrategy=Gray -dProcessColorModel=/DeviceGray \
  -dEmbedAllFonts=true -dSubsetFonts=true -dDownsampleGrayImages=false \
  -dAutoFilterGrayImages=false -dGrayImageFilter=/FlateEncode \
  -sOutputFile="$out.pdf" "$tmp/m.pdf"
rm -r "$tmp"
