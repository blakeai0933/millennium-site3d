// Millennium Site Viewer: utility poles and overhead lines, cross-checked for the crane safety review.
// The Bid Pipeline Map sends the poles and lines it knows about (OpenStreetMap, the OCFA pole list, SCE circuits,
// Mapillary) in the link. This file makes that picture more trustworthy:
//   1. folds together the same pole reported by two sources,
//   2. asks Mapillary live for the poles its computer vision has spotted in street photos near the site,
//      which confirms mapped poles and adds ones no map has,
//   3. gives each pole a position allowance: tighter when two independent sources agree,
//   4. infers likely spans between poles that no mapped line reaches, and marks unconfirmed circuits
//      that have poles standing along them as likely overhead,
//   5. fetches the street photos a pole was spotted in, with the pole's outline in each photo,
//   6. measures poles and wires in the USGS LiDAR point cloud (lidar.js). Within its radius LiDAR is the best evidence:
//      a pole it measured takes the measured position, height and wire levels; a pole another source reported that LiDAR
//      shows standing without wires (a street light or signal) or does not show at all is kept but marked unconfirmed,
//      drawn small and grey, and left out of the conflict count; guessed spans are dropped where LiDAR looked.
// Pole rows keep the bid map's layout [dx, dy, kind, number, kV, transformer, owner, circuit, source] in metres
// from the site pin, plus one object at [9]: {src:[sources], al:allowance m, ys:last seen ms, fid:Mapillary id, live}.
(()=>{
const FT=3.28084,RAD=Math.PI/180;
const MERGE=8;      // m: two sources closer than this are the same pole
const SERVED=6;     // m: a pole this close to a mapped line is on that line
const SPAN=[10,75]; // m: shortest and longest span worth inferring between two poles (about 30 to 250 ft)
const AL1=4.5,AL2=3,AL3=6; // m: position allowance for one mapped source (15 ft), two sources that agree (10 ft), street photos alone (20 ft:
                            // repeat sightings of one pole are commonly 3 to 7 m apart)
const AREA=300;     // m: how far from the pin live poles are kept
const S=window.SVPOLES={state:'idle',note:'',spans:[],live:null,lidar:null};
const TRUST=false; // LiDAR may add and sharpen poles, but until it is verified against street photos it never removes or demotes one
const ALL=.6; // m: allowance for a pole measured in LiDAR (2 ft)
let P=null,lat=0,lon=0,tok='',done=null;
const r5=v=>Math.round(v*2)/2;
const toXY=(lo,la)=>[(lo-lon)*111320*Math.cos(lat*RAD),(la-lat)*111320];
const toLL=(x,y)=>[lon+x/111320/Math.cos(lat*RAD),lat+y/111320];
const emit=()=>{try{window.dispatchEvent(new Event('svpoles'))}catch(e){}};
const getJson=async url=>{const r=await fetch(url);if(!r.ok)throw new Error(`Mapillary answered ${r.status}`);const j=await r.json();if(j&&j.error)throw new Error(j.error.message||'Mapillary reported an error');return j};
const segDist=(px,py,ax,ay,bx,by)=>{const L=(bx-ax)**2+(by-ay)**2,t=L?Math.max(0,Math.min(1,((px-ax)*(bx-ax)+(py-ay)*(by-ay))/L)):0;return Math.hypot(px-ax-t*(bx-ax),py-ay-t*(by-ay))};
const ptsDist=(x,y,pts)=>{let m=1e9;for(let i=0;i<pts.length-1;i++)m=Math.min(m,segDist(x,y,pts[i][0],pts[i][1],pts[i+1][0],pts[i+1][1]));return m};
// distance from a point to the nearest mapped line that could be overhead (underground ones never count)
const lineDist=(x,y)=>{let m=1e9;for(const l of P.pw.l)if(l[2]!=='u')m=Math.min(m,ptsDist(x,y,l[0]));return m};
const norm=a=>{const m=a[9]&&typeof a[9]==='object'?a[9]:{src:[a[8]||'']};return [+a[0]||0,+a[1]||0,a[2]==='t'?'t':'p',a[3]||'',+a[4]||0,a[5]?1:0,a[6]||'',a[7]||'',a[8]||'',m]};

// the same pole from two different sources becomes one pole that both confirm; the mapped position is kept
function dedupe(rows){const out=[];
  rows.slice().sort((a,b)=>(a[8]==='y')-(b[8]==='y')).forEach(a=>{const s=a[8];
    const hit=a[2]==='p'?out.filter(o=>o[2]==='p'&&!o[9].src.includes(s)).map(o=>[o,Math.hypot(o[0]-a[0],o[1]-a[1])]).filter(x=>x[1]<=MERGE).sort((x,y)=>x[1]-y[1])[0]:null;
    if(hit){const o=hit[0];o[9].src.push(s);for(const i of [3,4,5,6,7])if(!o[i]&&a[i])o[i]=a[i]}else out.push(a)});
  return out}

// likely spans: a pole no mapped line reaches is joined to its nearest pole, and to a second one on its other side
function infer(){const LR=TRUST&&S.lidar?S.lidar.R-6:0;const ps=P.pw.p.map((a,i)=>({i,x:a[0],y:a[1],k:a[2],w:a[9].weak})).filter(p=>p.k==='p'&&!p.w&&Math.hypot(p.x,p.y)<=260&&Math.hypot(p.x,p.y)>LR);
  const seen=new Set(),out=[];
  ps.filter(p=>lineDist(p.x,p.y)>SERVED).forEach(p=>{
    const nb=ps.filter(q=>q!==p).map(q=>({q,d:Math.hypot(q.x-p.x,q.y-p.y),a:Math.atan2(q.y-p.y,q.x-p.x)})).filter(o=>o.d>=SPAN[0]&&o.d<=SPAN[1]).sort((a,b)=>a.d-b.d);
    if(!nb.length)return;
    const other=nb.slice(1).find(o=>{let d=Math.abs(o.a-nb[0].a);if(d>Math.PI)d=2*Math.PI-d;return d>=100*RAD});
    [nb[0],other].filter(Boolean).forEach(o=>{const key=Math.min(p.i,o.q.i)+'-'+Math.max(p.i,o.q.i);if(seen.has(key))return;seen.add(key);
      if(lineDist((p.x+o.q.x)/2,(p.y+o.q.y)/2)<=SERVED)return; // a mapped line already runs there
      out.push([[p.x,p.y],[o.q.x,o.q.y]])})});
  return out}

function refresh(){const pw=P.pw;
  pw.p.forEach(a=>{const s=a[9].src;a[9].al=s.includes('L')?ALL:s.length>1?AL2:s[0]==='y'?AL3:AL1});
  // a circuit whose overhead/underground status is unknown, with two or more poles standing along it, is likely overhead
  pw.l.forEach(l=>{if(l[2]==='q')l[3]=pw.p.filter(a=>a[2]==='p'&&!a[9].weak&&ptsDist(a[0],a[1],l[0])<=SERVED).length>=2?1:0});
  S.spans=infer()}

// fold the live Mapillary poles into the list. Mapillary often reports the same pole more than once (one per drive past it),
// a few metres apart; those are averaged into one pole, which also steadies its position.
function merge(feats){const touched=new Set();
  feats.forEach(f=>{const g=(f.geometry||{}).coordinates||[];if(!isFinite(+g[0])||!isFinite(+g[1])||!/^\d+$/.test(String(f.id)))return;
    const [x,y]=toXY(+g[0],+g[1]);if(Math.hypot(x,y)>AREA)return;
    const ys=Date.parse(f.last_seen_at)||0,fid=String(f.id);
    const im=((f.images||{}).data||[]).map(i=>String(i.id)).filter(id=>/^\d+$/.test(id)).slice(0,12);
    const hit=P.pw.p.filter(o=>o[2]==='p').map(o=>[o,Math.hypot(o[0]-x,o[1]-y)]).filter(h=>h[1]<=MERGE).sort((a,b)=>a[1]-b[1])[0];
    if(!hit){const o=[x,y,'p','',0,0,'','','y',{src:['y'],fid,ys,im,nd:1}];P.pw.p.push(o);touched.add(o);return}
    const o=hit[0],m=o[9],photosOnly=m.src.length===1&&m.src[0]==='y';touched.add(o);
    if(m.fid){ // another sighting of a pole already matched: a mapped pole keeps its mapped position, a photo-only pole moves to the average
      if(photosOnly){m.nd=(m.nd||1)+1;o[0]+=(x-o[0])/m.nd;o[1]+=(y-o[1])/m.nd}
      m.im=[...new Set([...(m.im||[]),...im])].slice(0,12);m.ys=Math.max(m.ys||0,ys);return}
    if(photosOnly){o[0]=x;o[1]=y} // the bid map's older copy of this same detection: take the fresh position
    else if(!m.src.includes('y'))m.src.push('y');
    Object.assign(m,{fid,ys,im,nd:1})});
  P.pw.p.forEach(o=>{o[0]=r5(o[0]);o[1]=r5(o[1])});
  const t=[...touched];S.live={found:t.length,mapped:t.filter(o=>o[9].src.length>1).length,photoOnly:t.filter(o=>o[9].src.length===1).length}}

// fold the LiDAR measurement in
function fuse(res){if((res.den||0)<8){S.lidar=null;S.lidarNote=`the public LiDAR here (${new Date(res.src.to).getUTCFullYear()}, about ${res.den||0} points per square metre) is too sparse to measure wires`;return}
  const R=res.R-6,U=res.poles.filter(q=>q.util),O=res.poles.filter(q=>!q.util),used=new Set(),drop={light:0,gone:0,hid:0};
  P.pw.p=P.pw.p.filter(o=>!(o[9].src.length===1&&o[9].src[0]==='L'));
  P.pw.p.forEach(o=>{const m=o[9];delete m.weak;delete m.hid;m.src=m.src.filter(s=>s!=='L');if(o[2]!=='p'||Math.hypot(o[0],o[1])>R)return;
    const hit=U.map(q=>[q,Math.hypot(q.x-o[0],q.y-o[1])]).filter(h=>h[1]<=9&&!used.has(h[0])).sort((a,b)=>a[1]-b[1])[0];
    if(hit){const q=hit[0];used.add(q);o[0]=q.x;o[1]=q.y;m.src.push('L');Object.assign(m,{top:q.top,lv:q.lv,gz:q.g,dir:q.dir});return}
    if(!TRUST)return;
    const lamp=O.map(q=>[q,Math.hypot(q.x-o[0],q.y-o[1])]).filter(h=>h[1]<=7).sort((a,b)=>a[1]-b[1])[0];
    if(!lamp&&SVLIDAR.blindAt(res,o[0],o[1])){m.hid=1;drop.hid++;return}
    if(lamp){m.weak='light';m.top=lamp[0].top;m.gz=lamp[0].g;o[0]=lamp[0].x;o[1]=lamp[0].y;drop.light++}else{m.weak='gone';drop.gone++}});
  U.filter(q=>!used.has(q)).forEach(q=>P.pw.p.push([q.x,q.y,'p','',0,0,'','','L',{src:['L'],top:q.top,lv:q.lv,gz:q.g,dir:q.dir}]));
  P.pw.l=P.pw.l.filter(l=>l[2]!=='L');
  res.wires.forEach(w=>P.pw.l.push([w.pts.map(q=>[q[0],q[1]]),0,'L',0,{h:w.h,z:w.pts.map(q=>q[2])}]));
  // lower levels: where two measured poles joined by a measured wire both carry hardware at the same height, a span at that level
  // runs between them even when trees hid it from the survey. Drawn in 3D only, as "level on both poles".
  const LP=P.pw.p.filter(o=>o[9].src.includes('L')&&o[9].lv),near=(x,y)=>res.wires.some(w=>w.pts.some(q=>(q[0]-x)**2+(q[1]-y)**2<=9));
  for(let i=0;i<LP.length;i++)for(let j=i+1;j<LP.length;j++){const a=LP[i],b=LP[j],d=Math.hypot(a[0]-b[0],a[1]-b[1]);if(d<15||d>80)continue;
    let ok=0,n=0;for(let t=.1;t<1;t+=.1){n++;if(near(a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])))ok++}if(ok<.6*n)continue;
    if(LP.some(c=>c!==a&&c!==b&&Math.hypot(c[0]-a[0],c[1]-a[1])<d&&Math.hypot(c[0]-b[0],c[1]-b[1])<d&&segDist(c[0],c[1],a[0],a[1],b[0],b[1])<3))continue; // another pole stands between them
    const top=Math.max(...res.wires.map(w=>w.h).filter(h=>Math.abs(h-a[9].lv[0])<1.2),0);
    a[9].lv.forEach(v=>{if(top&&Math.abs(v-top)<1)return;const u=b[9].lv.find(x=>Math.abs(x-v)<=.9);if(u==null)return;const za=(a[9].gz||0)+v,zb=(b[9].gz||0)+u;
      P.pw.l.push([[[a[0],a[1]],[(a[0]+b[0])/2,(a[1]+b[1])/2],[b[0],b[1]]],0,'L',0,{h:(v+u)/2,z:[za,(za+zb)/2-Math.min(.6,d/60),zb],est:1}])})}
  S.lidar={R:res.R,from:res.src.from,to:res.src.to,poles:U.length,wires:res.wires.length,drop}}
