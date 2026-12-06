// Millennium Site Viewer: underground utilities screen (utilities.js), drawn on the Terrain tab, no civil set needed.
//   Street photos   Mapillary computer-vision detections within about 1,000 ft: fire hydrants, manholes, catch basins,
//                   water valves and junction / pull boxes (needs MAPILLARY_TOKEN). Works anywhere Mapillary has coverage.
//   LA County       Public Works storm drain network (drains, laterals, catch basins, maintenance holes) and sanitation
//                   sewers (County CSMD and Sanitation District trunk sewers), one identify call to sdn_style1.
//   Orange County   OC Public Works storm drains and channels, plus Irvine, City of Orange and Newport Beach storm drains,
//                   from the Irvine Ranch Water District's public Storm Drain Mapplet service (data about 2020).
//   San Diego       SANDAG / SanGIS hosted layers: City of San Diego storm drains and structures, sewer mains and manholes
//                   (rim, invert, depth), water mains and hydrants; County of San Diego wastewater mains and manholes.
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
// other counties: plain FeatureServer layers, each mapped to a kind and a short source name
const IRWD='https://services8.arcgis.com/C7YHeGRObxzp5wWl/arcgis/rest/services/Storm_Drain_Mapplet/FeatureServer/';
const SDG='https://geo.sandag.org/server/rest/services/Hosted/';
const REG=[
  {name:'Orange County',src:'OC',box:[33.38,-118.13,33.95,-117.41],layers:[[IRWD+'6','drain','OC Public Works'],[IRWD+'4','drain','OC Public Works channel'],[IRWD+'2','drain','City of Irvine'],[IRWD+'3','drain','City of Orange'],[IRWD+'1','drain','City of Newport Beach']]},
  {name:'San Diego County',src:'SD',box:[32.53,-117.62,33.51,-116.08],layers:[[SDG+'Drain_Conveyance/FeatureServer/0','drain','City of San Diego'],[SDG+'Drain_Structure/FeatureServer/0','cb','City of San Diego'],
    [SDG+'Sewer_Main_SD/FeatureServer/0','sew','City of San Diego'],[SDG+'Sewer_Manhole_SD/FeatureServer/0','smh','City of San Diego'],[SDG+'Water_Main_SD/FeatureServer/0','water','City of San Diego'],
    [SDG+'Water_Hydrants_SD/FeatureServer/0','hyd','City of San Diego'],[SDG+'Wastewater_Gravity_Main_CN/FeatureServer/0','sew','County of San Diego'],[SDG+'Wastewater_Manhole_CN/FeatureServer/0','smh','County of San Diego']]}];
