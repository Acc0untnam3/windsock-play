# Made-up flights for the pictures, as the page would store them
import base64, datetime as d, json
n = d.datetime.now(d.timezone.utc).replace(tzinfo=None)
t = lambda h: (n + d.timedelta(hours=h)).strftime('%Y-%m-%dT%H:%M')
f = [dict(id='a1', num='WS214', airline='Windsock Air', **{'from': 'LHR'}, to='LIS', sd=t(4), sa=t(6.7), dt='5', dg='B36', at='1', seat='12A', aircraft='Airbus A320', reg='G-WIND'),
     dict(id='a2', num='WS215', airline='Windsock Air', **{'from': 'LIS'}, to='LHR', sd=t(100), sa=t(102.7), seat='14C'),
     dict(id='a3', num='WS9', airline='Windsock Air', **{'from': 'LHR'}, to='JFK', sd=t(700), sa=t(703), seat='2K')]
print(base64.b64encode(json.dumps(f).encode()).decode())
