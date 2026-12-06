// Millennium Site Viewer extras, all from free public feeds:
//   Street tab          Google Street View and Mapillary photos at the site
//   Weather tab         live rain radar, National Weather Service 7-day wind and rain outlook, active wildfires
//   Traffic tab         Caltrans highway cameras near the site
//   Satellite tab       Sentinel-2 before-and-after photos
// tools.js calls SVX.layers(tab, C) when a map tab opens and SVX.tab(tab, C) once that tab's panel is on screen.
// Every feed fails on its own: a feed that is down shows a short note in its section and leaves the rest of the tab working.
(()=>{
const $=id=>document.getElementById(id);
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const FT=3.28084,RAD=Math.PI/180;
const https=u=>typeof u==='string'&&/^https:\/\//i.test(u)?u:'';
const miles=(la1,lo1,la2,lo2)=>{const a=Math.sin((la2-la1)*RAD/2)**2+Math.cos(la1*RAD)*Math.cos(la2*RAD)*Math.sin((lo2-lo1)*RAD/2)**2;return 3958.8*2*Math.asin(Math.sqrt(a))};
const bearing=(la1,lo1,la2,lo2)=>{const y=Math.sin((lo2-lo1)*RAD)*Math.cos(la2*RAD),x=Math.cos(la1*RAD)*Math.sin(la2*RAD)-Math.sin(la1*RAD)*Math.cos(la2*RAD)*Math.cos((lo2-lo1)*RAD);return (Math.atan2(y,x)/RAD+360)%360};
const compass=b=>['N','NE','E','SE','S','SW','W','NW'][Math.round(b/45)%8];
const dist=mi=>mi<0.19?`${Math.round(mi*5280/10)*10} ft`:`${mi<10?mi.toFixed(1):Math.round(mi)} mi`;
const getJson=async(url,init)=>{const r=await fetch(url,init);if(!r.ok)throw new Error(`${new URL(url).hostname} answered ${r.status}`);return r.json()};
const ags=async url=>{const j=await getJson(url);if(j&&j.error)throw new Error(j.error.message||'the service reported an error');return j};
const clock=()=>new Date().toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
// case-insensitive read of the first field that exists, because public services rename fields
const pick=(o,...names)=>{if(!o)return null;const k=Object.keys(o);for(const n of names){const f=k.find(x=>x.toLowerCase()===n.toLowerCase());if(f&&o[f]!=null&&o[f]!=='')return o[f]}return null};
const section=(id,html)=>{let el=$(id);if(!el){el=document.createElement('div');el.id=id;$('side').appendChild(el)}el.innerHTML=html;return el};
const X=window.SVX={};
const L={}; // map layers this file added
const vis=(k,on)=>{(Array.isArray(L[k])?L[k]:[L[k]]).forEach(l=>{try{l&&l.setOptions({visible:!!on})}catch(e){}})};
const BELOW='siteReachFill'; // tools.js layer id: extras draw under the site rings, poles and pin

// called when any Azure map tab opens: show only the layers that belong to it
X.layers=t=>{vis('radar',t==='wx'&&X.radarOn!==false);vis('fire',t==='wx');vis('cams',t==='traffic');vis('s2',t==='sat'&&!!X.s2Show);
  const lg=$('xLegend');if(lg)lg.hidden=t!=='wx'};
// called once the tab's own panel is on screen
X.tab=(t,C)=>{if(t==='wx')weather(C);else if(t==='traffic')cameras(C);else if(t==='sat')sentinel(C)};

// ================= Weather tab: radar, 7-day outlook, wildfires =================
const RADAR='https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913/{z}/{x}/{y}.png';
const WFIGS='https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/WFIGS_Interagency_Perimeters_Current/FeatureServer/0/query';
const VIIRS='https://services9.arcgis.com/RHVPKKiFTONKtxq3/arcgis/rest/services/Satellite_VIIRS_Thermal_Hotspots_and_Fire_Activity/FeatureServer/0/query';
const FIRE_MI=60;
function weather(C){const {map,lat,lon}=C;
  section('xWx',`<h4>Rain radar</h4><label class="ck"><input type="checkbox" id="xRadar" ${X.radarOn===false?'':'checked'}> Show live radar on the map</label>
    <div class="dim" style="font-size:12px;margin-top:4px">National Weather Service radar, refreshed about every 5 minutes. Green is light rain, yellow moderate, red heavy.</div>
    <h4>7-day wind and rain outlook</h4><div id="xWk"><div class="dim">Loading the National Weather Service forecast…</div></div>
    <h4>Wildfires within ${FIRE_MI} miles</h4><div id="xFire"><div class="dim">Checking active fires…</div></div>`);
  if(map&&window.atlas){
    if(!L.radar){L.radar=new atlas.layer.TileLayer({tileUrl:RADAR+'?t='+Math.floor(Date.now()/3e5),tileSize:256,opacity:0.7,maxSourceZoom:10},'xRadar');map.layers.add(L.radar,'labels')}
    else L.radar.setOptions({tileUrl:RADAR+'?t='+Math.floor(Date.now()/3e5)});
    vis('radar',X.radarOn!==false);
    map.setCamera({center:[lon,lat],zoom:8.2,type:'ease',duration:600});
    if(!$('xLegend')){const lg=document.createElement('div');lg.className='legend';lg.id='xLegend';lg.innerHTML='Radar: <i style="background:#3ccf4e"></i>light<i style="background:#f4e04d"></i>moderate<i style="background:#e0312b"></i>heavy &nbsp; Fire: <i style="background:#ff7a1a"></i>perimeter<i style="background:#ff2d2d;width:6px;height:6px;border-radius:50%"></i>heat in last 7 days';$('am').appendChild(lg)}
    $('xLegend').hidden=false}
  $('xRadar').onchange=e=>{X.radarOn=e.target.checked;vis('radar',X.radarOn)};
  outlook(C);fires(C)}

// National Weather Service gridded forecast: daily peak gust, peak wind and rain for the next week
const NWS={};
async function outlook(C){const {lat,lon}=C,out=()=>$('xWk');
  try{const key=lat.toFixed(4)+','+lon.toFixed(4);
    if(!NWS[key]||Date.now()-NWS[key].at>18e5){const pt=await getJson('https://api.weather.gov/points/'+key,{headers:{Accept:'application/geo+json'}});
      const g=await getJson(pt.properties.forecastGridData,{headers:{Accept:'application/geo+json'}});NWS[key]={at:Date.now(),tz:pt.properties.timeZone,g:g.properties}}
    const {tz,g}=NWS[key];if(!out())return;
    const dayKey=new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'}),dayLab=new Intl.DateTimeFormat([],{timeZone:tz,weekday:'short',month:'numeric',day:'numeric'});
    const days=new Map();const day=d=>{const k=dayKey.format(d);if(!days.has(k))days.set(k,{lab:dayLab.format(d),gust:null,wind:null,pop:null,qpf:0});return days.get(k)};
    const kmh=u=>/km_h/.test(u||'')?0.621371:/m_s/.test(u||'')?2.23694:/kn|kt/.test(u||'')?1.15078:1;
    const each=(layer,fn)=>{if(!layer||!layer.values)return;const k=kmh(layer.uom);
      layer.values.forEach(v=>{if(v.value==null)return;const [start,dur]=String(v.validTime).split('/');const m=/P(?:(\d+)D)?(?:T(?:(\d+)H)?)?/.exec(dur||'PT1H')||[];
        const hrs=Math.max(1,(+m[1]||0)*24+(+m[2]||0)),t0=Date.parse(start);if(!isFinite(t0))return;
        for(let h=0;h<hrs;h++)fn(day(new Date(t0+h*36e5)),v.value,k,hrs)})};
    each(g.windGust,(d,v,k)=>{d.gust=Math.max(d.gust||0,v*k)});
    each(g.windSpeed,(d,v,k)=>{d.wind=Math.max(d.wind||0,v*k)});
    each(g.probabilityOfPrecipitation,(d,v)=>{d.pop=Math.max(d.pop||0,v)});
    each(g.quantitativePrecipitation,(d,v,k,hrs)=>{d.qpf+=v/25.4/hrs});
    const today=dayKey.format(new Date());
    const rows=[...days.entries()].filter(([k,d])=>k>=today&&(d.gust!=null||d.wind!=null)).sort((a,b)=>a[0]<b[0]?-1:1).slice(0,7).map(([,d])=>d);
    if(!rows.length)throw new Error('The forecast came back empty.');
    const worst=Math.max(...rows.map(d=>d.gust||d.wind||0)),wet=rows.filter(d=>(d.pop||0)>=50);
    out().innerHTML=`<div class="row">${worst>=30?'<span class="flag red">High wind</span>':worst>=20?'<span class="flag amb">Windy</span>':'<span class="flag">Wind OK</span>'} Highest gust this week ${Math.round(worst)} mph${wet.length?` · <span class="flag amb">Rain</span>${wet.map(d=>esc(d.lab.split(',')[0])).join(', ')}`:''}</div>
      <div style="overflow-x:auto"><table><thead><tr><th>Day</th><th>Gust</th><th>Wind</th><th>Rain</th><th>Amount</th></tr></thead><tbody>${rows.map(d=>{const gu=Math.round(d.gust||0);
        return `<tr class="${gu>=30?'high':gu>=20?'gust':''}"><td>${esc(d.lab)}</td><td>${d.gust!=null?gu+' mph':'–'}</td><td>${d.wind!=null?Math.round(d.wind)+' mph':'–'}</td><td>${d.pop!=null?Math.round(d.pop)+'%':'–'}</td><td>${d.qpf>=0.01?d.qpf.toFixed(2)+' in':'–'}</td></tr>`}).join('')}</tbody></table></div>
      <div class="note">Daily peaks from the National Weather Service forecast for this spot. Same colors as above: 20 mph and up amber, 30 mph and up red.</div>`}
  catch(e){if(out())out().innerHTML=`<div class="dim">The National Weather Service forecast is not answering right now (${esc(e.message||e)}). The 24-hour table above still works.</div>`}}

// NIFC active fire perimeters and NASA satellite heat detections around the site
const inRing=(pt,ring)=>{let c=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const [xi,yi]=ring[i],[xj,yj]=ring[j];if((yi>pt[1])!==(yj>pt[1])&&pt[0]<(xj-xi)*(pt[1]-yi)/(yj-yi)+xi)c=!c}return c};
async function fires(C){const {map,lat,lon}=C,out=()=>$('xFire');
  const d=FIRE_MI/69,dx=d/Math.cos(lat*RAD),box=[lon-dx,lat-d,lon+dx,lat+d].map(v=>v.toFixed(4)).join(',');
  const q=extra=>'?'+new URLSearchParams({where:'1=1',geometry:box,geometryType:'esriGeometryEnvelope',inSR:'4326',spatialRel:'esriSpatialRelIntersects',outFields:'*',outSR:'4326',f:'geojson',...extra});
  const [per,hot]=await Promise.all([ags(WFIGS+q({geometryPrecision:'4',maxAllowableOffset:'0.0005'})).catch(e=>({err:e})),ags(VIIRS+q({resultRecordCount:'2000'})).catch(e=>({err:e}))]);
  if(!out())return;
  const list=[];
  ((per&&per.features)||[]).forEach(f=>{const g=f.geometry;if(!g)return;const polys=g.type==='Polygon'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates:[];let best=1e9,bb=0,inside=false;
    polys.forEach(p=>{if(p[0]&&inRing([lon,lat],p[0]))inside=true;(p[0]||[]).forEach(([x,y])=>{const m=miles(lat,lon,y,x);if(m<best){best=m;bb=bearing(lat,lon,y,x)}})});
    if(inside)best=0;if(best>FIRE_MI)return;const p=f.properties||{};
    list.push({mi:best,dir:compass(bb),name:pick(p,'poly_IncidentName','attr_IncidentName','IncidentName')||'Unnamed fire',acres:+pick(p,'poly_GISAcres','attr_IncidentSize','GISAcres')||null,
      pct:pick(p,'attr_PercentContained','PercentContained'),rx:/RX/i.test(pick(p,'attr_IncidentTypeCategory','IncidentTypeCategory')||''),found:pick(p,'attr_FireDiscoveryDateTime','FireDiscoveryDateTime')})});
  list.sort((a,b)=>a.mi-b.mi);
  const pts=((hot&&hot.features)||[]).filter(f=>f.geometry&&f.geometry.type==='Point');
  const near=pts.filter(f=>miles(lat,lon,f.geometry.coordinates[1],f.geometry.coordinates[0])<=25).length;
  if(map&&window.atlas){try{
    if(!L.fireSrc){L.fireSrc=new atlas.source.DataSource('xFireSrc');L.hotSrc=new atlas.source.DataSource('xHotSrc');map.sources.add([L.fireSrc,L.hotSrc]);
      L.fire=[new atlas.layer.PolygonLayer(L.fireSrc,'xFireFill',{fillColor:'#ff7a1a',fillOpacity:0.3}),new atlas.layer.LineLayer(L.fireSrc,'xFireLine',{strokeColor:'#ff7a1a',strokeWidth:2}),
        new atlas.layer.BubbleLayer(L.hotSrc,'xHot',{radius:3.5,color:'#ff2d2d',strokeColor:'#ffffff',strokeWidth:0.6,opacity:0.85})];
      const before=map.layers.getLayerById&&map.layers.getLayerById(BELOW)?BELOW:undefined;L.fire.forEach(l=>map.layers.add(l,before))}
    L.fireSrc.clear();L.hotSrc.clear();
    if(per&&per.features&&per.features.length)L.fireSrc.add(per);
    if(pts.length)L.hotSrc.add({type:'FeatureCollection',features:pts.map(f=>({type:'Feature',geometry:f.geometry,properties:{}}))});
    vis('fire',C.tab==='wx')}catch(e){console.warn('fire layers',e)}}
  if(per.err&&hot.err){out().innerHTML=`<div class="dim">The wildfire feeds are not answering right now (${esc(per.err.message||per.err)}).</div>`;return}
  const day=t=>{const n=+t;return isFinite(n)&&n>0?new Date(n).toLocaleDateString([],{month:'short',day:'numeric'}):''};
  const top=list[0];
  out().innerHTML=`<div class="row">${per.err?'<span class="flag amb">Unknown</span>Fire perimeters are not answering right now.':!top?`<span class="flag">Clear</span>No active fire perimeters within ${FIRE_MI} miles.`
      :`<span class="flag ${top.mi<=15?'red':'amb'}">${top.mi<=15?'Fire nearby':'Fire in the area'}</span>${list.length} active perimeter${list.length>1?'s':''}, nearest ${top.mi===0?'covers the site':dist(top.mi)+' '+top.dir}.`}</div>
    ${list.slice(0,8).map(f=>`<div class="kv" style="margin:8px 0"><span>${esc(f.name)}${f.rx?' (prescribed burn)':''}</span><b>${f.mi===0?'At the site':dist(f.mi)+' '+f.dir}</b>
      <span class="dim">${f.acres?Math.round(f.acres).toLocaleString()+' acres':'Size not reported'}${f.pct!=null?` · ${Math.round(+f.pct)}% contained`:''}${day(f.found)?` · started ${day(f.found)}`:''}</span><b></b></div>`).join('')}
    <div class="row">${hot.err?'<span class="dim">Satellite heat detections are not answering right now.</span>':near?`<span class="flag amb">Heat</span>${near} satellite heat detection${near>1?'s':''} within 25 miles in the last 7 days.`:'<span class="dim">No satellite heat detections within 25 miles in the last 7 days.</span>'}</div>
    <div class="note">Perimeters come from the National Interagency Fire Center and can lag a fast-moving fire by hours. Heat detections are NASA satellite passes and also pick up flares and other industrial heat. For evacuations and road closures, follow Cal Fire and the county. Checked ${clock()}.</div>`}

// ================= Traffic tab: Caltrans cameras =================
const CCTV='https://gisdata.dot.ca.gov/arcgis/rest/services/CHhighway/CCTV/FeatureServer/0/query';
const CAM_MI=5;let CAMS=null,camSel=0;
async function cameras(C){const {map,lat,lon}=C;
  const box=section('xCam',`<h4>Caltrans cameras within ${CAM_MI} miles</h4><div id="xCamOut"><div class="dim">Finding cameras…</div></div>`);
  $('side').appendChild(box); // keep the cameras under the incident list
  const out=()=>$('xCamOut');
  try{if(!CAMS){const d=CAM_MI/69,dx=d/Math.cos(lat*RAD);
      const j=await ags(CCTV+'?'+new URLSearchParams({where:'1=1',geometry:[lon-dx,lat-d,lon+dx,lat+d].map(v=>v.toFixed(4)).join(','),geometryType:'esriGeometryEnvelope',inSR:'4326',spatialRel:'esriSpatialRelIntersects',outFields:'*',outSR:'4326',f:'geojson'}));
      CAMS=(j.features||[]).map(f=>{const p=f.properties||{},g=f.geometry&&f.geometry.coordinates;const la=g?+g[1]:+pick(p,'latitude'),lo=g?+g[0]:+pick(p,'longitude');
          return {la,lo,name:pick(p,'locationName')||pick(p,'nearbyPlace')||'Camera',route:pick(p,'route')||'',dir:pick(p,'direction')||'',on:!/^(false|no|0)$/i.test(String(pick(p,'inService')??'true')),
            img:https(pick(p,'currentImageURL')),video:https(pick(p,'streamingVideoURL')),mi:miles(lat,lon,la,lo),brg:compass(bearing(lat,lon,la,lo))}})
        .filter(c=>isFinite(c.la)&&isFinite(c.lo)&&c.on&&c.img&&c.mi<=CAM_MI).sort((a,b)=>a.mi-b.mi).slice(0,14)}
    if(!out())return;
    if(!CAMS.length){out().innerHTML=`<div class="dim">No working Caltrans cameras within ${CAM_MI} miles. Caltrans only has cameras on freeways and state highways.</div>`;return}
    if(map&&window.atlas){try{if(!L.camSrc){L.camSrc=new atlas.source.DataSource('xCamSrc');map.sources.add(L.camSrc);
          L.cams=new atlas.layer.BubbleLayer(L.camSrc,'xCams',{radius:['case',['get','sel'],9,6],color:['case',['get','sel'],'#f2b01e','#19b5c9'],strokeColor:'#ffffff',strokeWidth:2});map.layers.add(L.cams);
          map.events.add('click',L.cams,e=>{const s=e.shapes&&e.shapes[0];if(!s)return;const pr=s.getProperties?s.getProperties():s.properties;if(pr&&pr.i!=null){camSel=+pr.i;drawCams(C)}})}
        vis('cams',C.tab==='traffic')}catch(e){console.warn('camera layer',e)}}
    drawCams(C)}
  catch(e){if(out())out().innerHTML=`<div class="dim">The Caltrans camera list is not answering right now (${esc(e.message||e)}). <a href="https://quickmap.dot.ca.gov/" target="_blank" rel="noopener" style="color:#9fd0ff">Open Caltrans QuickMap ↗</a></div>`}}
function drawCams(C){const out=$('xCamOut');if(!out||!CAMS)return;const c=CAMS[camSel]||CAMS[0];
  if(L.camSrc){try{L.camSrc.clear();L.camSrc.add(CAMS.map((k,i)=>new atlas.data.Feature(new atlas.data.Point([k.lo,k.la]),{i,sel:k===c})))}catch(e){}}
  out.innerHTML=`<div class="xcam"><img id="xCamImg" alt="Caltrans camera: ${esc(c.name)}" src="${esc(c.img)}${c.img.includes('?')?'&':'?'}t=${Date.now()}"><div class="dim" id="xCamErr" hidden>This camera is not sending a picture right now.</div></div>
    <div class="kv"><span>${esc(c.name)}</span><b>${dist(c.mi)} ${c.brg}</b><span class="dim">${c.route?esc(c.route):'Caltrans'}${c.dir?` · looking ${esc(c.dir)}`:''} · loaded ${clock()}</span><b></b></div>
    <div class="row"><button class="btn" id="xCamRe" type="button">Refresh picture</button>${c.video?`<a class="btn" href="${esc(c.video)}" target="_blank" rel="noopener">Live video ↗</a>`:''}</div>
    <div class="sugg">${CAMS.map((k,i)=>`<button type="button" data-i="${i}" class="${k===c?'on':''}">${esc(k.name)}<span class="dim"> · ${dist(k.mi)} ${k.brg}</span></button>`).join('')}</div>
    <div class="note">Still pictures from Caltrans, usually a few minutes old. Cameras are on freeways and state highways only, so the last blocks into the site are not covered. Blue dots on the map are cameras.</div>`;
  $('xCamImg').onerror=()=>{$('xCamImg').hidden=true;$('xCamErr').hidden=false};
  $('xCamRe').onclick=()=>drawCams(C);
  out.querySelectorAll('.sugg button').forEach(b=>b.onclick=()=>{camSel=+b.dataset.i;drawCams(C);if(C.map)C.map.setCamera({center:[CAMS[camSel].lo,CAMS[camSel].la],zoom:14,type:'ease',duration:500})})}

// ================= Satellite tab: Sentinel-2 before and after =================
// Scenes are found through Element 84's free Earth Search catalog; the pixels are read straight from the
// public cloud-optimized GeoTIFFs with geotiff.js, which downloads only the small block around the site.
const STAC='https://earth-search.aws.element84.com/v1/search';
const GEOTIFF='https://cdn.jsdelivr.net/npm/geotiff@2.1.3/dist-browser/geotiff.js';
const HALF=450; // metres from the pin to the edge of the picture
// WGS84 <-> UTM, enough for reading a Sentinel-2 tile (each tile is stored in its own UTM zone)
const UTM=(()=>{const a=6378137,f=1/298.257223563,k0=0.9996,e2=f*(2-f),ep2=e2/(1-e2),e1=(1-Math.sqrt(1-e2))/(1+Math.sqrt(1-e2));
  const m0=1-e2/4-3*e2*e2/64-5*e2**3/256,l0=z=>((z-1)*6-177)*RAD;
  return {fwd(lat,lon,zone,south){const p=lat*RAD,s=Math.sin(p),c=Math.cos(p),t=Math.tan(p),N=a/Math.sqrt(1-e2*s*s),T=t*t,Cc=ep2*c*c,A=c*(lon*RAD-l0(zone));
      const M=a*(m0*p-(3*e2/8+3*e2*e2/32+45*e2**3/1024)*Math.sin(2*p)+(15*e2*e2/256+45*e2**3/1024)*Math.sin(4*p)-(35*e2**3/3072)*Math.sin(6*p));
      return [k0*N*(A+(1-T+Cc)*A**3/6+(5-18*T+T*T+72*Cc-58*ep2)*A**5/120)+5e5,k0*(M+N*t*(A*A/2+(5-T+9*Cc+4*Cc*Cc)*A**4/24+(61-58*T+T*T+600*Cc-330*ep2)*A**6/720))+(south?1e7:0)]},
    inv(x,y,zone,south){x-=5e5;if(south)y-=1e7;const mu=y/k0/(a*m0);
      const p1=mu+(3*e1/2-27*e1**3/32)*Math.sin(2*mu)+(21*e1*e1/16-55*e1**4/32)*Math.sin(4*mu)+(151*e1**3/96)*Math.sin(6*mu)+(1097*e1**4/512)*Math.sin(8*mu);
      const s=Math.sin(p1),c=Math.cos(p1),t=Math.tan(p1),N1=a/Math.sqrt(1-e2*s*s),T1=t*t,C1=ep2*c*c,R1=a*(1-e2)/Math.pow(1-e2*s*s,1.5),D=x/(N1*k0);
      const lat=p1-(N1*t/R1)*(D*D/2-(5+3*T1+10*C1-4*C1*C1-9*ep2)*D**4/24+(61+90*T1+298*C1+45*T1*T1-252*ep2-3*C1*C1)*D**6/720);
      const lon=l0(zone)+(D-(1+2*T1+C1)*D**3/6+(5-2*C1+28*T1-3*C1*C1+8*ep2+24*T1*T1)*D**5/120)/c;return [lon/RAD,lat/RAD]}}})();
X.UTM=UTM;
const S2={scenes:null,a:null,b:null,cache:{},busy:false,err:''};
const s2date=s=>new Date(s.t).toLocaleDateString([],{timeZone:'UTC',month:'short',day:'numeric',year:'numeric'});
async function s2search(C){const {lat,lon}=C,now=new Date(),iso=d=>d.toISOString().slice(0,19)+'Z',back=m=>{const d=new Date(now);d.setUTCMonth(d.getUTCMonth()-m);return d};
  const ask=(from,to)=>getJson(STAC,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({collections:['sentinel-2-l2a','sentinel-2-c1-l2a'],intersects:{type:'Point',coordinates:[lon,lat]},
    datetime:iso(from)+'/'+iso(to),query:{'eo:cloud_cover':{lt:30}},limit:200,fields:{include:['id','collection','properties.datetime','properties.eo:cloud_cover','assets.visual.href'],exclude:['links','geometry','bbox']}})});
  const pages=await Promise.all([ask(back(12),now),ask(back(30),back(12))].map(p=>p.catch(e=>({err:e}))));
  if(pages.every(p=>p.err))throw pages[0].err;
  const byDay=new Map();
  pages.forEach(p=>(p.features||[]).forEach(f=>{const pr=f.properties||{},href=https(f.assets&&f.assets.visual&&f.assets.visual.href),t=Date.parse(pr.datetime);if(!href||!isFinite(t))return;
    const k=new Date(t).toISOString().slice(0,10),s={id:f.id,t,cloud:+pr['eo:cloud_cover']||0,href,old:f.collection==='sentinel-2-l2a'},cur=byDay.get(k);
    if(!cur||(s.old&&!cur.old)||(s.old===cur.old&&s.cloud<cur.cloud))byDay.set(k,s)}));
  return [...byDay.values()].sort((x,y)=>y.t-x.t)}