// size in inches (largest dimension) and a label, from whichever fields the agency uses
const num=v=>{const n=parseFloat(v);return isFinite(n)&&n>0?n:null};
function norm(a){const h=num(a.DIAMETER_HEIGHT)||num(a.Height)||num(a.height)||num(a.HEIGHT),w=num(a.WIDTH)||num(a.width)||num(a.Base),d=num(a.diameter)||num(a.DIAMETER)||num(a.CNG_DIA)||num(a.size_num)||num(a.insd_diam_size_num)||num(a.PIPE_DIAMETER)||num(a.LINE_SIZE)||num(a.SourceSize);
  const sz=typeof a.Size==='string'&&/\d/.test(a.Size)?a.Size+'"':h&&w&&w!==h?`${w}"x${h}"`:h?`${h}"`:d?`${d}"`:'';
  const big=Math.max(h||0,w||0,d||0);
  const mat=a.MATERIAL||a.Material||a.material||a.matl_desc||a.materiald||a.MATERIALS||a.CNG_MATR_C||'';
  const yr=a.ASBDATE?String(a.ASBDATE).split('/').pop():a.install_date_year||a.YEARBUILT||a.EM_Instyear||(a.inst_dt&&+a.inst_dt>0?new Date(+a.inst_dt).getFullYear():'')||'';
  const depth=num(a.depth_qty)||(num(a.up_mh_rim)&&num(a.up_mh_invert)?a.up_mh_rim-a.up_mh_invert:null);
  return {sz,big,mat:String(mat),yr:String(yr||''),depth,name:a.NAME||a.fac_name||a.channel_name||a.trunk_name||a.FacilityNa||'',owner:a.OwnedBy||a.Ownership||a.MAINTAINED_BY||'',dwg:a.DWGNO||a.drawing_no||a.drawing||''}}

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
        a._who='LA County';
        if(g.paths)g.paths.forEach(p=>{if(p.length>1)out.lines.push({k,pts:p.map(q=>[+q[0],+q[1]]),a,src:'laco'})});
        else if(isFinite(g.x)&&isFinite(g.y))out.pts.push({k,ll:[+g.x,+g.y],src:'laco',a})});if(out.lines.some(q=>q.src==='laco')||out.pts.some(q=>q.src==='laco'))out.src.laco='LA County'})().catch(e=>out.notes.push('LA County storm drain / sewer: '+(e.message||e))));
  REG.filter(r=>lat>r.box[0]&&lat<r.box[2]&&lon>r.box[1]&&lon<r.box[3]).forEach(r=>r.layers.forEach(([url,k,who])=>jobs.push((async()=>{
      const u=`${url}/query?geometry=${box.join(',')}&geometryType=esriGeometryEnvelope&inSR=4326&outSR=4326&spatialRel=esriSpatialRelIntersects&outFields=*&returnGeometry=true&resultRecordCount=1000&f=json`;
      const res=await fetch(u);if(!res.ok)throw new Error(res.status);const j=await res.json();if(j.error)throw new Error(j.error.message||'error');
      (j.features||[]).forEach(f=>{const a={},g=f.geometry||{};Object.entries(f.attributes||{}).forEach(([n,v])=>{const s=String(v==null?'':v).trim();if(s&&!/^(null|not coded|unknown)$/i.test(s))a[n]=s});a._who=who;
        if(g.paths)g.paths.forEach(p=>{if(p.length>1)out.lines.push({k,pts:p.map(q=>[+q[0],+q[1]]),a,src:r.src})});
        else if(isFinite(g.x)&&isFinite(g.y))out.pts.push({k,ll:[+g.x,+g.y],src:r.src,a})});
      if((j.features||[]).length)out.src[r.src]=r.name})().catch(e=>out.notes.push(`${who}: ${e.message||e}`)))));
  await Promise.all(jobs);return out}

// ---------- map ----------
const PC={hyd:'#e0312b',hydrant:'#e0312b',manhole:'#9aa4ab',catch:'#36c6ff',valve:'#3d7bff',jbox:'#ff8a1e',cb:'#36c6ff',mh:'#c9d3db',smh:'#b07a3c'};
const LC={drain:'#2b8be6',lat:'#7fc4ff',sew:'#b07a3c',water:'#3d7bff'};
const size=a=>norm(a||{}).sz;
function draw(C){const map=C.map,D=S.data;if(!map||!window.atlas||!D)return;const L=S.L;
  if(!L.src){L.src=new atlas.source.DataSource();map.sources.add(L.src);
    L.layers=[new atlas.layer.LineLayer(L.src,null,{filter:['==',['geometry-type'],'LineString'],strokeColor:['get','c'],strokeWidth:['get','w'],strokeDashArray:['case',['get','sew'],['literal',[3,2]],['literal',[1,0]]]}),
      new atlas.layer.SymbolLayer(L.src,null,{filter:['all',['==',['geometry-type'],'LineString'],['has','lab']],placement:'line',minZoom:16.5,iconOptions:{image:'none'},textOptions:{textField:['get','lab'],color:'#cfe8ff',haloColor:'#000',haloWidth:1.5,size:10}}),
      new atlas.layer.BubbleLayer(L.src,null,{filter:['==',['geometry-type'],'Point'],radius:['interpolate',['linear'],['zoom'],15,3,19,6],color:['get','c'],strokeColor:['case',['get','photo'],'#ffffff','#000000'],strokeWidth:1.5,minZoom:14.5})];
    map.layers.add(L.layers,map.layers.getLayerById&&map.layers.getLayerById('siteReachFill')?'siteReachFill':undefined)}
  const F=(g,p)=>new atlas.data.Feature(g,p);L.src.clear();
  L.src.add([...D.lines.map(l=>F(new atlas.data.LineString(l.pts),{c:LC[l.k]||'#cfd8dc',w:l.k==='drain'?(norm(l.a).big>=48?5:3.5):l.k==='sew'||l.k==='water'?3:2,sew:l.k==='sew',lab:[l.k==='sew'?'sewer':l.k==='water'?'water main':l.k==='lat'?'SD lateral':'storm drain',size(l.a)].filter(Boolean).join(' ')})),
    ...D.pts.map(p=>F(new atlas.data.Point(p.ll),{c:PC[p.k]||'#cfd8dc',photo:p.src==='photo'}))]);vis(C.tab==='terrain'&&S.on)}
