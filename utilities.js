// Millennium Site Viewer: underground utilities screen (utilities.js), drawn on the Terrain tab, no civil set needed.
//   Street photos   Mapillary computer-vision detections within about 1,000 ft: fire hydrants, manholes, catch basins,
//                   water valves and junction / pull boxes (needs MAPILLARY_TOKEN). Works anywhere Mapillary has coverage.
//   LA County       Public Works storm drain network (drains, laterals, catch basins, maintenance holes) and sanitation
//                   sewers (County CSMD and Sanitation District trunk sewers), one identify call to sdn_style1.
// What each finding implies about mains in the street is a screen. Water, gas, power and telecom companies don't publish
// their pipe maps: the panel says so and points to 811 and the utility's own maps.
(()=>{
const $=id=>document.getElementById(id);
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const https=u=>typeof u==='string'&&/^https?:\/\//i.test(u)?u.replace(/^http:/i,'https:'):'';
const FT=3.28084,RAD=Math.PI/180;
const X=window.SVU={};
const S={data:null,busy:null,L:{},on:true};
const MLY='https://graph.mapillary.com/map_features';
const MLYV={'object--fire-hydrant':['hydrant','Fire hydrant','#e0312b','water main in the street'],'object--manhole':['manhole','Manhole','#9aa4ab','sewer, storm drain or utility vault'],
  'object--catch-basin':['catch','Catch basin','#36c6ff','storm drain'],'object--water-valve':['valve','Water valve','#3d7bff','water main'],'object--junction-box':['jbox','Junction / pull box','#ff8a1e','electric or telecom conduit']};
const LACO='https://dpw.gis.lacounty.gov/dpw/rest/services/sdn_style1/MapServer/identify';
const LG={cb:[3,4,5,6,7,9,10],mh:[11,12,13,78,79,80,81,82],lat:[28,29,30,31,32,34,35],drain:[36,37,38,39,40,41,43],smh:[66,68],sew:[67,69]};
const inLA=(lat,lon)=>lat>33.65&&lat<34.85&&lon>-118.97&&lon<-117.64; // rough LA County box; the service answers empty outside the county

const dist=(C,ll)=>{const k=Math.cos(C.lat*RAD);return Math.hypot((ll[0]-C.lon)*k,ll[1]-C.lat)*111320*FT};
const dir=(C,ll)=>{const k=Math.cos(C.lat*RAD),a=Math.atan2((ll[0]-C.lon)*k,ll[1]-C.lat)/RAD;return ['N','NE','E','SE','S','SW','W','NW'][Math.round(((a+360)%360)/45)%8]};
function lineDist(C,pts){let best=1e9,at=null;const k=Math.cos(C.lat*RAD),P=pts.map(p=>[(p[0]-C.lon)*k*111320*FT,(p[1]-C.lat)*111320*FT]);
  for(let i=0;i<P.length-1;i++){const [ax,ay]=P[i],[bx,by]=P[i+1],L=(bx-ax)**2+(by-ay)**2,t=L?Math.max(0,Math.min(1,(-ax*(bx-ax)-ay*(by-ay))/L)):0,x=ax+t*(bx-ax),y=ay+t*(by-ay),d=Math.hypot(x,y);
    if(d<best){best=d;at=[C.lon+x/FT/111320/k,C.lat+y/FT/111320]}}return {d:best,at}}

async function load(C){const {lat,lon}=C,d=0.0028,k=Math.cos(lat*RAD),dx=d/k,box=[lon-dx,lat-d,lon+dx,lat+d],out={pts:[],lines:[],notes:[],src:{}};
  const tok=(window.SITE3D||{}).mapillaryToken||'';
  const jobs=[];
  if(tok)jobs.push((async()=>{const u=`${MLY}?access_token=${encodeURIComponent(tok)}&fields=id,object_value,geometry,last_seen_at&bbox=${box.map(v=>v.toFixed(6)).join(',')}&object_values=${Object.keys(MLYV).join(',')}&limit=2000`;
      const r=await fetch(u);if(!r.ok)throw new Error('street photos answered '+r.status);const j=await r.json();
      (j.data||[]).forEach(f=>{const v=MLYV[f.object_value],c=f.geometry&&f.geometry.coordinates;if(!v||!c)return;out.pts.push({k:v[0],ll:[+c[0],+c[1]],src:'photo',seen:f.last_seen_at||''})});out.src.photo=true})().catch(e=>out.notes.push('Street photos: '+(e.message||e))));
  else out.notes.push('Street photos are off (no Mapillary key on this site).');
  if(inLA(lat,lon))jobs.push((async()=>{const ext=box.join(','),u=`${LACO}?geometry=${ext}&geometryType=esriGeometryEnvelope&sr=4326&layers=all:${Object.values(LG).flat().join(',')}&tolerance=0&mapExtent=${ext}&imageDisplay=600,600,96&returnGeometry=true&f=json`;
      const r=await fetch(u);if(!r.ok)throw new Error('LA County answered '+r.status);const j=await r.json();if(j.error)throw new Error(j.error.message||'LA County service error');
      const kind=id=>Object.keys(LG).find(k=>LG[k].includes(id));
      (j.results||[]).forEach(f=>{const k=kind(f.layerId),a={},g=f.geometry||{};if(!k)return;
        Object.entries(f.attributes||{}).forEach(([n,v])=>{const s=String(v==null?'':v).trim();if(s&&!/^(null|not coded|unknown|0)$/i.test(s))a[n]=s});
        if(g.paths)g.paths.forEach(p=>{if(p.length>1)out.lines.push({k,pts:p.map(q=>[+q[0],+q[1]]),a})});
        else if(isFinite(g.x)&&isFinite(g.y))out.pts.push({k,ll:[+g.x,+g.y],src:'laco',a})});out.src.laco=out.lines.length+out.pts.filter(q=>q.src==='laco').length>0})().catch(e=>out.notes.push('LA County storm drain / sewer: '+(e.message||e))));
  await Promise.all(jobs);return out}

// ---------- map ----------
const PC={hydrant:'#e0312b',manhole:'#9aa4ab',catch:'#36c6ff',valve:'#3d7bff',jbox:'#ff8a1e',cb:'#36c6ff',mh:'#c9d3db',smh:'#b07a3c'};
const LC={drain:'#2b8be6',lat:'#7fc4ff',sew:'#b07a3c'};
const size=a=>{const h=parseFloat(a&&a.DIAMETER_HEIGHT),w=parseFloat(a&&a.WIDTH),dia=parseFloat(a&&(a.PIPE_DIAMETER||a.DIAMETER));if(isFinite(h)&&h>0)return isFinite(w)&&w>0?`${w}"x${h}"`:`${h}"`;return isFinite(dia)&&dia>0?`${dia}"`:''};
function draw(C){const map=C.map,D=S.data;if(!map||!window.atlas||!D)return;const L=S.L;
  if(!L.src){L.src=new atlas.source.DataSource();map.sources.add(L.src);
    L.layers=[new atlas.layer.LineLayer(L.src,null,{filter:['==',['geometry-type'],'LineString'],strokeColor:['get','c'],strokeWidth:['get','w'],strokeDashArray:['case',['get','sew'],['literal',[3,2]],['literal',[1,0]]]}),
      new atlas.layer.SymbolLayer(L.src,null,{filter:['all',['==',['geometry-type'],'LineString'],['has','lab']],placement:'line',minZoom:16.5,iconOptions:{image:'none'},textOptions:{textField:['get','lab'],color:'#cfe8ff',haloColor:'#000',haloWidth:1.5,size:10}}),
      new atlas.layer.BubbleLayer(L.src,null,{filter:['==',['geometry-type'],'Point'],radius:['interpolate',['linear'],['zoom'],15,3,19,6],color:['get','c'],strokeColor:['case',['get','photo'],'#ffffff','#000000'],strokeWidth:1.5,minZoom:14.5})];
    map.layers.add(L.layers,map.layers.getLayerById&&map.layers.getLayerById('siteReachFill')?'siteReachFill':undefined)}
  const F=(g,p)=>new atlas.data.Feature(g,p);L.src.clear();
  L.src.add([...D.lines.map(l=>F(new atlas.data.LineString(l.pts),{c:LC[l.k]||'#cfd8dc',w:l.k==='drain'?(parseFloat(l.a&&l.a.DIAMETER_HEIGHT)>=48?5:3.5):l.k==='sew'?3:2,sew:l.k==='sew',lab:[l.k==='sew'?'sewer':l.k==='lat'?'SD lateral':'storm drain',size(l.a)].filter(Boolean).join(' ')})),
    ...D.pts.map(p=>F(new atlas.data.Point(p.ll),{c:PC[p.k]||'#cfd8dc',photo:p.src==='photo'}))]);vis(C.tab==='terrain'&&S.on)}
function vis(on){(S.L.layers||[]).forEach(l=>{try{l.setOptions({visible:!!on})}catch(e){}})}
X.layers=(on,C)=>{if(on&&S.data&&C&&C.map&&!S.L.src)draw(C);vis(on&&S.on)};

// ---------- panel ----------
function summary(C,D,reach){const R=reach+20;
  const photo=Object.values(MLYV).map(([k,name,col,means])=>{const p=D.pts.filter(q=>q.k===k).map(q=>({q,d:dist(C,q.ll)})).sort((a,b)=>a.d-b.d);return {k,name,col,means,n:p.length,near:p[0]}}).filter(o=>o.n);
  const drains=D.lines.filter(l=>l.k==='drain'||l.k==='lat').map(l=>({l,...lineDist(C,l.pts)})).sort((a,b)=>a.d-b.d);
  const sewers=D.lines.filter(l=>l.k==='sew').map(l=>({l,...lineDist(C,l.pts)})).sort((a,b)=>a.d-b.d);
  const cbs=D.pts.filter(p=>p.k==='cb'),mhs=D.pts.filter(p=>p.k==='mh'||p.k==='smh');
  const big=drains.filter(o=>o.l.k==='drain'&&parseFloat(o.l.a.DIAMETER_HEIGHT)>=48&&o.d<=300);
  const inside=[...D.pts.filter(p=>dist(C,p.ll)<=R),...[...drains,...sewers].filter(o=>o.d<=R)].length;
  return {photo,drains,sewers,cbs,mhs,big,inside,R}}
X.section=C=>{const side=$('side');if(!side)return;let el=$('utSec');if(!el){el=document.createElement('div');el.id='utSec';const civ=$('cvSec'),notes=side.querySelectorAll(':scope > .note'),last=notes[notes.length-1];side.insertBefore(el,civ||last||null)}
  if(!S.data){el.innerHTML='<h4>Underground utilities</h4><div class="dim" style="font-size:12px">Checking street photos and public utility maps…</div>';
    if(!S.busy)S.busy=load(C).then(d=>{S.data=d;draw(C);if(C.tab==='terrain')X.section(C)},e=>{S.data={pts:[],lines:[],notes:[String(e.message||e)],src:{}};if(C.tab==='terrain')X.section(C)});return}
  const D=S.data,reach=+(C.LS.get('reach')||C.P.r||150),s=summary(C,D,reach),fmt=d=>`${Math.round(d)} ft`;
  const rows=[];
  const sdRow=(label,o)=>o&&rows.push([label,[o.l.a.NAME,size(o.l.a),o.l.a.MATERIAL,o.l.a.ASBDATE?'built '+String(o.l.a.ASBDATE).split('/').pop():''].filter(Boolean).map(esc).join(' · ')||'no details on record',`${fmt(o.d)} ${dir(C,o.at)}`]);
  sdRow('Storm drain main (LA County)',s.drains.find(o=>o.l.k==='drain'));
  sdRow('Storm drain lateral (LA County)',s.drains.find(o=>o.l.k==='lat'));
  s.sewers.slice(0,1).forEach(o=>rows.push(['Sewer (LA County)',`${esc(o.l.a.PIPE_LOCN||o.l.a.NAME||'')} ${size(o.l.a)}`,`${fmt(o.d)} ${dir(C,o.at)}`]));
  if(s.cbs.length){const n=s.cbs.map(p=>dist(C,p.ll)).sort((a,b)=>a-b)[0];rows.push(['Catch basins (LA County)',`${s.cbs.length} within 1,000 ft`,fmt(n)])}
  if(s.mhs.length){const n=s.mhs.map(p=>dist(C,p.ll)).sort((a,b)=>a-b)[0];rows.push(['Maintenance holes (LA County)',`${s.mhs.length} within 1,000 ft`,fmt(n)])}
  s.photo.forEach(o=>rows.push([`${o.name} (street photos)`,`${o.n} spotted · means ${o.means}`,`${fmt(o.near.d)} ${dir(C,o.near.q.ll)}`]));
  const asks=[];
  if(s.big.length){const o=s.big[0];asks.push(`Large storm drain (${size(o.l.a)} ${o.l.a.MATERIAL||''}) ${Math.round(o.d)} ft from the pin. Check for an easement, footing setbacks or deepened footings near it, and shoring next to it. As-built drawing ${o.l.a.DWGNO||''}.`)}
  if(s.inside)asks.push(`${s.inside} mapped or photographed utility feature${s.inside>1?'s':''} inside the ${reach} ft reach + 20 ft ring: keep crane outriggers and pump-truck pads off manholes, vaults and catch basins.`);
  if(s.photo.find(o=>o.k==='hydrant'))asks.push('Fire hydrants nearby mean a water main runs in those streets; the new service and fire line tie in there.');
  const links=s.drains.map(o=>o.l.a.DWGNO).filter((v,i,a)=>v&&a.indexOf(v)===i).slice(0,4);
  el.innerHTML=`<h4>Underground utilities</h4>
    <div class="dim" style="font-size:12px">From public maps and street photos, no civil set needed.${D.src.laco?' LA County storm drain and sewer network included.':' No county storm drain or sewer map is hooked up for this area yet, so this is street photos only.'}</div>
    ${rows.length?`<div class="kv" style="grid-template-columns:auto minmax(0,1fr);gap:6px 10px;margin-top:6px">${rows.map(([k,v,d])=>`<span class="dim">${esc(k)}</span><div>${v}<div class="dim" style="font-size:11px">nearest ${esc(d)} from the pin</div></div>`).join('')}</div>`:'<div style="margin-top:6px">Nothing found within 1,000 ft. That can mean no street-photo coverage here, not no utilities.</div>'}
    <label class="ck" style="margin-top:6px"><input type="checkbox" id="utOn" ${S.on?'checked':''}> Show on the map</label>
    <div class="dim" style="font-size:11px;margin-top:4px">Map: blue lines storm drains (thick = 48" and up), light blue laterals, brown dashed sewers; dots red hydrant, gray manhole, blue catch basin / valve, orange pull box. White ring = from street photos.</div>
    ${asks.length?`<ul style="margin:6px 0 0;padding-left:18px;font-size:12px">${asks.map(a=>`<li style="margin:4px 0">${esc(a)}</li>`).join('')}</ul>`:''}
    ${links.length?`<div class="dim" style="font-size:11px;margin-top:4px">LA County as-built drawing numbers: ${links.map(esc).join(', ')} (request from LA County Public Works).</div>`:''}
    <div class="dim" style="font-size:11px;margin-top:6px">Water, gas, power and telecom lines are not on public maps. Request the utilities' own maps (for example SoCalGas, SCE, the water district) and call 811 (DigAlert) before digging.${D.notes.length?' '+esc(D.notes.join(' · ')):''}</div>`;
  const on=$('utOn');if(on)on.onchange=()=>{S.on=on.checked;vis(C.tab==='terrain'&&S.on)}};
})();