async function s2read(s,C){if(S2.cache[s.id])return S2.cache[s.id];const {lat,lon}=C;
  await C.loadScript(GEOTIFF);
  const img=await (await GeoTIFF.fromUrl(s.href)).getImage();
  const epsg=+((img.getGeoKeys()||{}).ProjectedCSTypeGeoKey)||0;if(!(epsg>32600&&epsg<32761))throw new Error('unexpected map projection');
  const south=epsg>32700,zone=epsg%100,[x,y]=UTM.fwd(lat,lon,zone,south),[ox,oy]=img.getOrigin(),[rx,ry]=img.getResolution();
  const px=(x-ox)/rx,py=(y-oy)/ry,n=Math.round(HALF/Math.abs(rx));
  const x0=Math.max(0,Math.floor(px)-n),y0=Math.max(0,Math.floor(py)-n),x1=Math.min(img.getWidth(),Math.floor(px)+n),y1=Math.min(img.getHeight(),Math.floor(py)+n),w=x1-x0,h=y1-y0;
  if(w<20||h<20)throw new Error('this pass does not cover the site');
  const d=await img.readRasters({window:[x0,y0,x1,y1],interleave:true}),bands=Math.round(d.length/(w*h));if(bands<3)throw new Error('not a color picture');
  const cv=document.createElement('canvas');cv.width=w;cv.height=h;const ctx=cv.getContext('2d'),im=ctx.createImageData(w,h);let blank=0;
  for(let i=0,j=0;i<w*h;i++,j+=bands){const r=d[j],g=d[j+1],b=d[j+2];if(!r&&!g&&!b)blank++;im.data[i*4]=r;im.data[i*4+1]=g;im.data[i*4+2]=b;im.data[i*4+3]=255}
  if(blank>w*h*0.5)throw new Error('this pass does not cover the site');
  ctx.putImageData(im,0,0);
  const ll=(cx,cy)=>UTM.inv(ox+cx*rx,oy+cy*ry,zone,south);
  return S2.cache[s.id]={cv,pin:[px-x0,py-y0],mpp:Math.abs(rx),corners:[ll(x0,y0),ll(x1,y0),ll(x1,y1),ll(x0,y1)]}}
