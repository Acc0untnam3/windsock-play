#!/bin/sh
# Every gate OpenStreetMap knows (ODbL), as latitude, longitude, name. Asked for once a month at most: the build keeps a copy.
# usage: gates.sh kept-copy.csv
set -eu
cd "$(dirname "$0")"
if [ ! -s "$1" ]; then
  for S in https://overpass-api.de/api/interpreter https://overpass.private.coffee/api/interpreter; do
    curl -fsS --max-time 300 -A 'Airsock build (+https://github.com/Acc0untnam3/windsock-play)' --data-urlencode 'data=[out:csv(::lat,::lon,ref;false;",")][timeout:240];node[aeroway=gate][ref];out;' "$S" > "$1.new" && [ "$(wc -l < "$1.new")" -gt 5000 ] && mv "$1.new" "$1" && break || sleep 5
  done
fi
if [ -s "$1" ]; then cp "$1" Web/gates.csv; echo "gates: $(wc -l < "$1")"; grep -c '^51\.4[67].*' "$1" | sed 's/^/gates near Heathrow: /' || true
else echo "::warning title=No gates::OpenStreetMap didn't answer, so this build has no gate positions"; fi
