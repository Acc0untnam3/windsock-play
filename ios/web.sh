#!/bin/sh
# Puts the page inside the app: the same files as the website, without the browser-only map
set -eu
cd "$(dirname "$0")/.."
rm -rf ios/Web; mkdir -p ios/Web
for f in index.html app.js tools.js now.js sky.js sock.js style.css d3.min.js topojson.min.js airports.csv land.json places.json explore.json geist.woff2 board.woff2 mark.svg icon-192.png zxing.js zxing_reader.wasm licences.txt version.json; do cp "$f" ios/Web/; done
python3 - <<'P'
p = 'ios/Web/index.html'; t = open(p).read()
n = t.replace("'self'", "'self' windsock:").replace('<script src="maplibre-gl-csp.js"></script>', '').replace('<link rel="stylesheet" href="maplibre-gl.css">', '')
assert n.count('maplibre') == 0, 'the map library is still mentioned'
open(p, 'w').write(n)
P