S.init=(p,token)=>{P=p;lat=+p.lat;lon=+p.lon;tok=token||'';const pw=P.pw=P.pw||{};pw.l=Array.isArray(pw.l)?pw.l:[];pw.p=dedupe((Array.isArray(pw.p)?pw.p:[]).map(norm));refresh();return S};

// ask Mapillary once per page for the poles it has spotted around the site
const lidar=async()=>{if(!window.SVLIDAR)return;try{const res=await SVLIDAR.load(lat,lon,120);if(res){fuse(res);refresh()}else S.lidarNote=SVLIDAR.note||''}catch(e){S.lidarNote=String(e.message||e)}emit()};
S.load=()=>done||(done=(async()=>{const L=lidar();
  if(!tok){S.state='off';S.note='The street-photo pole check needs the Mapillary token (MAPILLARY_TOKEN in the site settings).';emit();await L;return}
  S.state='loading';emit();
  try{const key=`site3d-mly-${lat.toFixed(5)},${lon.toFixed(5)}`;let feats=null;
    try{feats=JSON.parse(sessionStorage.getItem(key))}catch(e){}
    if(!Array.isArray(feats)){const d=0.0029,dx=d/Math.cos(lat*RAD);
      const j=await getJson('https://graph.mapillary.com/map_features?'+new URLSearchParams({access_token:tok,fields:'id,object_value,geometry,last_seen_at,images',
        bbox:[lon-dx,lat-d,lon+dx,lat+d].map(v=>v.toFixed(6)).join(','),object_values:'object--support--utility-pole',limit:'1000'}));
      feats=(j.data||[]).map(f=>({id:f.id,geometry:f.geometry,last_seen_at:f.last_seen_at,images:{data:((f.images||{}).data||[]).slice(0,12).map(i=>({id:i.id}))}}));
      try{sessionStorage.setItem(key,JSON.stringify(feats))}catch(e){}}
    merge(feats);refresh();S.state='ok';S.note=''}
  catch(e){S.state='err';S.note='The street-photo pole check could not load ('+(e.message||e)+'). Poles shown are the mapped ones only.'}
  emit();await L;if(window.SVLIDAR&&SVLIDAR.res){fuse(SVLIDAR.res);refresh();emit()}})());