// scale a small satellite block up for the panel or the map, with the site pin and crane reach drawn on it
function s2paint(cv,pic,size,reachFt){cv.width=cv.height=size;const k=size/Math.max(pic.cv.width,pic.cv.height),c=cv.getContext('2d');c.imageSmoothingEnabled=true;c.imageSmoothingQuality='high';
  c.drawImage(pic.cv,0,0,pic.cv.width*k,pic.cv.height*k);
  if(reachFt){const [x,y]=[pic.pin[0]*k,pic.pin[1]*k];c.strokeStyle='#e0312b';c.lineWidth=2;c.beginPath();c.arc(x,y,Math.max(4,reachFt/FT/pic.mpp*k),0,7);c.stroke();c.fillStyle='#fff';c.beginPath();c.arc(x,y,2.5,0,7);c.fill()}}
function sentinel(C){const reach=+(C.LS.get('reach')||C.P.r||150);
  section('xS2',`<h4>Before and after (Sentinel-2)</h4>
    <div class="dim" style="font-size:12px">Free European satellite photos, a new pass about every 5 days. One pixel is 33 ft across, so this shows clearing, grading and big changes on the lot, not detail.</div>
    <div id="xS2Out">${S2.scenes?'':`<button class="btn wide" id="xS2Go" type="button">Find recent satellite photos</button>`}</div>`);
  const find=async()=>{$('xS2Out').innerHTML='<div class="dim" style="margin-top:8px">Searching the last 2½ years of passes…</div>';
    try{const found=await s2search(C);if(!found.length)throw new Error('no clear passes were found for this spot');
      S2.scenes=found;S2.b=found[0];const want=S2.b.t-365*864e5;S2.a=found.reduce((best,s)=>Math.abs(s.t-want)<Math.abs(best.t-want)?s:best,found[found.length-1]);
      if($('xS2Out'))s2panel(C,+(C.LS.get('reach')||C.P.r||150))}
    catch(e){S2.scenes=null;if(!$('xS2Out'))return;$('xS2Out').innerHTML=`<div class="alert">Satellite photos could not be found (${esc(e.message||e)}).</div><button class="btn wide" id="xS2Go" type="button">Try again</button>`;$('xS2Go').onclick=find}};
  const go=$('xS2Go');if(go)go.onclick=find;
  if(S2.scenes)s2panel(C,reach)}