function vis(on){(S.L.layers||[]).forEach(l=>{try{l.setOptions({visible:!!on})}catch(e){}})}
X.layers=(on,C)=>{if(on&&S.data&&C&&C.map&&!S.L.src)draw(C);vis(on&&S.on)};

// ---------- panel ----------
function summary(C,D,reach){const R=reach+20;
  const photo=Object.values(MLYV).map(([k,name,col,means])=>{const p=D.pts.filter(q=>q.k===k).map(q=>({q,d:dist(C,q.ll)})).sort((a,b)=>a.d-b.d);return {k,name,col,means,n:p.length,near:p[0]}}).filter(o=>o.n);
  const lines=D.lines.map(l=>({l,n:norm(l.a),...lineDist(C,l.pts)})).sort((a,b)=>a.d-b.d);
  const pts=D.pts.filter(p=>p.src!=='photo').map(p=>({p,n:norm(p.a||{}),d:dist(C,p.ll)})).sort((a,b)=>a.d-b.d);
  const big=lines.filter(o=>o.l.k==='drain'&&o.n.big>=48&&o.d<=300);
  const inside=D.pts.filter(p=>dist(C,p.ll)<=R).length+lines.filter(o=>o.d<=R).length;
  return {photo,lines,pts,big,inside,R}}
// compact underground-utility summary for one location (Bid Pipeline Map precompute)
X.scan=async(lat,lon,reach=150)=>{const C={lat,lon},D=await load(C),s=summary(C,D,reach),r={};
  const near=k=>{const o=s.lines.find(x=>x.l.k===k);return o?[Math.round(o.d),o.n.sz||'',o.n.mat||'',o.l.a._who||'']:null};
  r.sd=near('drain');r.sew=near('sew');r.wat=near('water');
  if(s.big.length){const o=s.big[0];r.big=[Math.round(o.d),o.n.sz||'',o.n.mat||'',o.n.dwg||'']}
  const cnt={};D.pts.forEach(p=>{cnt[p.k]=(cnt[p.k]||0)+1});r.n=cnt;r.in=s.inside;r.src=Object.values(D.src).filter(v=>typeof v==='string');
  if(D.notes.length)r.err=D.notes.join(' · ').slice(0,200);return r};