// what sits inside, or within its allowance of, the reach + 20 ft clearance
S.summary=reach=>{const C=(reach+20)/FT;
  const all=P.pw.p.map((a,i)=>{const d=Math.hypot(a[0],a[1]);return {i,a,d,dft:Math.round(d*FT),inside:d<=C,edge:d>C&&d-a[9].al<=C}}),poles=all.filter(p=>!p.a[9].weak);
  const lines=P.pw.l.filter(l=>l[2]!=='u'&&!(l[4]&&l[4].est)).map(l=>({q:l[2]==='q',L:l[2]==='L',h:(l[4]||{}).h,likely:!!l[3],kv:l[1]||0,near:ptsDist(0,0,l[0])})).filter(l=>l.near<=C);
  return {C,weak:all.filter(p=>p.a[9].weak&&p.dft<=300),inW:lines.filter(l=>l.L),inP:poles.filter(p=>p.inside),edgeP:poles.filter(p=>p.edge),inL:lines.filter(l=>!l.q&&!l.L),inQ:lines.filter(l=>l.q),
    inS:S.spans.filter(s=>segDist(0,0,s[0][0],s[0][1],s[1][0],s[1][1])<=C),
    review:poles.filter(p=>p.dft<=300||p.edge).sort((a,b)=>a.d-b.d)}};
