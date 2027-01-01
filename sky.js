// Reads forecasts from MET Norway and cruising-height winds from NOAA's GFS
globalThis.Sky=(()=>{
// Their weather names as the WMO codes the icons use
const code=s=>{const n=s.replace(/_(day|night|polartwilight)$/,''),hard=/heavy/.test(n)?2:/light/.test(n)?0:1;
if(/thunder/.test(n))return 95;if(n=='clearsky')return 0;if(n=='fair')return 1;if(n=='partlycloudy')return 2;if(n=='fog')return 45;
if(/snow/.test(n))return/showers/.test(n)?hard==2?86:85:71+hard*2;if(/rain|sleet/.test(n))return/showers/.test(n)?80+hard:61+hard*2;return 3};
// Hourly for the first days, then every six hours, so temperature and wind are read between the two nearest
const at=(j,t)=>{const l=j?.properties?.timeseries;if(!l?.length)return null;const T=l.map(x=>Date.parse(x.time));if(t<T[0]-36e5||t>T[T.length-1])return null;
let i=0;while(i<l.length-1&&T[i+1]<=t)i++;const a=l[i].data,b=l[i+1]?.data,f=b?Math.max(0,Math.min(1,(t-T[i])/(T[i+1]-T[i]))):0,m=k=>{const p=a.instant.details[k],q=b?.instant.details[k];return p==null?null:q==null?p:p+(q-p)*f},s=(a.next_1_hours||a.next_6_hours)?.summary?.symbol_code||l[i-1]?.data.next_6_hours?.summary?.symbol_code,c=m('air_temperature');
return s&&c!=null?{k:code(s),day:/_night$/.test(s)?0:1,t:Math.round(c),w:Math.round((m('wind_speed')||0)*2.23694)}:null};
// The fields of one GRIB2 message (some hold both wind directions): the grid, and its values unpacked (simple packing, or complex packing with differences, as GFS uses)
function grib(d,o){const u8=x=>d.getUint8(x),u16=x=>d.getUint16(x),u32=x=>d.getUint32(x),s=(v,n)=>v>=2**(n-1)?2**(n-1)-v:v,s16=x=>s(u16(x),16),s32=x=>s(u32(x),32);
if(u32(o)!=0x47524942||u8(o+7)!=2)throw Error('Not GRIB2');const end=o+Number(d.getBigUint64(o+8));const out=[];let p=o+16,g=null,q=null,v=null;
while(p<end-4){const len=u32(p),n=u8(p+4);if(!len)throw Error('Bad GRIB2');
if(n==3){if(u16(p+12)!=0)throw Error('Grid');g={nx:u32(p+30),ny:u32(p+34),la:s32(p+46)/1e6,lo:s32(p+50)/1e6,dx:u32(p+63)/1e6,dy:u32(p+67)/1e6*(u8(p+71)&64?1:-1)}}
else if(n==5)q=p;else if(n==6){if(u8(p+5)!=255)throw Error('Bitmap')}
else if(n==7){const N=u32(q+5),tpl=u16(q+9),R=d.getFloat32(q+11),E=2**s16(q+15),F=10**-s16(q+17),nb=u8(q+19);v=new Float32Array(N);
let b=(p+5)*8;const bits=c=>{let r=0;while(c){const off=b&7,take=Math.min(8-off,c);r=r*2**take+((u8(b>>3)>>(8-off-take))&((1<<take)-1));b+=take;c-=take}return r},pad=()=>{b=(b+7)&~7};
if(tpl==0){for(let i=0;i<N;i++)v[i]=(R+bits(nb)*E)*F}
else if(tpl==2||tpl==3){if(u8(q+22))throw Error('Missing values');const G=u32(q+31),w0=u8(q+35),wb=u8(q+36),l0=u32(q+37),li=u8(q+41),last=u32(q+42),lb=u8(q+46),ord=tpl==3?u8(q+47):0,ex=tpl==3?u8(q+48)*8:0;
const first=[];let min=0;if(ord){for(let i=0;i<ord;i++)first.push(s(bits(ex),ex));min=s(bits(ex),ex)}
const ref=Array.from({length:G},()=>bits(nb));pad();const wid=Array.from({length:G},()=>w0+bits(wb));pad();const ln=Array.from({length:G},()=>l0+li*bits(lb));pad();ln[G-1]=last;
const x=new Float64Array(N);let i=0;for(let k=0;k<G;k++)for(let e=0;e<ln[k]&&i<N;e++)x[i++]=ref[k]+(wid[k]?bits(wid[k]):0);
if(ord==1){x[0]=first[0];for(let i=1;i<N;i++)x[i]+=min+x[i-1]}else if(ord==2){x[0]=first[0];x[1]=first[1];for(let i=2;i<N;i++)x[i]+=min+2*x[i-1]-x[i-2]}
for(let i=0;i<N;i++)v[i]=(R+x[i]*E)*F}else throw Error('Packing');
if(!g||N!=g.nx*g.ny)throw Error('Bad GRIB2');out.push(field(g,v))}
p+=len}
return{end,out}}
const field=(g,v)=>({g,v,at(lon,lat){const fx=(((lon-g.lo)%360+360)%360)/g.dx,fy=Math.max(0,Math.min(g.ny-1,(lat-g.la)/g.dy)),x=Math.floor(fx),y=Math.min(g.ny-2,Math.floor(fy)),a=fx-x,b=fy-y,z=(i,j)=>v[j*g.nx+i%g.nx];return(z(x,y)*(1-a)+z(x+1,y)*a)*(1-b)+(z(x,y+1)*(1-a)+z(x+1,y+1)*a)*b}});
// Two messages, eastward then northward wind in metres a second
const winds=b=>{const d=new DataView(b),l=[];for(let o=0;o<d.byteLength&&l.length<2;){const m=grib(d,o);l.push(...m.out);o=m.end}const[u,v]=l;if(!v)throw Error('No winds');return(lon,lat)=>[u.at(lon,lat),v.at(lon,lat)]};
return{code,at,grib,winds}})();
