// Airsock's working-out: what is under the plane, boarding pass codes, delay compensation and days abroad. No page code here, so it can be tested alone.
const Tools=(()=>{
const M=6e4,H=36e5,DAY=864e5,R=Math.PI/180,E=6371;
const dist=(a,b)=>{const s=Math.sin((b[1]-a[1])*R/2)**2+Math.cos(a[1]*R)*Math.cos(b[1]*R)*Math.sin((b[0]-a[0])*R/2)**2;return 2*E*Math.asin(Math.min(1,Math.sqrt(s)))};
const bear=(a,b)=>{const d=(b[0]-a[0])*R;return(Math.atan2(Math.sin(d)*Math.cos(b[1]*R),Math.cos(a[1]*R)*Math.sin(b[1]*R)-Math.sin(a[1]*R)*Math.cos(b[1]*R)*Math.cos(d))/R+360)%360};
// A point part of the way along the shortest route
const along=(a,b,t)=>{const d=dist(a,b)/E;if(d<1e-6)return[...a];const A=Math.sin((1-t)*d)/Math.sin(d),B=Math.sin(t*d)/Math.sin(d),x=A*Math.cos(a[1]*R)*Math.cos(a[0]*R)+B*Math.cos(b[1]*R)*Math.cos(b[0]*R),y=A*Math.cos(a[1]*R)*Math.sin(a[0]*R)+B*Math.cos(b[1]*R)*Math.sin(b[0]*R),z=A*Math.sin(a[1]*R)+B*Math.sin(b[1]*R);return[Math.atan2(y,x)/R,Math.atan2(z,Math.hypot(x,y))/R]};
const inside=(c,x,y)=>{let k=false;for(let i=0,j=c.length-2;i<c.length;j=i,i+=2)if(c[i+1]>y!=c[j+1]>y&&x<(c[j]-c[i])*(y-c[i+1])/(c[j+1]-c[i+1])+c[i])k=!k;return k};
const the=n=>/([Ss]ea|Ocean|Channel|Strait|[Mm]ountains|Desert|Alps|Caucasus|Massif|Himalayas?|Andes|Pyrenees|Apennines|Urals|Range|Dolomites|Highlands|Hills|Sahara|Rockies|Sudetes|Minor)$|^(Gulf|Bay|Strait|Sea|Straits) of /.test(n)?`the ${n.replace(/^The /,'')}`:n;
const region=(G,q)=>G.r.find(r=>inside(r[3],q[0],q[1]));
// Airlines keep out of Ukraine and the closed airspace beside it, so a route that would cross it goes round. Otherwise the shortest way
const SHUT=[22.1,48.3,24,50.6,23.6,51.6,30,51.6,34,52.4,40.5,50,40.5,46.6,39,45,37,44.6,32,44.5,30,45.2,28.2,45.5,29.5,47.5,26.6,48.3,24.8,47.8],VIA=[[29.2,43.6],[22.6,53.2]];
function route(a,b){const line=(p,q)=>{const n=Math.max(1,Math.ceil(dist(p,q)/25));return Array.from({length:n+1},(_,i)=>along(p,q,i/n))},hit=l=>l.some(q=>inside(SHUT,q[0],q[1]));let l=line(a,b);if(hit(l)&&!inside(SHUT,...a)&&!inside(SHUT,...b)){const alt=VIA.map(v=>[...line(a,v),...line(v,b).slice(1)]).filter(q=>!hit(q)).map(q=>[length(q),q]).sort((x,y)=>x[0]-y[0])[0];if(alt)l=alt[1]}return l}
const length=l=>l.reduce((s,q,i)=>i?s+dist(l[i-1],q):0,0);
// The point a given distance along a route, and the direction it is heading there
function at(l,km){for(let i=1;i<l.length;i++){const d=dist(l[i-1],l[i]);if(km<=d||i==l.length-1)return{q:along(l[i-1],l[i],Math.max(0,Math.min(1,d?km/d:0))),r:bear(l[i-1],l[i])};km-=d}return{q:l[0],r:0}}
const DIR=['north','north-east','east','south-east','south','south-west','west','north-west'];
// What is below: a sea or mountain range if there is one, and the most useful town nearby
function below(G,q){const r=region(G,q);let best=null,bs=1e9;const w=250/Math.max(.2,Math.cos(q[1]*R))/111;for(const p of G.p){if(Math.abs(p[3]-q[1])>2.3||Math.abs(p[2]-q[0])>w)continue;const d=dist(q,[p[2],p[3]]);if(d>250)continue;const s=d-22*Math.log10(p[4]);if(s<bs){bs=s;best={name:p[0],cc:p[1],km:d,dir:DIR[Math.round(bear([p[2],p[3]],q)/45)%8]}}}
return{over:r?the(r[0]):null,sea:!!r?.[1],town:best}}
// Towns, seas and mountains still to come on the way from a to b, with how far along and which side
function ahead(G,l,max=30){const n=l.length-1,o=[],seen=new Set(),km=[0];for(let i=1;i<=n;i++)km.push(km[i-1]+dist(l[i-1],l[i]));const L=km[n];let was=region(G,l[0])?.[0];for(let i=1;i<n;i++){const r=region(G,l[i])?.[0];if(r&&r!=was&&!seen.has(r)){seen.add(r);o.push({name:the(r),region:1,km:km[i],at:l[i]})}was=r}
const la=l.map(q=>q[1]),y0=Math.min(...la)-1,y1=Math.max(...la)+1,c=[];
for(const p of G.p){if(p[4]<120||p[3]<y0||p[3]>y1)continue;let d=1e9,k=0;for(let i=0;i<=n;i++){if(Math.abs(l[i][1]-p[3])>1)continue;const e=dist(l[i],[p[2],p[3]]);if(e<d){d=e;k=i}}if(d>75||km[k]<45||L-km[k]<45)continue;const t=(bear(l[k],[p[2],p[3]])-bear(l[k],l[Math.min(n,k+1)])+540)%360-180;c.push({name:p[0],cc:p[1],km:km[k],off:d,side:d<15?'below':t<0?'left':'right',at:[p[2],p[3]],pop:p[4]})}
// The biggest place in each stretch of about 150 km
c.sort((x,y)=>y.pop-x.pop);for(const x of c)if(!o.some(z=>!z.region&&Math.abs(z.km-x.km)<150))o.push(x);return o.sort((x,y)=>x.km-y.km).slice(0,max)}

// ---- boarding pass barcodes (the IATA standard every airline prints)
function pass(text,now=Date.now()){text=String(text||'').replace(/[\r\n]+$/,'');if(!/^M[1-9]/.test(text)||text.length<58)return null;const n=+text[1],o=[];let i=23;for(let k=0;k<n&&i+37<=text.length;k++){const g=(s,l)=>text.slice(i+s,i+s+l).trim(),ref=g(0,7),from=g(7,3),to=g(10,3),air=g(13,3),num=g(16,5),day=g(21,3),cab=g(24,1),seat=g(25,4),size=parseInt(g(35,2),16)||0;i+=37+size;
const m=/^0*(\d{1,4})([A-Z]?)$/.exec(num);if(!/^[A-Z]{3}$/.test(from)||!/^[A-Z]{3}$/.test(to)||!/^[A-Z0-9]{2,3}$/.test(air)||!m||!/^\d{1,3}$/.test(day)||+day<1||+day>366)continue;
// The code holds only the day of the year, so take the year that puts it closest to now
const y=new Date(now).getUTCFullYear(),d=[y-1,y,y+1].map(Y=>new Date(Date.UTC(Y,0,+day))).filter((t,j)=>+day<366||t.getUTCFullYear()==y-1+j).sort((p,q)=>Math.abs(p-now)-Math.abs(q-now))[0];if(!d)continue;
const st=/^0*(\d{1,3}[A-Z])$/.exec(seat);o.push({num:air+m[1]+m[2],from,to,day:d.toISOString().slice(0,10),...(ref?{ref}:{}),...(st?{seat:st[1]}:{}),...(CABIN[cab]?{cabin:CABIN[cab]}:{})})}return o.length?o:null}
const CABIN={};for(const[k,l]of[['First','FAP'],['Business','JCDIZ'],['Premium economy','W'],['Economy','YBHKLMQTVXSNGOUE']])for(const c of l)CABIN[c]=k;

// ---- delay compensation: UK and EU rules, checked December 2026. The EU's new law keeps these amounts and applies from 23 October 2027
const EU='AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE GP GF MQ RE YT MF'.split(' '),EEA=[...EU,'IS','NO','LI','CH'];
const UKAIR='BA U2 LS BY VS LM T3 SI ZT VL9 MT0 EZY EXS TOM VIR LOG EZE RUK'.split(' '),EUAIR='FR W6 W4 LH AF KL IB VY AZ SK TP AY LX OS SN EI FI DY D8 LO OK RO A3 OU BT JP HV TO EW DE X3 4Y EN V7 UX I2 NT WK 2L LG KM OA FB QS PC0 XK A5 SS BF TX TE EC EJU RYR WZZ DLH AFR KLM IBE VLG AEE TB OR XQ0 NO ZB0 NE VF0 DS WF CL VOE WMT'.split(' ');
const codeOf=num=>/^([A-Z]{3}|[A-Z0-9]{2})(?=\d)/.exec(num||'')?.[1]||'';
function owed(f){const air=codeOf(f.num),uk=UKAIR.includes(air),eu=EUAIR.includes(air);const law=f.fromC=='GB'?'UK':EEA.includes(f.fromC)?'EU':f.toC=='GB'&&(uk||eu)?'UK':EEA.includes(f.toC)&&eu?'EU':null;if(!law)return null;const far=f.km,within=law=='EU'&&EEA.includes(f.fromC)&&EEA.includes(f.toC);
if(!f.cancelled&&f.late<3*H)return null;const band=far<=1500?0:far<=3500||within?1:2,half=band==2&&!f.cancelled&&f.late<4*H,amt=(law=='UK'?[220,350,520]:[250,400,600])[band]/(half?2:1);return{law,amt,text:(law=='UK'?'£':'€')+amt,band,half}}

// ---- days abroad
const SCH='AT BE BG HR CZ DK EE FI FR DE GR HU IS IT LV LI LT LU MT NL NO PL PT RO SK SI ES SE CH'.split(' '),day=s=>Math.floor(Date.parse(s.slice(0,10)+'T00:00Z')/DAY);
// Where you were between flights. `l` has local times: {from,to,fromC,toC,sd,sa}. Days you travel count for both places, as border officers count them
function stays(l,now){const t=Math.floor(now/DAY),o=[];l=[...l].sort((a,b)=>a.d-b.d);for(let i=0;i<l.length;i++){const x=l[i],y=l[i+1],a=day(x.sa);if(!y){o.push({c:x.toC,a,b:Math.max(a,t),open:1});continue}const b=Math.max(a,day(y.sd));o.push({c:x.toC,a,b,...(y.fromC!=x.toC?{gap:y.fromC}:{}),...(y.d-x.e<12*H&&y.from==x.to?{change:1}:{})})}return o}
function abroad(l,now,from,to){const m=new Map(),a0=day(from),b0=day(to);for(const s of stays(l,now)){if(s.change)continue;if(!m.has(s.c))m.set(s.c,new Set());for(let d=Math.max(s.a,a0);d<=Math.min(s.b,b0);d++)m.get(s.c).add(d)}return[...m].map(([c,s])=>[c,s.size]).filter(q=>q[1]).sort((a,b)=>b[1]-a[1])}
function schengen(l,now){const t=Math.floor(now/DAY),s=new Set();for(const x of stays(l,now)){if(!SCH.includes(x.c)||x.change)continue;for(let d=x.a;d<=x.b;d++)s.add(d)}const used=e=>{let n=0;for(let d=e-179;d<=e;d++)if(s.has(d))n++;return n};let most=0,when=null,over=null;for(const d of[...s].filter(d=>d>t).sort((a,b)=>a-b)){const n=used(d);if(n>most){most=n;when=d}if(n>90&&over==null)over=d}
const iso=d=>d==null?null:new Date(d*DAY).toISOString().slice(0,10);return{used:used(t),most,when:iso(when),over:iso(over),any:s.size>0}}
// ---- other ways to get there, from an airport's departure or arrival board
// Airports people treat as one place, busiest first
const CITY=['LHR LGW STN LTN LCY SEN','CDG ORY BVA','MXP BGY LIN','FCO CIA','JFK EWR LGA','IST SAW','HND NRT','ICN GMP','KIX ITM','PEK PKX','PVG SHA','SVO DME VKO','BCN GRO REU','BRU CRL','FRA HHN','DUS CGN NRN','GLA PIK EDI','MAN LPL LBA','BHX EMA','BFS BHD','ARN BMA NYO','OSL TRF','CPH MMX','WAW WMI','VIE BTS','VCE TSF','DXB DWC SHJ AUH','BKK DMK','KUL SZB','CGK HLP','TPE TSA','GRU CGH VCP','GIG SDU','EZE AEP','ORD MDW','DCA IAD BWI','SFO OAK SJC','LAX BUR SNA ONT LGB','MIA FLL PBI','IAH HOU','DFW DAL','YYZ YTZ YHM','YUL YHU','MEX NLU TLC','TFS TFN','BUH OTP BBU','TLV HFA','IKA THR','BOM NMI','DEL DXN HDO','JED TIF','JNB HLA'].map(s=>s.split(' '));
const city=c=>CITY.find(g=>g.includes(c))||[c];
const fly=km=>Math.round((km/790*H+35*M)/(5*M))*5*M,ms=t=>Date.parse(String(t?.utc||'').replace(' ','T'))||0;
// One board, as plain rows. The far airport's time can be missing, so it is worked out from the distance and marked as a guess
function board(j,dir,code,pos){const o=[];for(const x of(dir=='dep'?j?.departures:j?.arrivals)||[]){if(x.isCargo||/^IsCodeshared$/i.test(x.codeshareStatus||''))continue;const near=(dir=='dep'?x.departure:x.arrival)||x.movement,far=dir=='dep'?x.arrival:x.departure,other=(far?.airport||x.movement?.airport)?.iata,p=pos(code),q=pos(other);if(!near||!p||!q||other==code||!x.number)continue;const t=ms(near.scheduledTime),r=ms(near.revisedTime)||t;if(!t)continue;const f=ms(far?.scheduledTime),k=fly(dist(p,q)),ok=dir=='dep'?f>t:f&&f<t,z=ok?f:dir=='dep'?t+k:t-k,fr=ok&&ms(far.revisedTime)||z+(dir=='dep'?Math.max(0,r-t):0);
o.push({num:String(x.number).toUpperCase().replace(/[^A-Z0-9]/g,''),air:x.airline?.name||'',from:dir=='dep'?code:other,to:dir=='dep'?other:code,sd:dir=='dep'?t:z,sa:dir=='dep'?z:t,d:dir=='dep'?r:fr,e:dir=='dep'?Math.max(fr,z+(r-t)):r,guess:!ok,off:/^cancel+ed$/i.test(x.status||''),gone:/^(departed|enroute|approaching|arrived|diverted)$/i.test(x.status||''),term:(dir=='dep'?near:far)?.terminal||''})}return o}
const once=l=>{const s=new Set();return l.filter(x=>{const k=x.num+x.sd;return!s.has(k)&&s.add(k)})};
// Direct flights to the same place, or an airport within 110 km of it
function direct(rows,want){return once(rows).filter(x=>!x.off&&!x.gone&&x.d>=want.after&&!(x.num==want.num&&Math.abs(x.sd-want.sd)<H)&&(x.to==want.to||city(want.to).includes(x.to)||dist(want.pos(x.to),want.pos(want.to))<=110)).sort((a,b)=>a.e-b.e)}
// Two flights with one change: for each arrival, the latest first flight that leaves 75 minutes or more to change
function change(first,second,want){const home=new Set(city(want.from)),end=new Set([...city(want.to),want.to]),pos=want.pos,L=dist(pos(want.from),pos(want.to)),by=new Map(),o=[],n={};for(const x of once(first))if(!x.off&&!x.gone&&x.d>=want.after&&!end.has(x.to)&&!home.has(x.to)&&dist(pos(want.from),pos(x.to))+dist(pos(x.to),pos(want.to))<L*1.7+500)by.set(x.to,[...by.get(x.to)||[],x]);
for(const y of once(second).filter(y=>!y.off&&!y.gone).sort((a,b)=>a.e-b.e)){const x=(by.get(y.from)||[]).filter(x=>y.d-x.e>=75*M&&y.d-x.e<=7*H).sort((a,b)=>b.d-a.d)[0];if(!x||(n[y.from]||0)>1)continue;n[y.from]=(n[y.from]||0)+1;o.push({x,y,wait:y.d-x.e,one:codeOf(x.num)==codeOf(y.num),d:x.d,e:y.e})}return o.slice(0,8)}
const law=(num,a,b)=>owed({num,fromC:a,toC:b,km:1,late:0,cancelled:true})?.law||null;
// ---- Explore: which places suit a month and a kind of trip
const inM=(r,m)=>{const[a,b]=r.split('-').map(Number);return b==null?a==m:a<=b?m>=a&&m<=b:m>=a||m<=b};
const place=q=>({n:q[0],c:q[1],a:q[2].split(' '),t:q[3],x:q[4],b:q[5],s:q[6],e:q[7]?q[7].split(';').map(e=>{const i=e.indexOf(':');return{r:e.slice(0,i),t:e.slice(i+1)}}):[],at:[q[9],q[8]],hi:q[10],lo:q[11],rain:q[12],sea:q[13],top:q[14]});
const on=(p,m)=>p.e.filter(e=>inM(e.r,m)).map(e=>e.t),SKI=/^Ski(ing| season)/,AUR=/^Northern lights/;
// How good a month is, from 0 to 1. Beaches want heat and warm sea, skiing wants its season, everything else wants comfortable and dry
function season(p,m,v=''){const i=m-1,h=p.hi[i],r=p.rain[i],beach=v.includes('B')||!v&&/^B/.test(p.t),far=(x,a,b)=>x<a?a-x:x>b?x-b:0;let s;
if(v.includes('S'))return p.e.some(e=>SKI.test(e.t)&&inM(e.r,m))?.95-Math.max(0,h-6)*.02:0;if(v.includes('X'))return p.e.some(e=>AUR.test(e.t)&&inM(e.r,m))?.95-r/900:0;
if(beach){s=1-far(h,25,32)*.055;if(p.sea)s-=Math.max(0,23-p.sea[i])*.035}else s=1-(h<18?(18-h)*.036:h>28?(h-28)*.05:0);s-=Math.min(.42,Math.max(0,r-45)/420);if(on(p,m).length)s+=.08;return Math.max(0,Math.min(1,s))}
const BAND={hot:[28,99],warm:[22,27],mild:[14,21],cold:[-99,13]};
const wet=r=>r<=30?'Very dry':r<=60?'Mostly dry':r<=110?'Some rain':r<=180?'Often wet':'Very wet';
// o: month (0 for any), v vibes, temp bands, dry, swim, max hours, cost, from [lon,lat], months still to come first
function match(p,o,m){const i=m-1,h=p.hi[i];if(o.temp?.length&&!o.temp.some(b=>h>=BAND[b][0]-(o.ease||0)&&h<=BAND[b][1]+(o.ease||0)))return 0;if(o.dry&&p.rain[i]>(o.damp?90:60))return 0;if(o.swim&&!(p.sea&&p.sea[i]>=(o.cool?20:22)))return 0;return season(p,m,o.v||'')}
function find(l,o){const out=[];for(const p of l){const km=dist(o.from,p.at),t=fly(km);if(km<120||o.max&&t>o.max*H+5*M||o.cost?.length&&!o.cost.includes(p.x)||o.skip?.(p))continue;const all=o.v||'',v=[...all].filter(k=>p.t.includes(k)).join('');if(all&&(o.some?!v:v.length<all.length))continue;const q=o.some?{...o,v}:o;let m=o.month,s;if(m)s=match(p,q,m);else{s=0;for(let k=1;k<=12;k++){const z=match(p,q,k);if(z>s+.001){s=z;m=k}}}if(!m||s<(o.temp?.length?.12:.3))continue;
// What a place is best known for comes first in its list, so an early match counts for more
let w=0;for(const k of v)w+=1-p.t.indexOf(k)/10;const score=s+(v?w/v.length*.3:.12*Math.min(1,p.e.length/2))+(p.top?.13:0)+(o.direct?.(p)?.12:0)-t/H*.012;out.push({p,m,s,score,km,t})}return out.sort((a,b)=>b.score-a.score)}
// Places that miss on one thing only, with what it is: a couple of degrees, up to an hour more flying, the cost, or some of the kinds of trip
function near(l,o,skip,cap=12){const had=new Set(skip.map(x=>x.p)),out=[],add=(q,why,cost)=>{for(const x of find(l,{...o,...q})){if(had.has(x.p))continue;had.add(x.p);const w=why(x);out.push({...x,why:w[0],off:cost+(w[1]||0)})}};
if(o.temp?.length)add({ease:2},x=>['temp',0],0);if(o.max)add({max:o.max+1},x=>['time',(x.t/H-o.max)*.3],.1);if(o.dry)add({damp:1},()=>['rain'],.2);if(o.swim)add({cool:1},()=>['sea'],.2);if(o.cost?.length)add({cost:[]},()=>['cost'],.4);
const v=o.v||'';if(v.length>1)add({some:1},x=>{const no=[...v].filter(k=>!x.p.t.includes(k));return[no.join(''),.35*no.length]},.05);
return out.sort((a,b)=>a.off-b.off||b.score-a.score).slice(0,cap)}
// Months worth going, as ranges such as "May to June and September"
function best(p){const s=p.hi.map((h,i)=>season(p,i+1)&&/^S/.test(p.t)?season(p,i+1,'S')||season(p,i+1)*.9:Math.max(0,1-(h<20?(20-h)*.045:h>29?(h-29)*.05:0)-Math.min(.5,Math.max(0,p.rain[i]-60)/500)-(/^.?B/.test(p.t)&&p.sea?Math.max(0,20-p.sea[i])*.03:0)+(on(p,i+1).length?.04:0))),top=Math.max(...s),ok=s.map(x=>x>=Math.max(.55,top*.88)),N='January February March April May June July August September October November December'.split(' ');if(ok.every(Boolean))return'All year';const o=[];for(let i=0;i<12;i++)if(ok[i]&&!ok[(i+11)%12]){let j=i;while(ok[(j+1)%12])j++;o.push(j==i?N[i]:`${N[i]} to ${N[j%12]}`)}return o.length>1?o.slice(0,-1).join(', ')+' and '+o[o.length-1]:o[0]||N[s.indexOf(top)]}
// Skyscanner's own web addresses, as described in its developer pages. Nothing is sent until the link is opened
const ymd=s=>s.slice(2,10).replaceAll('-','');
function sky(from,to,out,back,o={}){const q=new URLSearchParams({adultsv2:String(o.people||1),cabinclass:'economy',rtn:back?'1':'0',preferdirects:String(!!o.direct),outboundaltsenabled:String(!!o.near),inboundaltsenabled:String(!!o.near)}),b=`https://www.skyscanner.net/transport/flights/${from.toLowerCase()}/${to.toLowerCase()}/`;if(o.month){const m=out.slice(2,7).replace('-','');q.set('oym',m);if(back)q.set('iym',back.slice(2,7).replace('-',''));return b+'?'+q}return`${b}${ymd(out)}/${back?ymd(back)+'/':''}?${q}`}
// ---- which side of the plane to sit on
// Where the sun is at a place and moment: height above the horizon and compass direction, in degrees
function sun(t,q){const d=(t-Date.UTC(2000,0,1,12))/DAY,g=(357.529+.98560028*d)*R,L=(280.459+.98564736*d)*R+(1.915*Math.sin(g)+.02*Math.sin(2*g))*R,e=(23.439-.00000036*d)*R,dec=Math.asin(Math.sin(e)*Math.sin(L)),ra=Math.atan2(Math.cos(e)*Math.sin(L),Math.cos(L)),st=(280.46062+360.98564737*d+q[0])*R,h=st-ra,f=q[1]*R,alt=Math.asin(Math.sin(f)*Math.sin(dec)+Math.cos(f)*Math.cos(dec)*Math.cos(h)),az=Math.atan2(-Math.sin(h)*Math.cos(dec),Math.sin(dec)*Math.cos(f)-Math.cos(dec)*Math.sin(f)*Math.cos(h));return{alt:alt/R,az:(az/R+360)%360}}
// Sights worth a window seat: name, position. Seen from cruising height when they pass a little way off the wing
const SIGHTS=[['Mont Blanc',6.865,45.833],['the Matterhorn',7.658,45.976],['Mount Elbrus',42.439,43.355],['Mount Kazbek',44.518,42.697],['Mount Ararat',44.3,39.7],['Mount Etna',14.995,37.751],['Mount Teide',-16.642,28.272],['Mount Everest',86.925,27.988],['Kilimanjaro',37.355,-3.076],['Mount Fuji',138.727,35.361],['Mount Rainier',-121.76,46.853],['Denali',-151.007,63.069],['the Grand Canyon',-112.14,36.1],['Mount Damavand',52.11,35.951],['Aconcagua',-70.011,-32.653],['Table Mountain',18.41,-33.963],['Popocatépetl',-98.628,19.023],['the Aletsch Glacier',8.05,46.45]];
// a, b: [lon, lat]. d, e: when it leaves and lands. Gives the best reason to pick a side, or null when there isn't one
function side(a,b,d,e){const l=route(a,b),L=length(l),up=d+12*M,dn=e-10*M;if(L<250||dn-up<35*M)return null;const pts=[],step=5*M;for(let t=up+8*M;t<=dn-5*M;t+=step){const x=at(l,L*(t-up)/(dn-up)),s=sun(t,x.q),rel=((s.az-x.r)%360+540)%360-180;pts.push({t,q:x.q,r:x.r,alt:s.alt,rel})}
// Low sun for a good while, clearly out to one side
const low=pts.filter(p=>p.alt>-5&&p.alt<9),off=low.filter(p=>Math.abs(p.rel)>35&&Math.abs(p.rel)<145);let best=null;if(off.length>=3){const r=off.filter(p=>p.rel>0).length,k=r>=off.length*.8?'right':r<=off.length*.2?'left':'';if(k){const q=off.filter(p=>p.rel>0==(k=='right')),f=q[0],z=q[q.length-1],i=pts.indexOf(f),v=pts[i+1]||pts[i],rise=v.alt>f.alt;best={side:k,what:rise?'sunrise':'sunset',t:f.t,end:z.t+step}}}
// A mountain in daylight, near enough to see and far enough not to be under the floor
let hill=null;for(const[n,x,y]of SIGHTS){let m=null;for(const p of pts){const k=dist(p.q,[x,y]);if(!m||k<m.k)m={k,p}}if(!m||m.k<22||m.k>110||m.p.alt<4)continue;const rel=((bear(m.p.q,[x,y])-m.p.r)%360+540)%360-180;if(Math.abs(rel)<30||Math.abs(rel)>150)continue;if(!hill||m.k<hill.k)hill={side:rel>0?'right':'left',what:n,t:m.p.t-6*M,end:m.p.t+10*M,k:m.k}}
return best||hill}
// Seat letters: A to C are on the left, and window seats are the first and last of the row
const seatSide=(s,wide)=>{const c=/^\d{1,3}([A-Z])$/.exec(String(s||'').toUpperCase())?.[1];return!c?'':c=='A'?'left':/[HJKL]/.test(c)||c=='F'&&!wide?'right':c<'D'?'left':''};
// A date typed any way, as the days it most likely means, best first. Without a year it is the next time that day comes round,
// then the one just gone, for flights added later. q: what was typed, t: today as 2027-01-02, us: month before day
const dates=(q,t,us=/^en-(US|PH)$/.test(globalThis.navigator?.language||''))=>{
const DAY=864e5,T=Date.parse(t),out=[],iso=x=>new Date(x).toISOString().slice(0,10),push=x=>{if(x&&!out.includes(x))out.push(x)},Y=+t.slice(0,4),
at=(y,m,d)=>{if(!(m>=1&&m<=12&&d>=1&&d<=31))return'';const x=new Date(Date.UTC(y,m-1,d));return x.getUTCMonth()==m-1?iso(x):''},
loose=(m,d)=>{let next='';for(let y=Y;y<Y+9&&!next;y++){const x=at(y,m,d);if(x>=t)next=x}let last='';for(let y=Y;y>Y-9&&!last;y--){const x=at(y,m,d);if(x&&x<t)last=x}return[next,last].filter(Boolean)};
q=String(q||'').toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g,'$1').replace(/[,.]+(?=\s|$)/g,' ').replace(/\b(of|the|on)\b/g,' ').replace(/\s+/g,' ').trim();if(!q)return[];
const MO='january february march april may june july august september october november december'.split(' '),WD='sunday monday tuesday wednesday thursday friday saturday'.split(' ');let m;
if(q.length>1){if('today'.startsWith(q))push(t);if('tomorrow'.startsWith(q)||q=='tmrw'||q=='tmr')push(iso(T+DAY));if('yesterday'.startsWith(q))push(iso(T-DAY))}
if(m=/^(?:in )?(\d{1,3}) ?(d|days?|w|weeks?)$/.exec(q)){if(m[2][0]=='w'||!/^\d+ ?d$/.test(q)||q.startsWith('in'))push(iso(T+m[1]*(m[2][0]=='w'?7:1)*DAY))}
if(m=/^(next |this )?([a-z]{2,9})$/.exec(q)){const w=WD.findIndex(x=>x.startsWith(m[2]));if(w>=0){const n=(w-new Date(T).getUTCDay()+7)%7||7;push(iso(T+n*DAY));push(iso(T+(n+7)*DAY));push(iso(T+(n-7)*DAY))}}
// The year counts only once it is whole, so half a year doesn't throw the answer about
const year=s=>!s?0:s.length==4?+s:s.length==2&&+s!=20?2000+ +s:0,add=(d,mo,y)=>{const full=year(y);if(full)push(at(full,mo,d));else loose(mo,d).forEach(push)};
if(m=/^(\d{4})[-\/. ](\d{1,2})[-\/. ](\d{1,2})$/.exec(q))push(at(+m[1],+m[2],+m[3]));
else if(m=/^(\d{1,2})(?: ?[-\/. ] ?)(\d{1,2})(?:(?: ?[-\/. ] ?)(\d{0,4}))?$/.exec(q)){const a=+m[1],b=+m[2],both=a!=b&&a<=12&&b<=12,[p,o]=us?[[b,a],[a,b]]:[[a,b],[b,a]];add(...p,m[3]);if(!out.length)add(...o,m[3]);else if(both){out.splice(1);add(...o,m[3]);out.splice(2)}}
else if(m=/^(\d{2})(\d{2})(\d{2}|\d{4})?$/.exec(q)){const y=m[3];us?add(+m[2],+m[1],y):add(+m[1],+m[2],y);if(!out.length)us?add(+m[1],+m[2],y):add(+m[2],+m[1],y)}
else if(m=/^(\d{1,2})$/.exec(q)){for(let i=0,n=Y*12+ +t.slice(5,7)-1;i<14&&out.length<3;i++){const x=at(Math.floor((n+i)/12),(n+i)%12+1,+m[1]);if(x>=t)push(x)}}
else{const w=WD.map(x=>x.slice(0,3)).join('|'),s=q.replace(new RegExp(`^(${w})[a-z]* (?=.*\\d)`),''),d=/^(\d{1,2}) ?[-\/. ]? ?([a-z]{1,9})\.?(?: ?[-\/. ]? ?'?(\d{0,4}))?$/.exec(s),e=d?null:/^([a-z]{3,9})\.? ?[-\/. ]? ?(\d{1,2})(?:[ \/-]+'?(\d{0,4}))?$/.exec(s),[dd,mm,y]=d?[+d[1],d[2],d[3]]:e?[+e[2],e[1],e[3]]:[];if(mm){const l=MO.map((x,i)=>x.startsWith(mm)||mm=='sept'&&i==8?i+1:0).filter(Boolean);if(l.length==1)add(dd,l[0],y);else if(l.length)l.map(x=>year(y)?at(year(y),x,dd):loose(x,dd)[0]).filter(Boolean).sort().forEach(push)}}
return out.slice(0,3)};
return{dates,sun,side,seatSide,place,on,season,wet,find,near,best,sky,board,direct,change,city,law,codeOf,flyTime:fly,dist,bear,along,route,length,at,below,ahead,region,pass,owed,stays,abroad,schengen,EEA,SCH,the}})();
if(typeof module!='undefined')module.exports=Tools;