S.ll=a=>toLL(a[0],a[1]);

// Mapillary stores a detection's outline as a tiny base64 vector tile; this reads the rings out of it as 0..1 fractions of the photo
S.decode=b64=>{try{const bin=atob(b64),u=Uint8Array.from(bin,c=>c.charCodeAt(0));let pos=0,extent=4096;const rings=[];
    const vint=()=>{let v=0,s=1,b;do{if(pos>=u.length)throw 0;b=u[pos++];v+=(b&127)*s;s*=128}while(b&128);return v};
    const walk=(end,fn)=>{while(pos<end){const k=vint(),tag=Math.floor(k/8),wt=k&7;
      if(wt===0)fn(tag,vint(),null);else if(wt===2){const n=vint(),st=pos;fn(tag,null,[st,st+n]);pos=st+n}else if(wt===5)pos+=4;else if(wt===1)pos+=8;else throw 0}};
    walk(u.length,(tag,v,layer)=>{if(tag!==3||!layer)return;const feats=[];pos=layer[0];
      walk(layer[1],(t,val,r)=>{if(t===5&&val!=null)extent=val||4096;else if(t===2&&r)feats.push(r)});
      feats.forEach(f=>{pos=f[0];walk(f[1],(t,val,r)=>{if(t!==4||!r)return;pos=r[0];let x=0,y=0,ring=null;
        while(pos<r[1]){const c=vint(),cmd=c&7,n=c>>>3;if(cmd===7)continue;if(cmd!==1&&cmd!==2)throw 0;
          for(let i=0;i<n;i++){const dx=vint(),dy=vint();x+=(dx>>>1)^-(dx&1);y+=(dy>>>1)^-(dy&1);if(cmd===1){ring=[];rings.push(ring)}ring.push([x,y])}}})})});
    return rings.filter(r=>r.length>=3).map(r=>r.map(([x,y])=>[x/extent,y/extent]))}catch(e){return []}};