function s2panel(C,reach){const out=$('xS2Out');if(!out)return;const opts=sel=>S2.scenes.map((s,i)=>`<option value="${i}" ${s===sel?'selected':''}>${esc(s2date(s))} · ${Math.round(s.cloud)}% cloud</option>`).join('');
  out.innerHTML=`<div class="fld" style="margin-top:8px"><label for="xS2A">Before</label><select id="xS2A">${opts(S2.a)}</select><label for="xS2B">After</label><select id="xS2B">${opts(S2.b)}</select></div>
    <div class="s2pair"><figure><canvas id="xS2ca" width="10" height="10"></canvas><figcaption id="xS2fa">Before</figcaption></figure><figure><canvas id="xS2cb" width="10" height="10"></canvas><figcaption id="xS2fb">After</figcaption></figure></div>
    <div class="lab" style="font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);margin:8px 0 4px">Show on the map</div>
    <div class="seg" id="xS2Show"><button type="button" data-s="a">Before</button><button type="button" data-s="b">After</button><button type="button" data-s="">Sharp photo</button></div>
    <div class="note">Red circle: ${reach} ft crane reach around the site pin. The cloud figure is for the whole 68-mile-wide pass, so a low number can still have a cloud over the site; pick another date if it looks white. "Sharp photo" is the regular Microsoft imagery, which is far more detailed but can be a year or more old.</div>`;
  const mark=()=>out.querySelectorAll('#xS2Show button').forEach(b=>b.classList.toggle('on',b.dataset.s===(X.s2Show||'')));
  const onMap=()=>{mark();const map=C.map,pic=X.s2Show&&S2.cache[(X.s2Show==='a'?S2.a:S2.b).id];
    if(!map||!window.atlas)return;
    try{if(!pic){vis('s2',false);return}
      const big=document.createElement('canvas');s2paint(big,pic,720,0);const o={url:big.toDataURL('image/jpeg',0.9),coordinates:pic.corners,opacity:1,visible:C.tab==='sat'};
      if(!L.s2){L.s2=new atlas.layer.ImageLayer(o,'xS2Img');const before=map.layers.getLayerById&&map.layers.getLayerById(BELOW)?BELOW:undefined;map.layers.add(L.s2,before)}else L.s2.setOptions(o);
      map.setCamera({center:[C.lon,C.lat],zoom:15.6,type:'ease',duration:500})}catch(e){console.warn('satellite overlay',e)}};
  const load=async which=>{const s=S2[which],cv=$('xS2c'+which),cap=$('xS2f'+which),label=which==='a'?'Before':'After';if(!cv)return;cap.textContent=`${label} · loading ${s2date(s)}…`;
    try{const pic=await s2read(s,C);if(S2[which]!==s||!$('xS2c'+which))return;s2paint($('xS2c'+which),pic,360,reach);$('xS2f'+which).textContent=`${label} · ${s2date(s)}`;if(X.s2Show===which)onMap()}
    catch(e){if(S2[which]===s&&$('xS2f'+which)){$('xS2f'+which).textContent=`${label} · ${s2date(s)} could not be read (${e.message||e}). Pick another date.`;const c=$('xS2c'+which).getContext('2d');c.clearRect(0,0,9999,9999)}}};
  $('xS2A').onchange=e=>{S2.a=S2.scenes[+e.target.value];load('a')};
  $('xS2B').onchange=e=>{S2.b=S2.scenes[+e.target.value];load('b')};
  out.querySelectorAll('#xS2Show button').forEach(b=>b.onclick=()=>{X.s2Show=b.dataset.s;onMap()});
  mark();load('a');load('b')}

