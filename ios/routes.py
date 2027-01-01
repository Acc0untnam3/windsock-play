# Which airports each flight usually goes between, from Virtual Radar Server's open data (CC0), in the smallest form the app can search.
# usage: routes.py standing-data-folder airports.csv out-folder
import csv, glob, os, sys
src, ports, out = sys.argv[1:4]
A = {}
for r in csv.DictReader(open(ports, encoding='utf-8-sig')):
    if r['icao']: A[r['icao']] = r
got, used = {}, set()
for f in glob.glob(src + '/routes/schema-01/**/*.csv', recursive=True):
    for r in csv.DictReader(open(f, encoding='utf-8-sig')):
        k, p = r['Callsign'].strip(), r['AirportCodes'].split('-')
        if k.isascii() and k.isalnum() and 4 <= len(k) <= 8 and 2 <= len(p) <= 5 and all(x in A for x in p): got[k] = '-'.join(p); used.update(p)
assert len(got) > 100_000, len(got)
os.makedirs(out, exist_ok=True)
with open(out + '/routes.txt', 'w', newline='\n') as f: f.writelines(f'{k},{got[k]}\n' for k in sorted(got))
with open(out + '/stops.txt', 'w', newline='\n', encoding='utf-8') as f:
    for k in sorted(used): r = A[k]; f.write('|'.join([k, r['iata'], (r['city'] or r['name']).replace('|', ' '), r['lat'], r['lon']]) + '\n')
print('routes:', len(got), 'airports:', len(used))
