#!/bin/sh
# Every gate and parking stand OpenStreetMap knows (ODbL). Asked for once a month at most: the build keeps a copy.
# Then the usual routes of other flights, from Virtual Radar Server (CC0).
# usage: gates.sh kept-copy.csv
set -eu
cd "$(dirname "$0")"
if [ ! -s "$1" ]; then
  for S in https://overpass-api.de/api/interpreter https://overpass.private.coffee/api/interpreter; do
    curl -fsS --max-time 400 -A 'Airsock build (+https://github.com/Acc0untnam3/windsock-play)' --data-urlencode 'data=[out:csv(::lat,::lon,aeroway,ref,name;false;",")][timeout:300];(nwr[aeroway=gate];nwr[aeroway=parking_position][ref];);out center;' "$S" > "$1.raw" && python3 gates.py "$1.raw" "$1" && break || { rm -f "$1"; sleep 30; }
  done
  rm -f "$1.raw"
fi
if [ -s "$1" ]; then cp "$1" Web/gates.csv; echo "gates and stands: $(wc -l < "$1")"
else echo "::warning title=No gates::OpenStreetMap didn't answer, so this build has no gate positions"; fi
# Usual routes by flight, also kept for the month
D=$(dirname "$1")
if [ ! -s "$D/routes.txt" ]; then
  T=$(mktemp -d); { git clone -q --depth 1 https://github.com/vradarserver/standing-data "$T/v" && python3 routes.py "$T/v" ../airports.csv "$D"; } || echo "::warning title=No routes::Virtual Radar Server's data didn't arrive, so this build doesn't know where other planes are going"
fi
if [ -s "$D/routes.txt" ]; then cp "$D/routes.txt" "$D/stops.txt" Web/; echo "routes: $(wc -l < "$D/routes.txt")"; fi
