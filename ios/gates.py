# Turns OpenStreetMap's gates and parking stands into the short list the app carries: latitude, longitude, g or s, number.
# A stand is left out where a gate is already marked beside it. usage: gates.py answer.csv out.csv
import csv, math, re, sys
G, S = {}, {}
for r in csv.reader(open(sys.argv[1], encoding='utf-8')):
    if len(r) < 5: continue
    a, o, kind, ref, name = r[:5]
    n = ref.strip() or re.sub(r'^(gate|stand)\s*', '', name.strip(), flags=re.I)
    try: a, o = float(a), float(o)
    except ValueError: continue
    for n in re.split(r'\s*[;,/]\s*', n)[:1]:
        if re.fullmatch(r'[A-Za-z0-9 .-]{1,6}', n): (G if kind == 'gate' else S)[(round(a, 5), round(o, 5), n)] = 1
near = {}
for a, o, n in G: near.setdefault((int(a * 500), int(o * 500)), []).append((a, o, n))
def taken(a, o, n):
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):
            for x, y, m in near.get((int(a * 500) + i, int(o * 500) + j), []):
                d = math.hypot((a - x) * 111320, (o - y) * 111320 * math.cos(math.radians(a)))
                if d < 35 or (d < 130 and m.lstrip('0').upper() == n.lstrip('0').upper()): return True
    return False
st, seen = [], {}
for k in S:
    a, o, n = k
    c = (round(a, 3), round(o, 3), n) # the same stand is often drawn twice
    if c in seen or taken(*k): continue
    seen[c] = 1; st.append(k)
assert len(G) > 10000, len(G)
with open(sys.argv[2], 'w', newline='\n') as f:
    for kind, l in (('g', sorted(G)), ('s', sorted(st))):
        for a, o, n in l: f.write(f'{a},{o},{kind},{n}\n')
print('gates:', len(G), 'stands:', len(st), 'of', len(S))
for kind, l in (('gates', G), ('stands', st)): print('Heathrow terminal 3', kind, ' '.join(sorted(n for a, o, n in l if 51.4655 < a < 51.4745 and -.466 < o < -.448)))