const KN={drain:'Storm drain',lat:'Storm drain lateral',sew:'Sewer main',water:'Water main',cb:'Storm drain structure / catch basin',mh:'Storm drain manhole',smh:'Sewer manhole',hyd:'Fire hydrant'};
X.section=C=>{const side=$('side');if(!side)return;let el=$('utSec');if(!el){el=document.createElement('div');el.id='utSec';const civ=$('cvSec'),notes=side.querySelectorAll(':scope > .note'),last=notes[notes.length-1];side.insertBefore(el,civ||last||null)}
  if(!S.data){el.innerHTML='<h4>Underground utilities</h4><div class="dim" style="font-size:12px">Checking street photos and public utility maps…</div>';
    if(!S.busy)S.busy=load(C).then(d=>{S.data=d;draw(C);if(C.tab==='terrain')X.section(C)},e=>{S.data={pts:[],lines:[],notes:[String(e.message||e)],src:{}};if(C.tab==='terrain')X.section(C)});return}
  const D=S.data,reach=+(C.LS.get('reach')||C.P.r||150),s=summary(C,D,reach),fmt=d=>`${Math.round(d)} ft`,rows=[];
  // nearest mapped line of each kind, with what the agency records about it
  ['drain','lat','sew','water'].forEach(k=>{const o=s.lines.find(x=>x.l.k===k);if(!o)return;const n=o.n,cnt=new Set(s.lines.filter(x=>x.l.k===k&&x.d<=1000).map(x=>x.l)).size;
    rows.push([`${KN[k]} (${o.l.a._who||''})`,[n.name,n.sz,n.mat,n.yr&&'built '+n.yr].filter(Boolean).map(esc).join(' · ')||'no details on record',`nearest ${fmt(o.d)} ${dir(C,o.at)} of the pin${cnt>1?` · ${cnt} segments within 1,000 ft`:''}`])});
  ['cb','mh','smh','hyd'].forEach(k=>{const a=s.pts.filter(x=>x.p.k===k);if(!a.length)return;const dep=a.filter(x=>x.n.depth).slice(0,3).map(x=>x.n.depth.toFixed(1)+' ft');
    rows.push([`${KN[k]} (${a[0].p.a._who||''})`,`${a.length} within 1,000 ft${dep.length?` · depths ${dep.join(', ')} (nearest)`:''}`,`nearest ${fmt(a[0].d)} ${dir(C,a[0].p.ll)} of the pin`])});
  s.photo.forEach(o=>rows.push([`${o.name} (street photos)`,`${o.n} spotted · means ${o.means}`,`nearest ${fmt(o.near.d)} ${dir(C,o.near.q.ll)} of the pin`]));
  const asks=[];
  if(s.big.length){const o=s.big[0];asks.push(`Large storm drain (${[o.n.sz,o.n.mat].filter(Boolean).join(' ')}) ${Math.round(o.d)} ft from the pin. Check for an easement, footing setbacks or deepened footings near it, and shoring next to it.${o.n.dwg?' Drawing '+o.n.dwg+'.':''}`)}
  if(s.inside)asks.push(`${s.inside} mapped or photographed utility feature${s.inside>1?'s':''} inside the ${reach} ft reach + 20 ft ring: keep crane outriggers and pump-truck pads off manholes, vaults and catch basins.`);
  if(s.photo.find(o=>o.k==='hydrant')||s.pts.find(x=>x.p.k==='hyd')||s.lines.find(x=>x.l.k==='water'))asks.push('Hydrants and water mains in the street are where the new domestic service and fire line will tie in.');
  const dwgs=s.lines.map(o=>o.n.dwg).filter((v,i,a)=>v&&a.indexOf(v)===i).slice(0,5);
  const srcs=Object.values(D.src).filter(v=>typeof v==='string');
  el.innerHTML=`<h4>Underground utilities</h4>
    <div class="dim" style="font-size:12px">From public maps and street photos, no civil set needed.${srcs.length?` Public pipe maps found here: ${esc(srcs.join(', '))}.`:' No public pipe map covers this spot, so this is street photos only.'}</div>
    ${rows.length?`<div class="kv" style="grid-template-columns:auto minmax(0,1fr);gap:6px 10px;margin-top:6px">${rows.map(([k,v,d])=>`<span class="dim">${esc(k)}</span><div>${v}<div class="dim" style="font-size:11px">${esc(d)}</div></div>`).join('')}</div>`:'<div style="margin-top:6px">Nothing found within 1,000 ft. That can mean no street-photo coverage here, not no utilities.</div>'}
    <label class="ck" style="margin-top:6px"><input type="checkbox" id="utOn" ${S.on?'checked':''}> Show on the map</label>
    <div class="dim" style="font-size:11px;margin-top:4px">Map: blue lines storm drains (thick = 48" and up), light blue laterals, dark blue water mains, brown dashed sewers; dots red hydrant, gray manhole, blue catch basin / valve, brown sewer manhole, orange pull box. White ring = from street photos.</div>
    ${asks.length?`<ul style="margin:6px 0 0;padding-left:18px;font-size:12px">${asks.map(a=>`<li style="margin:4px 0">${esc(a)}</li>`).join('')}</ul>`:''}
    ${dwgs.length?`<div class="dim" style="font-size:11px;margin-top:4px">Agency drawing numbers for these lines: ${dwgs.map(esc).join(', ')}.</div>`:''}
    <div class="dim" style="font-size:11px;margin-top:6px">Gas, power and telecom lines, and water mains outside the City of San Diego, are not on public maps. Request the utilities' own maps (for example SoCalGas, SCE or SDG&amp;E, the water district) and call 811 before digging. Public maps can be years out of date.${D.notes.length?' '+esc(D.notes.join(' · ')):''}</div>`;
  const on=$('utOn');if(on)on.onchange=()=>{S.on=on.checked;vis(C.tab==='terrain'&&S.on)}};
})();