// ================= Street tab =================
let ST=null;
// A pole picked on a map tab arrives as window.SVLOOK = {mode:'g'|'m', lat, lon, pole, label, back}:
// 'g' stands Street View next to the pole and faces it, 'm' shows the street photos Mapillary spotted it in, with its outline.
window.initStreet=async(P,C)=>{if(ST){ST.resize();ST.look();return}
  const lat=+P.lat,lon=+P.lon,view=$('stm'),side=$('stside'),msg=t=>{$('stmsg').hidden=!t;$('stmsg').innerHTML=t||''};
  const gKey=(()=>{let k=(window.SITE3D&&SITE3D.googleKey)||'';try{k=k||localStorage.getItem('site3d-key')||''}catch(e){}return k})(),mTok=(window.SITE3D&&SITE3D.mapillaryToken)||'';
  let src=gKey?'g':'m',pano=null,svc=null,gReady=null,mPics=null,mSel=0,look=null,pSel=0;
  side.innerHTML=`<h3>Street level</h3><div class="dim">Stand on the street at the site: check the gate, the truck's turn in, overhead lines and where a crane could set up.</div>
    <h4>Photos from</h4><div class="seg" id="stSrc"><button type="button" data-s="g">Google Street View</button><button type="button" data-s="m">Mapillary</button></div>
    <div id="stInfo" style="margin-top:10px"></div>
    <h4>Open in a new tab</h4><div class="sugg">
      <a class="lnk" target="_blank" rel="noopener" href="https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lon}">Google Maps Street View ↗</a>
      <a class="lnk" target="_blank" rel="noopener" href="https://www.mapillary.com/app/?lat=${lat}&lng=${lon}&z=18">Mapillary ↗</a>
      <a class="lnk" target="_blank" rel="noopener" href="https://kartaview.org/map/@${lat},${lon},18z">KartaView ↗</a>
      <a class="lnk" target="_blank" rel="noopener" href="https://api.panoramax.xyz/#focus=map&map=18/${lat}/${lon}">Panoramax ↗</a></div>
    <div class="note">Street photos can be months or years old; the date is shown for each one. Mapillary, KartaView and Panoramax are photos shared by drivers, so coverage is patchy but sometimes newer than Google.</div>`;
  const info=h=>{$('stInfo').innerHTML=h;const b=$('stBack');if(b)b.onclick=()=>C.show&&C.show(look&&look.back&&look.back!=='street'?look.back:'sat');
    const all=$('stAll');if(all)all.onclick=()=>{look=null;pickSrc(src)}};
  const from=(la,lo)=>`${dist(miles(lat,lon,la,lo))} ${compass(bearing(lat,lon,la,lo))} of the site pin`;
  const backBtn=()=>`<button class="btn wide" id="stBack" type="button">Back to the map</button>`;
  // tilt up enough to bring the top of a 40 ft pole into the wide opening view without losing its base
  const pitchTo=m=>Math.max(4,Math.min(22,Math.atan2(5,Math.max(3,m))/RAD));
  async function google_(){$('stg').hidden=false;$('stmap').hidden=true;if(ST)ST.resize();
    if(!gKey){msg('<b>Google key not set up yet</b><div class="dim" style="font-size:12px;margin-top:4px">Street View needs the Millennium Google Maps key (GOOGLE_MAPS_KEY in the site settings).</div>');info(look?backBtn():'');return}
    msg('Loading Street View…');
    const tell=d=>{if(src!=='g')return;const l=d.location.latLng,ym=String(d.imageDate||'').split('-'),when=ym[0]?new Date(+ym[0],(+ym[1]||1)-1,1).toLocaleDateString([],{month:ym[1]?'long':undefined,year:'numeric'}):'date not given';
      const toPole=look?miles(l.lat(),l.lng(),look.lat,look.lon):0;
      info(`<div class="kv"><span>Photo taken</span><b>${esc(when)}</b><span>Camera is</span><b>${esc(from(l.lat(),l.lng()))}</b>${look?`<span>Checking</span><b>${esc(look.label)}</b><span>It should be</span><b>${Math.round(toPole*5280)} ft ${compass(bearing(l.lat(),l.lng(),look.lat,look.lon))} of the camera</b>`:''}</div>
        ${look&&look.far?'<div class="alert">No Street View within 250 ft of this pole. This is the nearest view to the site instead.</div>':''}
        ${look?'<button class="btn wide pri" id="stPole" type="button">Face the pole</button>':''}<button class="btn wide" id="stFace" type="button">Face the site</button>${look?backBtn():''}
        ${look?'<div class="note">The pole\'s map position can be off by 10 to 20 ft, so look a little either side. If no pole stands there, the map entry is wrong or the pole has been removed since the photo.</div>':''}`);
      const f=$('stFace');if(f)f.onclick=()=>{const p=pano.getPosition();pano.setPov({heading:bearing(p.lat(),p.lng(),lat,lon),pitch:3})};
      const fp=$('stPole');if(fp)fp.onclick=()=>{const p=pano.getPosition();pano.setPov({heading:bearing(p.lat(),p.lng(),look.lat,look.lon),pitch:pitchTo(miles(p.lat(),p.lng(),look.lat,look.lon)*1609.34)})}};
    try{gReady=gReady||(async()=>{window.loadGoogleMapsJs(gKey);const sv=await google.maps.importLibrary('streetView');svc=new sv.StreetViewService();
        // open next to the pole when one was picked, otherwise at the site
        let r=null;if(look){try{r=await svc.getPanorama({location:{lat:look.lat,lng:look.lon},radius:80,preference:'nearest',sources:['outdoor']});look.done=true}catch(e){look.far=true;look.done=true}}
        r=r||await svc.getPanorama({location:{lat,lng:lon},radius:250,preference:'nearest',sources:['outdoor']});const loc=r.data.location,to=look&&!look.far?look:{lat,lon};
        pano=new sv.StreetViewPanorama($('stg'),{pano:loc.pano,pov:{heading:bearing(loc.latLng.lat(),loc.latLng.lng(),to.lat,to.lon),pitch:to===look?pitchTo(miles(loc.latLng.lat(),loc.latLng.lng(),to.lat,to.lon)*1609.34):3},zoom:0,addressControl:false,motionTracking:false,motionTrackingControl:false,fullscreenControl:true,showRoadLabels:true});
        window.SVPANO={pano};Promise.resolve(window.SVPANOMARK&&window.SVPANOMARK()).catch(()=>{});
        tell(r.data);let timer=0;pano.addListener('pano_changed',()=>{clearTimeout(timer);timer=setTimeout(()=>svc.getPanorama({pano:pano.getPano()}).then(x=>tell(x.data)).catch(()=>{}),400)});
        ST.tell=()=>svc.getPanorama({pano:pano.getPano()}).then(x=>tell(x.data)).catch(()=>{})})();
      await gReady;
      // a pole picked after Street View was already open: move the same panorama there (no second billed load)
      if(look&&!look.done){look.done=true;try{const r=await svc.getPanorama({location:{lat:look.lat,lng:look.lon},radius:80,preference:'nearest',sources:['outdoor']}),l=r.data.location.latLng;
          pano.setPano(r.data.location.pano);pano.setPov({heading:bearing(l.lat(),l.lng(),look.lat,look.lon),pitch:pitchTo(miles(l.lat(),l.lng(),look.lat,look.lon)*1609.34)});look.far=false}catch(e){look.far=true}}
      msg('');if(ST.tell)ST.tell()}
    catch(e){gReady=null;const none=/ZERO_RESULTS/.test(String(e&&(e.code||e.message||e)));
      msg(none?'<b>No Street View within 800 ft of the site pin.</b><div class="dim" style="font-size:12px;margin-top:4px">Try Mapillary, or open one of the links.</div>':'Street View could not start: '+esc(e.message||e));info(look?backBtn():'')}}
  // lay the outline over the photo exactly where the picture sits inside its frame
  const fit=()=>{const box=$('stmap'),im=box.querySelector('img'),sv=box.querySelector('svg');if(!im||!sv||!im.naturalWidth)return;
    const W=box.clientWidth,H=box.clientHeight,k=Math.min(W/im.naturalWidth,H/im.naturalHeight),w=im.naturalWidth*k,h=im.naturalHeight*k;
    Object.assign(sv.style,{left:(W-w)/2+'px',top:(H-h)/2+'px',width:w+'px',height:h+'px',display:'block'})};
  async function polePhotos_(){msg('Finding the street photos this pole was spotted in…');const t=look;
    try{const pics=await window.SVPOLES.photos(t.pole);if(look!==t||src!=='m')return;
      if(!pics.length){$('stmap').innerHTML='';msg('<b>No street photo is on file for this pole.</b><div class="dim" style="font-size:12px;margin-top:4px">Try Street View instead.</div>');info(`<button class="btn wide" id="stAll" type="button">Show all photos near the site</button>${backBtn()}`);return}
      msg('');const p=pics[pSel]||pics[0],when=p.t?new Date(p.t).toLocaleDateString([],{month:'short',day:'numeric',year:'numeric'}):'date not given';
      const N=v=>(Math.max(0,Math.min(1,v))*1000).toFixed(1),xs=p.poly.flat().map(q=>q[0]),ys=p.poly.flat().map(q=>q[1]);
      const shape=p.poly.length?`<svg viewBox="0 0 1000 1000" preserveAspectRatio="none" style="position:absolute;pointer-events:none;display:none" aria-hidden="true">
          <rect x="${N(Math.min(...xs)-0.03)}" y="${N(Math.min(...ys)-0.04)}" width="${N(Math.max(...xs)-Math.min(...xs)+0.06)}" height="${N(Math.max(...ys)-Math.min(...ys)+0.08)}" rx="8" fill="none" stroke="#ffd600" stroke-width="2" stroke-dasharray="6 5" vector-effect="non-scaling-stroke"/>
          ${p.poly.map(r=>`<polygon points="${r.map(q=>N(q[0])+','+N(q[1])).join(' ')}" fill="rgba(255,214,0,.25)" stroke="#ffd600" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`).join('')}</svg>`:'';
      $('stmap').innerHTML=`<img alt="Street photo taken ${esc(when)} with the utility pole outlined" src="${esc(p.lg)}">${shape}`;
      const im=$('stmap').querySelector('img');if(im.complete)fit();else im.onload=fit;
      const m=miles(p.la,p.lo,t.lat,t.lon);
      info(`<div class="kv"><span>Showing</span><b>${esc(t.label)}</b><span>Photo taken</span><b>${esc(when)}</b><span>Camera was</span><b>${Math.round(m*5280)} ft ${compass(bearing(t.lat,t.lon,p.la,p.lo))} of the pole</b></div>
        <div class="note" style="margin-top:6px">${p.poly.length?'The yellow outline is where Mapillary\'s software saw the pole in this photo; the dashed box helps you find it.':'This photo has no outline on file; the pole should be in view.'} The photo shows a pole stood here on that date. Its position on the map still carries about ±${Math.round((((t.pole||[])[9]||{}).al||4.5)*FT)} ft.</div>
        <a class="btn wide lnkbtn" target="_blank" rel="noopener" href="https://www.mapillary.com/app/?pKey=${encodeURIComponent(p.id)}&focus=photo">Move around in Mapillary ↗</a>
        <div class="thumbs">${pics.map((k,i)=>`<button type="button" data-i="${i}" class="${k===p?'on':''}">${k.sm?`<img alt="" loading="lazy" src="${esc(k.sm)}">`:''}<span>${k.t?new Date(k.t).toLocaleDateString([],{month:'short',year:'numeric'}):''}</span></button>`).join('')}</div>
        <button class="btn wide" id="stAll" type="button">Show all photos near the site</button>${backBtn()}`);
      $('stInfo').querySelectorAll('.thumbs button').forEach(b=>b.onclick=()=>{pSel=+b.dataset.i;polePhotos_()})}
    catch(e){msg('The pole photos could not load: '+esc(e.message||e));info(backBtn())}}
  async function mapillary_(){$('stg').hidden=true;$('stmap').hidden=false;
    if(!mTok){msg('<b>Mapillary is not set up yet</b><div class="dim" style="font-size:12px;margin-top:4px">It needs a free Mapillary token (MAPILLARY_TOKEN in the site settings). The Mapillary link on the right still works.</div>');info(look?backBtn():'');return}
    if(look&&look.mode==='m'&&window.SVPOLES)return polePhotos_();
    msg('Finding Mapillary photos…');
    try{if(!mPics){const d=0.0016,dx=d/Math.cos(lat*RAD);
        const j=await getJson('https://graph.mapillary.com/images?'+new URLSearchParams({access_token:mTok,fields:'id,captured_at,compass_angle,geometry,computed_geometry,thumb_256_url,thumb_1024_url',bbox:[lon-dx,lat-d,lon+dx,lat+d].map(v=>v.toFixed(6)).join(','),limit:'200'}));
        mPics=(j.data||[]).map(p=>{const g=(p.computed_geometry||p.geometry||{}).coordinates||[];return {id:String(p.id),t:+p.captured_at||0,la:+g[1],lo:+g[0],ang:+p.compass_angle,sm:https(p.thumb_256_url),lg:https(p.thumb_1024_url)}})
          .filter(p=>isFinite(p.la)&&isFinite(p.lo)&&p.lg).map(p=>({...p,mi:miles(lat,lon,p.la,p.lo)})).sort((a,b)=>b.t-a.t||a.mi-b.mi);
        // newest first, but keep at most 4 photos from any one day so one long drive doesn't fill the strip
        const perDay={};mPics=mPics.filter(p=>{const k=new Date(p.t).toISOString().slice(0,10);perDay[k]=(perDay[k]||0)+1;return perDay[k]<=4}).slice(0,24)}
      if(src!=='m')return;
      if(!mPics.length){msg('<b>No Mapillary photos within 600 ft of the site pin.</b>');info('');return}
      msg('');const p=mPics[mSel]||mPics[0],when=p.t?new Date(p.t).toLocaleDateString([],{month:'short',day:'numeric',year:'numeric'}):'date not given';
      $('stmap').innerHTML=`<img alt="Mapillary street photo taken ${esc(when)}" src="${esc(p.lg)}">`;
      info(`<div class="kv"><span>Photo taken</span><b>${esc(when)}</b><span>Camera is</span><b>${esc(from(p.la,p.lo))}</b>${isFinite(p.ang)?`<span>Looking</span><b>${compass(p.ang)}</b>`:''}</div>
        <a class="btn wide lnkbtn" target="_blank" rel="noopener" href="https://www.mapillary.com/app/?pKey=${encodeURIComponent(p.id)}&focus=photo">Move around in Mapillary ↗</a>
        <div class="thumbs">${mPics.map((k,i)=>`<button type="button" data-i="${i}" class="${k===p?'on':''}" title="${k.t?esc(new Date(k.t).toLocaleDateString()):''}">${k.sm?`<img alt="" loading="lazy" src="${esc(k.sm)}">`:''}<span>${k.t?new Date(k.t).toLocaleDateString([],{month:'short',year:'numeric'}):''}</span></button>`).join('')}</div>`);
      $('stInfo').querySelectorAll('.thumbs button').forEach(b=>b.onclick=()=>{mSel=+b.dataset.i;mapillary_()})}
    catch(e){msg('Mapillary photos could not load: '+esc(e.message||e));info('')}}
  const pickSrc=s=>{src=s;side.querySelectorAll('#stSrc button').forEach(b=>b.classList.toggle('on',b.dataset.s===s));if(s==='g')google_();else mapillary_()};
  side.querySelectorAll('#stSrc button').forEach(b=>b.onclick=()=>pickSrc(b.dataset.s));
  const take=()=>{const t=window.SVLOOK;window.SVLOOK=null;if(!t||!isFinite(+t.lat)||!isFinite(+t.lon))return false;look={...t,lat:+t.lat,lon:+t.lon,done:false,far:false};pSel=0;src=t.mode==='m'?'m':(gKey?'g':'m');return true};
  ST={resize(){try{if(pano&&window.google)google.maps.event.trigger(pano,'resize')}catch(e){}fit()},look(){if(take())pickSrc(src)}};
  window.addEventListener('resize',fit);
  take();pickSrc(src)};
})();