// the street photos a pole was spotted in, best view first, each with the pole's outline
S.photos=async a=>{const m=a[9]||{};if(m.pics)return m.pics;if(!tok||!m.fid)return [];
  let det=[];try{det=((await getJson(`https://graph.mapillary.com/${encodeURIComponent(m.fid)}/detections?`+new URLSearchParams({access_token:tok,fields:'image,geometry,value'}))).data||[])
      .map(d=>({id:String((d.image||{}).id||''),poly:S.decode(d.geometry||'')})).filter(d=>/^\d+$/.test(d.id))}catch(e){}
  const ids=[...new Set([...det.map(d=>d.id),...(m.im||[])])].slice(0,10);if(!ids.length)return [];
  const j=await getJson('https://graph.mapillary.com/images?'+new URLSearchParams({access_token:tok,image_ids:ids.join(','),fields:'id,captured_at,compass_angle,computed_geometry,geometry,thumb_256_url,thumb_1024_url'}));
  const https=u=>typeof u==='string'&&/^https:\/\//i.test(u)?u:'';
  const tall=p=>p.length?Math.max(...p.map(r=>Math.max(...r.map(q=>q[1]))-Math.min(...r.map(q=>q[1])))):0;
  m.pics=(j.data||[]).map(p=>{const g=(p.computed_geometry||p.geometry||{}).coordinates||[],d=det.find(x=>x.id===String(p.id));
      return {id:String(p.id),t:+p.captured_at||0,la:+g[1],lo:+g[0],ang:+p.compass_angle,sm:https(p.thumb_256_url),lg:https(p.thumb_1024_url),poly:d?d.poly:[]}})
    .filter(p=>p.lg&&isFinite(p.la)&&isFinite(p.lo)).sort((x,y)=>tall(y.poly)-tall(x.poly)||y.t-x.t).slice(0,8);
  return m.pics};
})();
