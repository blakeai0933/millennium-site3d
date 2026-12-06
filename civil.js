// Millennium Site Viewer: civil model layer (civil.js), drawn on the Terrain tab.
// A civil model is a small JSON file Claude writes after reading a bid's civil set: georeferenced pads and grades,
// retaining and site walls, storm drain and other utilities with inverts, and site logistics (gates, guard shacks,
// alleys, overhead lines). It reaches the page only from the person's own computer (Open civil model) or inside the
// link's #hash (key "cv", deflate-raw + base64url), so no bid data is ever stored on this site.
// terrain.js calls SVC.section(C) at the end of its panel and SVC.layers(on) when the tab changes;
// window.SVT.ground(lon,lat) gives the ground model's elevation in feet (NaN outside it).
(()=>{
const $=id=>document.getElementById(id);
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const X=window.SVC={};
const S={model:null,err:'',src:'',L:{},show:{grades:true,utils:true,site:true,log:true}};
const ok=ll=>Array.isArray(ll)&&ll.length===2&&isFinite(+ll[0])&&isFinite(+ll[1])&&Math.abs(ll[0])<=180&&Math.abs(ll[1])<=90;
const line=a=>Array.isArray(a)?a.filter(ok).map(p=>[+p[0],+p[1]]):[];
const num=v=>v==null||v===''||!isFinite(+v)?null:+v;
const f1=v=>v==null||!isFinite(v)?'–':(Math.round(v*10)/10).toFixed(1);
const sgn=v=>v==null||!isFinite(v)?'':(v>=0?'+':'')+f1(v);

// ---------- loading ----------
async function inflate(b64){const s=b64.replace(/-/g,'+').replace(/_/g,'/'),bin=atob(s+'==='.slice((s.length+3)%4)),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);
  const ds=new DecompressionStream('deflate-raw');const txt=await new Response(new Blob([u]).stream().pipeThrough(ds)).text();return JSON.parse(txt)}
function clean(m){if(!m||typeof m!=='object'||m.v!==1)throw new Error('not a civil model (v1) file');
  const arr=k=>Array.isArray(m[k])?m[k]:[];
  return {...m,
    parcels:arr('parcels').map(p=>({...p,poly:line(p.poly)})).filter(p=>p.poly.length>2),
    grades:arr('grades').filter(g=>ok(g.ll)&&num(g.z)!=null).map(g=>({...g,z:+g.z})),
    pads:arr('pads').map(p=>({...p,z:num(p.z),poly:line(p.poly)})).filter(p=>p.poly.length>2),
    walls:arr('walls').map(w=>({...w,top:num(w.top),bottom:num(w.bottom),line:line(w.line)})).filter(w=>w.line.length>1),
    stairs:arr('stairs').filter(s=>ok(s.ll)),
    structures:arr('structures').filter(s=>ok(s.ll)).map(s=>({...s,grate:num(s.grate),inv:num(s.inv)})),
    utilities:arr('utilities').map(u=>({...u,line:line(u.line),inv:Array.isArray(u.inv)?u.inv.map(num):[]})).filter(u=>u.line.length>1),
    logistics:arr('logistics').filter(l=>ok(l.ll)),
    findings:arr('findings').filter(f=>typeof f==='string'),sources:arr('sources')}}
X.init=async P=>{if(!P||typeof P.cv!=='string'||!P.cv)return;try{S.model=clean(await inflate(P.cv));S.src='link'}catch(e){S.err='The civil model in this link could not be read ('+(e.message||e)+').'}};

// ---------- ground comparisons ----------
const ground=(lon,lat)=>window.SVT&&SVT.ground?SVT.ground(lon,lat):NaN;
function compare(m){const g=m.grades.map(p=>({p,dz:p.z-ground(...p.ll)})).filter(o=>isFinite(o.dz));
  const d=g.map(o=>o.dz).sort((a,b)=>a-b),med=d.length?d[Math.floor(d.length/2)]:null;
  return {g,med,n:d.length,cut:d.length?d[0]:null,fill:d.length?d[d.length-1]:null}}
function wallInfo(w){const gz=w.line.map(p=>ground(...p)).filter(isFinite),lo=gz.length?Math.min(...gz):null,hi=gz.length?Math.max(...gz):null;
  let len=0;for(let i=1;i<w.line.length;i++){const [a,b]=[w.line[i-1],w.line[i]],k=Math.cos(a[1]*Math.PI/180);len+=Math.hypot((b[0]-a[0])*k,b[1]-a[1])*111320*3.28084}
  const h=w.top!=null&&w.bottom!=null?w.top-w.bottom:w.top!=null&&lo!=null?w.top-lo:null;return {len,h,lo,hi}}

// top of a structure: its grate, else the nearest plan grade within 20 ft, else the ground model
const feet=(a,b)=>{const k=Math.cos(a[1]*Math.PI/180);return Math.hypot((b[0]-a[0])*k,b[1]-a[1])*111320*3.28084};
function topOf(m,s){if(s.grate!=null)return s.grate;let best=null,bd=20;m.grades.forEach(g=>{const d=feet(g.ll,s.ll);if(d<bd){bd=d;best=g.z}});return best!=null?best:ground(...s.ll)}
// ---------- map layers ----------
const COL={SD:'#36c6ff',TD:'#7fe3ff',SS:'#b07a3c',W:'#3d7bff',FW:'#ff5d5d',G:'#ffd400',E:'#ff8a1e',T:'#ff6fd8',OH:'#e0312b'};
const LOGC={gate:'#f2b01e',guard:'#f2b01e',building:'#c9d3db',alley:'#9fb0bf',ev:'#2e9e6a',staging:'#2e9e6a',fire:'#e0312b',note:'#9fb0bf'};
function draw(C){const map=C.map,m=S.model;if(!map||!window.atlas||!m)return;const L=S.L;
  if(!L.src){L.src=new atlas.source.DataSource();map.sources.add(L.src);
    const lab=(f,o,mz,pl)=>new atlas.layer.SymbolLayer(L.src,null,{filter:f,placement:pl||'point',minZoom:mz||0,iconOptions:{image:'none'},textOptions:{textField:['get','lab'],color:'#fff',haloColor:'#000',haloWidth:1.5,size:11,allowOverlap:false,...(o||{})}});
    L.layers=[
      new atlas.layer.PolygonLayer(L.src,'cvPad',{filter:['==',['get','k'],'pad'],fillColor:'rgba(242,176,30,0.28)'}),
      new atlas.layer.LineLayer(L.src,null,{filter:['==',['get','k'],'parcel'],strokeColor:'#ffffff',strokeWidth:1.6,strokeDashArray:[4,2]}),
      new atlas.layer.LineLayer(L.src,null,{filter:['==',['get','k'],'padedge'],strokeColor:'#f2b01e',strokeWidth:1.4}),
      new atlas.layer.LineLayer(L.src,null,{filter:['==',['get','k'],'wall'],strokeColor:'#ff8a1e',strokeWidth:5,lineCap:'round'}),
      new atlas.layer.LineLayer(L.src,null,{filter:['==',['get','k'],'util'],strokeColor:['get','c'],strokeWidth:['case',['get','ex'],2,3.2],strokeDashArray:['case',['get','ex'],['literal',[2,2]],['literal',[1,0]]]}),
      new atlas.layer.BubbleLayer(L.src,null,{filter:['==',['get','k'],'grade'],radius:['interpolate',['linear'],['zoom'],16,2,20,4.5],color:['get','c'],strokeColor:'#000',strokeWidth:1,minZoom:16.5}),
      new atlas.layer.BubbleLayer(L.src,null,{filter:['==',['get','k'],'struct'],radius:6,color:'#36c6ff',strokeColor:'#fff',strokeWidth:2}),
      new atlas.layer.BubbleLayer(L.src,null,{filter:['==',['get','k'],'stair'],radius:6,color:'#c9d3db',strokeColor:'#000',strokeWidth:1.5}),
      new atlas.layer.BubbleLayer(L.src,null,{filter:['==',['get','k'],'log'],radius:7,color:['get','c'],strokeColor:'#000',strokeWidth:1.5}),
      lab(['==',['get','k'],'grade'],{size:10,offset:[0,-1.1]},18.6),
      lab(['any',['==',['get','k'],'struct'],['==',['get','k'],'stair'],['==',['get','k'],'log']],{offset:[0,-1.6]},17),
      lab(['==',['get','k'],'walllab'],{color:'#ffcf99'},17),
      lab(['==',['get','k'],'utillab'],{color:'#bfefff',size:10},17.5,'line'),
      lab(['==',['get','k'],'padlab'],{color:'#ffe08a',size:12},16.5)];
    map.layers.add(L.layers,map.layers.getLayerById&&map.layers.getLayerById('siteReachFill')?'siteReachFill':undefined)}
  const F=(g,p)=>new atlas.data.Feature(g,p),fs=[];
  m.parcels.forEach(p=>fs.push(F(new atlas.data.LineString([...p.poly,p.poly[0]]),{k:'parcel'})));
  m.pads.forEach(p=>{fs.push(F(new atlas.data.Polygon([p.poly]),{k:'pad'}),F(new atlas.data.LineString(p.poly),{k:'padedge'}));
    const c=p.poly.reduce((a,q)=>[a[0]+q[0]/p.poly.length,a[1]+q[1]/p.poly.length],[0,0]);fs.push(F(new atlas.data.Point(c),{k:'padlab',lab:`${p.z!=null?p.z.toFixed(2):''}`}))});
  if(S.show.site)m.walls.forEach(w=>{const i=wallInfo(w);fs.push(F(new atlas.data.LineString(w.line),{k:'wall'}));const mid=w.line[Math.floor(w.line.length/2)];
    fs.push(F(new atlas.data.Point(mid),{k:'walllab',lab:i.h!=null?`wall ~${f1(i.h)} ft`:'wall'}))});
  if(S.show.site)m.stairs.forEach(s=>fs.push(F(new atlas.data.Point(s.ll),{k:'stair',lab:'stairs'})));
  if(S.show.utils){m.utilities.forEach(u=>{const ex=u.status!=='proposed';fs.push(F(new atlas.data.LineString(u.line),{k:'util',c:COL[u.kind]||'#cfd8dc',ex}));
      fs.push(F(new atlas.data.LineString(u.line),{k:'utillab',lab:`${u.status==='proposed'?'PR ':'EX '}${u.kind}${u.size?' '+u.size:''}`}))});
    m.structures.forEach(s=>{const top=topOf(m,s),dep=s.inv!=null&&isFinite(top)?top-s.inv:null;
      fs.push(F(new atlas.data.Point(s.ll),{k:'struct',lab:`${s.kind}${s.inv!=null?' INV '+s.inv.toFixed(2):''}${dep!=null?` · ${f1(dep)} ft deep`:''}`}))})}
  if(S.show.grades){const cmp=compare(m),byP=new Map(cmp.g.map(o=>[o.p,o.dz]));
    m.grades.forEach(g=>{const dz=byP.get(g);const c=dz==null?'#c9d3db':Math.abs(dz)<0.5?'#2e9e6a':dz>0?'#f2b01e':'#36c6ff';
      fs.push(F(new atlas.data.Point(g.ll),{k:'grade',c,lab:`${g.z.toFixed(2)} ${g.k||''}${dz!=null?` (${sgn(dz)})`:''}`}))})}
  if(S.show.log)m.logistics.forEach(l=>fs.push(F(new atlas.data.Point(l.ll),{k:'log',c:LOGC[l.kind]||'#c9d3db',lab:String(l.name||l.kind||'').slice(0,40)})));
  L.src.clear();L.src.add(fs);vis(C.tab==='terrain')}
function vis(on){(S.L.layers||[]).forEach(l=>{try{l.setOptions({visible:!!on})}catch(e){}})}
X.layers=(on,C)=>{if(on&&S.model&&C&&C.map&&!S.L.src)draw(C);vis(on)};
X.redraw=C=>{if(S.model)draw(C)};

// ---------- panel section ----------
X.section=C=>{const side=$('side');if(!side)return;let el=$('cvSec');if(!el){el=document.createElement('div');el.id='cvSec';const notes=side.querySelectorAll(':scope > .note'),last=notes[notes.length-1];if(last)side.insertBefore(el,last);else side.appendChild(el)}
  const m=S.model;
  const open=`<label class="btn" style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;margin-top:4px">${m?'Open another civil model':'Open civil model (.json)'}<input type="file" id="cvFile" accept=".json,application/json" hidden></label>`;
  if(!m){el.innerHTML=`<h4>Civil model</h4>${S.err?`<div class="alert">${esc(S.err)}</div>`:''}<div class="dim" style="font-size:12px">After Claude reads a bid's civil set, it saves a civil model file in the bid folder (for example <b>Z:\\ESTIMATING\\…\\Civil Model\\</b>). Open it here to see pads, walls, storm drain, utilities and site logistics on this map. The file stays on your computer.</div>${open}`;bind(C);return}
  const cmp=compare(m),walls=m.walls.map(w=>({w,i:wallInfo(w)}));
  const datum=cmp.med==null?'':Math.abs(cmp.med)<=1?`<span class="flag">Matches</span>Plan grades are within ${f1(Math.abs(cmp.med))} ft of the ground model on average.`:`<span class="flag amb">Check</span>Plan grades sit ${sgn(cmp.med)} ft from the ground model on average. Usual reasons: the site is on a raised slab, dock or courtyard among buildings (bare-earth LiDAR fills building footprints from the street grades around them), the ground changed since the LiDAR flight, or the plan uses another datum. Trust the plan's own existing grades there.`;
  const deep=m.structures.map(s=>{const top=topOf(m,s);return {s,dep:s.inv!=null&&isFinite(top)?top-s.inv:null}});
  const ut=m.utilities.reduce((a,u)=>{const k=(u.status==='proposed'?'Proposed ':'Existing ')+u.kind;a[k]=(a[k]||0)+1;return a},{});
  const lg=m.logistics.map((l,i)=>`<button type="button" data-ll="${l.ll.join(',')}">${esc(l.name||l.kind)}</button>`).join('');
  el.innerHTML=`<h4>Civil model</h4>
    <div style="font-size:12px"><b>${esc(m.name||'')}</b>${m.bid?` · bid ${esc(m.bid)}`:''}</div>
    <div class="dim" style="font-size:11px">${esc((m.sources||[]).map(s=>[s.id,s.sheet].filter(Boolean).join(' ')).join(' · '))}${m.read?` · read ${esc(m.read)}`:''}${S.src==='file'?' · opened from your computer':''}</div>
    ${m.datum?`<div class="dim" style="font-size:11px">${esc(m.datum)}</div>`:''}
    <div class="row" style="margin-top:6px">${[['grades','Grades'],['site','Walls & stairs'],['utils','Utilities'],['log','Logistics']].map(([k,t])=>`<label class="ck"><input type="checkbox" data-cv="${k}" ${S.show[k]?'checked':''}> ${t}</label>`).join('')}</div>
    ${cmp.n?`<div class="row" style="margin:4px 0">${datum}</div><div class="dim" style="font-size:12px">${cmp.n} spot grades compared: ${f1(cmp.cut)} to ${sgn(cmp.fill)} ft against the ground model. Dots: green within ½ ft, amber fill, blue cut.</div>`:''}
    ${m.pads.length?`<table style="margin-top:6px"><thead><tr><th>Pad</th><th>Elev</th><th>Ground model</th></tr></thead><tbody>${m.pads.map(p=>{const gz=p.poly.map(q=>ground(...q)).filter(isFinite);return `<tr><td style="white-space:normal">${esc(p.name)}</td><td>${p.z!=null?p.z.toFixed(2):'–'}</td><td>${gz.length?f1(Math.min(...gz))+'–'+f1(Math.max(...gz)):'–'}</td></tr>`}).join('')}</tbody></table>`:''}
    ${walls.length?`<table style="margin-top:6px"><thead><tr><th>Wall</th><th>Length</th><th>Height</th></tr></thead><tbody>${walls.map(({w,i})=>`<tr title="${esc(w.note||w.keynote||'')}"><td style="white-space:normal">${esc(w.name)}</td><td>${Math.round(i.len)} ft</td><td>${i.h!=null?'~'+f1(i.h)+' ft':'–'}</td></tr>`).join('')}</tbody></table>`:''}
    ${deep.length?`<table style="margin-top:6px"><thead><tr><th>Structure</th><th>Invert</th><th>Depth</th></tr></thead><tbody>${deep.map(({s,dep})=>`<tr><td>${esc(s.kind)}</td><td>${s.inv!=null?s.inv.toFixed(2):'–'}</td><td>${dep!=null?f1(dep)+' ft':'–'}</td></tr>`).join('')}</tbody></table>`:''}
    ${Object.keys(ut).length?`<div class="dim" style="font-size:12px;margin-top:6px">Utilities: ${Object.entries(ut).map(([k,v])=>`${v} ${k}`).join(' · ')}</div>`:''}
    ${lg?`<div class="dim" style="font-size:11px;margin-top:8px">SITE LOGISTICS (tap to zoom)</div><div class="sugg" id="cvLog">${lg}</div>`:''}
    ${m.findings.length?`<h4>Civil findings for the bid</h4><ul style="margin:4px 0 0;padding-left:18px;font-size:12px">${m.findings.map(f=>`<li style="margin:4px 0">${esc(f)}</li>`).join('')}</ul>`:''}
    <div class="dim" style="font-size:11px;margin-top:6px">Positions come from georeferencing the plan sheets to county parcel lines; labels can sit a few feet off their point. The stamped civil set governs.</div>${open}`;
  bind(C)};
function bind(C){const f=$('cvFile');if(f)f.onchange=async()=>{const file=f.files&&f.files[0];if(!file)return;
    try{S.model=clean(JSON.parse(await file.text()));S.src='file';S.err='';draw(C);const ll=(S.model.pads[0]||{}).poly||(S.model.parcels[0]||{}).poly;if(ll&&C.map)C.map.setCamera({bounds:atlas.data.BoundingBox.fromPositions(ll),padding:120,maxZoom:19,type:'ease',duration:600})}
    catch(e){S.model=null;S.err='That file is not a civil model ('+(e.message||e)+').'}X.section(C)};
  document.querySelectorAll('#cvSec [data-cv]').forEach(b=>b.onchange=()=>{S.show[b.dataset.cv]=b.checked;draw(C)});
  document.querySelectorAll('#cvLog button').forEach(b=>b.onclick=()=>{const [lo,la]=b.dataset.ll.split(',').map(Number);if(C.map)C.map.setCamera({center:[lo,la],zoom:19,type:'ease',duration:500})})}
})();
