# Prints why the app stopped, from the Mac's own crash reports
import glob, json, sys
for f in sorted(glob.glob(sys.argv[1] + '/Windsock*.ips'))[:2]:
    head, body = open(f).read().split('\n', 1)
    j = json.loads(body)
    print('CRASH', j.get('exception'), j.get('termination', {}).get('indicator'), j.get('asi'))
    im = j['usedImages']
    for fr in (j.get('lastExceptionBacktrace') or [])[:14]: print('  x', im[fr['imageIndex']].get('name'), fr.get('symbol'), fr.get('sourceFile', ''), fr.get('sourceLine', ''))
    for fr in j['threads'][j.get('faultingThread', 0)]['frames'][:18]: print('   ', im[fr['imageIndex']].get('name'), fr.get('symbol'), fr.get('sourceFile', ''), fr.get('sourceLine', ''))
