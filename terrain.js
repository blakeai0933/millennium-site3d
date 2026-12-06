// Millennium Site Viewer: Terrain tab (terrain.js), all from free public data, no keys.
//   Ground model    AWS Terrain Tiles (USGS 3DEP elevation, about 4 m pixels) right away, then the live USGS 3DEP
//                   elevation service (sharper where LiDAR exists) when it answers. Slope colors or hillshade,
//                   contours, and a two-click ground profile, all worked out in the browser.
//   LiDAR date      USGS 3DEP index: which LiDAR flights cover the site and when they were flown.
//   Conditions      FEMA flood zone, California Geological Survey liquefaction / landslide / Alquist-Priolo fault
//                   zones, and NRCS soil survey (shrink-swell, depth to bedrock, water table).
// tools.js calls SVT.layers(tab, C) when any map tab opens and SVT.tab(C) once the Terrain panel is on screen.
// Everything here is a screen for the bid review, not a survey or a geotechnical report.
(()=>{
const $=id=>document.getElementById(id);
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const https=u=>typeof u==='string'&&/^https:\/\//i.test(u)?u:'';
const FT=3.28084,RAD=Math.PI/180,R=6378137;
const BELOW='siteReachFill'; // tools.js layer id: terrain draws under the site rings, poles and pin
const HALF=400;              // metres of ground from the pin to the edge of the terrain window
const CT_HALF=200;           // metres from the pin that get contours (about 650 ft)
const T={dem:null,src:null,shade:'slope',contours:true,ci:'auto',pmode:false,pts:[],busy:false,conds:null,lidar:null,up:null};
const L={};
const X=window.SVT={};

// ---------- Web Mercator helpers ----------
const mx=lon=>R*lon*RAD, my=lat=>R*Math.log(Math.tan(Math.PI/4+lat*RAD/2));
const ilon=x=>x/R/RAD, ilat=y=>(2*Math.atan(Math.exp(y/R))-Math.PI/2)/RAD;
// pixel (col,row) of the DEM grid, as fractions, to [lon,lat]; pixel centres are at +0.5
const p2ll=(d,c,r)=>[ilon(d.x0+(c+0.5)*d.res),ilat(d.y0-(r+0.5)*d.res)];
const ll2p=(d,lon,lat)=>[(mx(lon)-d.x0)/d.res-0.5,(d.y0-my(lat))/d.res-0.5];
const sample=(d,c,r)=>{if(c<0||r<0||c>d.w-1||r>d.h-1)return NaN;const c0=Math.min(d.w-2,Math.floor(c)),r0=Math.min(d.h-2,Math.floor(r)),fx=c-c0,fy=r-r0,z=d.z,w=d.w;
  return z[r0*w+c0]*(1-fx)*(1-fy)+z[r0*w+c0+1]*fx*(1-fy)+z[(r0+1)*w+c0]*(1-fx)*fy+z[(r0+1)*w+c0+1]*fx*fy};

// ---------- ground model 1: AWS Terrain Tiles (terrarium PNGs) ----------
const TILES='https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
async function demTiles(lat,lon){const z=15,n=2**z,tile=256,world=2*Math.PI*R,res=world/(tile*n); // mercator metres per pixel
  const k=Math.cos(lat*RAD),half=HALF/k; // mercator metres
  const X0=mx(lon)-half,X1=mx(lon)+half,Y0=my(lat)+half,Y1=my(lat)-half;
  const gx=X=>(X+world/2)/res, gy=Y=>(world/2-Y)/res; // global pixel
  const px0=Math.floor(gx(X0)),px1=Math.ceil(gx(X1)),py0=Math.floor(gy(Y0)),py1=Math.ceil(gy(Y1)),w=px1-px0,h=py1-py0;
  const cv=document.createElement('canvas');cv.width=w;cv.height=h;const ctx=cv.getContext('2d',{willReadFrequently:true});
  const jobs=[];for(let tx=Math.floor(px0/tile);tx<=Math.floor((px1-1)/tile);tx++)for(let ty=Math.floor(py0/tile);ty<=Math.floor((py1-1)/tile);ty++)
    jobs.push((async()=>{const r=await fetch(TILES.replace('{z}',z).replace('{x}',tx).replace('{y}',ty));if(!r.ok)throw new Error('elevation tile answered '+r.status);
      const bmp=await createImageBitmap(await r.blob(),{colorSpaceConversion:'none',premultiplyAlpha:'none'});ctx.drawImage(bmp,tx*tile-px0,ty*tile-py0)})());
  await Promise.all(jobs);
  const px=ctx.getImageData(0,0,w,h).data,zf=new Float32Array(w*h);
  for(let i=0;i<w*h;i++)zf[i]=((px[i*4]*256+px[i*4+1]+px[i*4+2]/256)-32768)*FT;
  return {w,h,z:zf,x0:px0*res-world/2,y0:world/2-py0*res,res,g:res*k*FT,src:'tiles'}}

// ---------- ground model 2: live USGS 3DEP elevation service ----------
const DEP='https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage';
const GEOTIFF='https://cdn.jsdelivr.net/npm/geotiff@2.1.3/dist-browser/geotiff.js';
async function dem3dep(C){await C.loadScript(GEOTIFF);const {lat,lon}=C,k=Math.cos(lat*RAD),g=2.5,n=Math.round(2*HALF/g),res=g/k,half=n*res/2;
  const X0=mx(lon)-half,Y0=my(lat)+half,X1=X0+n*res,Y1=Y0-n*res;
  const u=`${DEP}?bbox=${X0.toFixed(2)},${Y1.toFixed(2)},${X1.toFixed(2)},${Y0.toFixed(2)}&bboxSR=3857&imageSR=3857&size=${n},${n}&format=tiff&pixelType=F32&interpolation=RSP_BilinearInterpolation&f=image`;
  let last;for(let a=0;a<2;a++){const ac=new AbortController(),tm=setTimeout(()=>ac.abort(),45000);
    try{const r=await fetch(u,{signal:ac.signal});if(!r.ok)throw new Error('answered '+r.status);const buf=await r.arrayBuffer();
      const img=await (await GeoTIFF.fromArrayBuffer(buf)).getImage();if(img.getWidth()!==n||img.getHeight()!==n)throw new Error('unexpected picture size');
      const d=(await img.readRasters())[0],zf=new Float32Array(n*n);let bad=0;
      for(let i=0;i<n*n;i++){const v=d[i];if(!(v>-500&&v<9000)){bad++;zf[i]=NaN}else zf[i]=v*FT}
      if(bad>n*n*0.05)throw new Error('no elevation data here');
      if(bad)fillGaps(zf,n,n);
      return {w:n,h:n,z:zf,x0:X0,y0:Y0,res,g:g*FT,src:'3dep'}}
    catch(e){last=e}finally{clearTimeout(tm)}}
  throw last}
function fillGaps(z,w,h){for(let pass=0;pass<20;pass++){let left=0;for(let i=0;i<w*h;i++){if(!isNaN(z[i]))continue;const r=Math.floor(i/w),c=i%w;let s=0,n=0;
  for(const [dr,dc] of [[-1,0],[1,0],[0,-1],[0,1]]){const rr=r+dr,cc=c+dc;if(rr<0||cc<0||rr>=h||cc>=w)continue;const v=z[rr*w+cc];if(!isNaN(v)){s+=v;n++}}
  if(n)z[i]=s/n;else left++}if(!left)return}}

// ---------- slope, hillshade ----------
const BINS=[[5,'#2e9e6a','0–5%'],[10,'#a8c64a','5–10%'],[15,'#f2d21e','10–15%'],[25,'#f08a1e','15–25%'],[1e9,'#e0312b','over 25%']];
const hex=h=>[parseInt(h.slice(1,3),16),parseInt(h.slice(3,5),16),parseInt(h.slice(5,7),16)];
function slopes(d){if(d.sl)return d.sl;const {w,h,z,g}=d,s=new Float32Array(w*h),az=new Float32Array(w*h);
  const Z=(r,c)=>z[Math.max(0,Math.min(h-1,r))*w+Math.max(0,Math.min(w-1,c))];
  for(let r=0;r<h;r++)for(let c=0;c<w;c++){const a=Z(r-1,c-1),b=Z(r-1,c),cc=Z(r-1,c+1),dd=Z(r,c-1),f=Z(r,c+1),gg=Z(r+1,c-1),hh=Z(r+1,c),ii=Z(r+1,c+1);
    const dx=((cc+2*f+ii)-(a+2*dd+gg))/(8*g),dy=((gg+2*hh+ii)-(a+2*b+cc))/(8*g);s[r*w+c]=Math.hypot(dx,dy)*100;az[r*w+c]=Math.atan2(dy,-dx)}
  return d.sl={s,az}}
function shadeImage(d,mode){const {w,h}=d,{s,az}=slopes(d),cv=document.createElement('canvas');cv.width=w;cv.height=h;const ctx=cv.getContext('2d'),im=ctx.createImageData(w,h),cols=BINS.map(b=>hex(b[1]));
  const zen=45*RAD,azi=(360-315+90)*RAD;
  for(let i=0;i<w*h;i++){if(mode==='slope'){const k=BINS.findIndex(b=>s[i]<b[0]),c=cols[k];im.data[i*4]=c[0];im.data[i*4+1]=c[1];im.data[i*4+2]=c[2];im.data[i*4+3]=k===0?95:170}
    else{const sl=Math.atan(s[i]/100),v=Math.max(0,Math.cos(zen)*Math.cos(sl)+Math.sin(zen)*Math.sin(sl)*Math.cos(azi-az[i]));const g=Math.round(255*v);im.data[i*4]=im.data[i*4+1]=im.data[i*4+2]=g;im.data[i*4+3]=150}}
  ctx.putImageData(im,0,0);
  // scale up so the map draws smooth edges instead of big squares
  const up=document.createElement('canvas'),f=Math.max(1,Math.min(4,Math.round(800/w)));up.width=w*f;up.height=h*f;const u=up.getContext('2d');u.imageSmoothingEnabled=true;u.imageSmoothingQuality='high';u.drawImage(cv,0,0,w*f,h*f);
  return up.toDataURL('image/png')}
const corners=d=>[p2ll(d,-0.5,-0.5),p2ll(d,d.w-0.5,-0.5),p2ll(d,d.w-0.5,d.h-0.5),p2ll(d,-0.5,d.h-0.5)];

// ---------- contours (marching squares, joined into lines) ----------
function interval(relief){return relief<15?1:relief<40?2:relief<100?5:relief<250?10:20}
function smooth(d){const {w,h,z}=d,o=new Float32Array(w*h);for(let r=0;r<h;r++)for(let c=0;c<w;c++){let s=0,n=0;for(let dr=-1;dr<=1;dr++)for(let dc=-1;dc<=1;dc++){const rr=r+dr,cc=c+dc;if(rr<0||cc<0||rr>=h||cc>=w)continue;s+=z[rr*w+cc];n++}o[r*w+c]=s/n}return o}
// contours cover the box [r0,r1]x[c0,c1] of the grid (the area around the site), not the whole window
function contours(d,step,bx){const {w,h}=d,z=d.src==='3dep'?smooth(d):d.z,[R0,R1,C0,C1]=bx||[0,h-1,0,w-1];let mn=1e9,mxv=-1e9;for(let r=R0;r<=R1;r++)for(let c=C0;c<=C1;c++){const v=z[r*w+c];if(v<mn)mn=v;if(v>mxv)mxv=v}
  const out=[];
  for(let lv=Math.ceil(mn/step)*step;lv<=mxv;lv+=step){const pt=new Map(),adj=new Map();
    const key=(r,c,v)=>((r*w+c)<<1)|v; // v=0: edge to the right of (r,c); v=1: edge below (r,c)
    const at=k=>{if(pt.has(k))return;const v=k&1,i=k>>1,r=Math.floor(i/w),c=i%w,a=z[i],b=v?z[i+w]:z[i+1],t=(lv-a)/(b-a);pt.set(k,v?[c,r+t]:[c+t,r])};
    const link=(a,b)=>{at(a);at(b);(adj.get(a)||adj.set(a,[]).get(a)).push(b);(adj.get(b)||adj.set(b,[]).get(b)).push(a)};
    for(let r=R0;r<R1;r++)for(let c=C0;c<C1;c++){const tl=z[r*w+c]>=lv,tr=z[r*w+c+1]>=lv,br=z[(r+1)*w+c+1]>=lv,bl=z[(r+1)*w+c]>=lv,idx=tl*8+tr*4+br*2+bl;if(idx===0||idx===15)continue;
      const T_=key(r,c,0),B_=key(r+1,c,0),L_=key(r,c,1),R_=key(r,c+1,1);
      switch(idx){case 1:case 14:link(L_,B_);break;case 2:case 13:link(B_,R_);break;case 3:case 12:link(L_,R_);break;case 4:case 11:link(T_,R_);break;
        case 6:case 9:link(T_,B_);break;case 7:case 8:link(L_,T_);break;
        case 5:case 10:{const ctr=(z[r*w+c]+z[r*w+c+1]+z[(r+1)*w+c+1]+z[(r+1)*w+c])/4>=lv;if((idx===5)===ctr){link(L_,T_);link(B_,R_)}else{link(L_,B_);link(T_,R_)}}}}
    const seen=new Set(),walk=s=>{const line=[s];seen.add(s);let cur=s;for(;;){const nx=(adj.get(cur)||[]).find(k=>!seen.has(k));if(nx==null)break;seen.add(nx);line.push(nx);cur=nx}
      if((adj.get(cur)||[]).includes(s)&&line.length>2)line.push(s);return line.map(k=>pt.get(k))};
    for(const [k,v] of adj)if(v.length===1&&!seen.has(k))out.push({lv,line:simplify(walk(k),0.35)});
    for(const k of adj.keys())if(!seen.has(k))out.push({lv,line:simplify(walk(k),0.35)})}
  return {lines:out.filter(o=>o.line.length>1),min:mn,max:mxv}}
function simplify(p,tol){if(p.length<3)return p;const keep=new Uint8Array(p.length);keep[0]=keep[p.length-1]=1;const st=[[0,p.length-1]];
  while(st.length){const [a,b]=st.pop();let md=0,mi=-1;const [ax,ay]=p[a],[bx,by]=p[b],L=Math.hypot(bx-ax,by-ay)||1e-9;
    for(let i=a+1;i<b;i++){const d=Math.abs((bx-ax)*(ay-p[i][1])-(ax-p[i][0])*(by-ay))/L;if(d>md){md=d;mi=i}}
    if(md>tol){keep[mi]=1;st.push([a,mi],[mi,b])}}return p.filter((_,i)=>keep[i])}

// ---------- statistics inside the crane-reach ring ----------
function stats(d,C,reachFt){const {s}=slopes(d),[pc,pr]=ll2p(d,C.lon,C.lat),rad=reachFt/d.g;let n=0,mn=1e9,mxv=-1e9;const cnt=BINS.map(()=>0);
  for(let r=Math.max(0,Math.floor(pr-rad));r<=Math.min(d.h-1,Math.ceil(pr+rad));r++)for(let c=Math.max(0,Math.floor(pc-rad));c<=Math.min(d.w-1,Math.ceil(pc+rad));c++){
    if((r-pr)**2+(c-pc)**2>rad*rad)continue;const i=r*d.w+c;n++;const v=d.z[i];if(v<mn)mn=v;if(v>mxv)mxv=v;cnt[BINS.findIndex(b=>s[i]<b[0])]++}
  return {n,mn,mx:mxv,pin:sample(d,pc,pr),pct:cnt.map(k=>n?k/n*100:0)}}

// ---------- map layers ----------
function ensureLayers(C){const map=C.map;if(!map||!window.atlas||L.src)return;
  L.src=new atlas.source.DataSource();L.psrc=new atlas.source.DataSource();map.sources.add([L.src,L.psrc]);
  const before=map.layers.getLayerById&&map.layers.getLayerById(BELOW)?BELOW:undefined;
  L.ct=new atlas.layer.LineLayer(L.src,'trCt',{strokeColor:['case',['get','ix'],'rgba(255,255,255,0.95)','rgba(255,255,255,0.55)'],strokeWidth:['case',['get','ix'],1.6,0.8],visible:false});
  L.ctl=new atlas.layer.SymbolLayer(L.src,'trCtL',{filter:['get','ix'],placement:'line',lineSpacing:220,iconOptions:{image:'none'},textOptions:{textField:['concat',['to-string',['get','el']],' ft'],color:'#ffffff',haloColor:'#000000',haloWidth:1.4,size:11},visible:false});
  map.layers.add([L.ct,L.ctl],before);
  L.pl=new atlas.layer.LineLayer(L.psrc,'trPl',{filter:['==',['geometry-type'],'LineString'],strokeColor:'#39c2ff',strokeWidth:3,visible:false});
  L.pp=new atlas.layer.SymbolLayer(L.psrc,'trPp',{filter:['==',['geometry-type'],'Point'],iconOptions:{image:'marker-blue',anchor:'bottom',allowOverlap:true},textOptions:{textField:['get','lab'],offset:[0,-2.2],color:'#fff',haloColor:'#000',haloWidth:1.5,allowOverlap:true},visible:false});
  map.layers.add([L.pl,L.pp]);
  map.events.add('click',e=>{if(C.tab!=='terrain'||!T.pmode||!T.dem)return;const p=e.position;if(!p)return;
    if(T.pts.length>=2)T.pts=[];T.pts.push([p[0],p[1]]);drawProfile(C)})}
function vis(on){['img','ct','ctl','pl','pp'].forEach(k=>{try{L[k]&&L[k].setOptions({visible:!!on&&(k==='img'?T.shade!=='off':k==='ct'||k==='ctl'?T.contours:true)})}catch(e){}})}
function paint(C){const map=C.map,d=T.dem;if(!map||!d||!window.atlas)return;ensureLayers(C);
  if(T.shade!=='off'){const o={url:shadeImage(d,T.shade),coordinates:corners(d),opacity:1,visible:C.tab==='terrain'};
    if(!L.img){L.img=new atlas.layer.ImageLayer(o,'trImg');map.layers.add(L.img,map.layers.getLayerById('trCt')?'trCt':undefined)}else L.img.setOptions(o)}
  if(!d.ct||d.ctFor!==T.ci){const [pc,pr]=ll2p(d,C.lon,C.lat),hp=CT_HALF/(d.g/FT),bx=[Math.max(0,Math.floor(pr-hp)),Math.min(d.h-1,Math.ceil(pr+hp)),Math.max(0,Math.floor(pc-hp)),Math.min(d.w-1,Math.ceil(pc+hp))];
    let mn=1e9,mxv=-1e9;for(let r=bx[0];r<=bx[1];r++)for(let c=bx[2];c<=bx[3];c++){const v=d.z[r*d.w+c];if(v<mn)mn=v;if(v>mxv)mxv=v}
    // auto: fine enough to read the grade change on the site itself, coarse enough that steep ground nearby doesn't turn solid
    const ring=stats(d,C,+(C.LS.get('reach')||C.P.r||150)),nice=v=>[1,2,5,10,20,50].find(s=>s>=v)||50;
    d.step=T.ci==='auto'?nice(Math.max(interval(ring.mx-ring.mn),(mxv-mn)/60)):+T.ci;if((mxv-mn)/d.step>250)d.step=nice((mxv-mn)/250); // keep the line count sane
    d.ct=contours(d,d.step,bx);d.ctFor=T.ci}
  L.src.clear();L.src.add(d.ct.lines.map(o=>new atlas.data.Feature(new atlas.data.LineString(o.line.map(([c,r])=>p2ll(d,c,r))),{el:Math.round(o.lv),ix:Math.round(o.lv/d.step)%5===0})));
  vis(C.tab==='terrain');key(C);try{window.SVC&&SVC.redraw(C)}catch(e){console.warn('civil',e)}}
function key(C){const S=window.KEYSW;if(!S||!window.mapKey)return;const reach=+(C.LS.get('reach')||C.P.r||150),d=T.dem;
  mapKey($('am'),'keyT',[
    ...(T.shade==='slope'?[['Ground slope',BINS.map(b=>[S.sq(b[1]),b[2]])]]:T.shade==='hill'?[['Shading',[[S.sq('#9aa4ab'),'Hillshade (light from the northwest)']]]]:[]),
    ...(T.contours&&d?[['Contours',[[S.ln('rgba(255,255,255,.95)','solid',2),`Every ${d.step*5} ft (labeled)`],[S.ln('rgba(255,255,255,.6)','solid',1),`Every ${d.step} ft`]]]]:[]),
    ['Site',[[S.ring('#e0312b','solid','rgba(224,49,43,.15)'),`Crane reach (${reach} ft) — stats are for this ring`],[S.ln('#39c2ff'),'Ground profile']]]],
    'Ground as the elevation data shows it, not today\'s grades. Screening only.')}

// ---------- ground profile ----------
function drawProfile(C){if(!L.psrc)return;const d=T.dem;L.psrc.clear();const out=$('trProf');
  T.pts.forEach((p,i)=>L.psrc.add(new atlas.data.Feature(new atlas.data.Point(p),{lab:i?'B':'A'})));
  if(T.pts.length<2){if(out)out.innerHTML=`<div class="dim" style="margin-top:6px">${T.pts.length?'Now tap point B.':'Tap point A on the map, then point B.'}</div>`;return}
  L.psrc.add(new atlas.data.Feature(new atlas.data.LineString(T.pts),{}));
  const [a,b]=T.pts.map(p=>ll2p(d,p[0],p[1])),lenPx=Math.hypot(b[0]-a[0],b[1]-a[1]),n=Math.max(2,Math.min(800,Math.round(lenPx*2)));
  const prof=[];for(let i=0;i<=n;i++){const t=i/n,z=sample(d,a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t);prof.push([t*lenPx*d.g,z])}
  if(prof.some(p=>isNaN(p[1]))){if(out)out.innerHTML='<div class="alert">Part of that line is outside the shaded area. Pick both points inside it.</div>';return}
  const L_=prof[n][0],z0=prof[0][1],z1=prof[n][1];
  // steepest stretch over 20 ft, so single bumps in the data don't count
  let steep=0;for(let i=0,j=0;i<prof.length;i++){while(j<prof.length&&prof[j][0]-prof[i][0]<20)j++;if(j>=prof.length)break;steep=Math.max(steep,Math.abs(prof[j][1]-prof[i][1])/(prof[j][0]-prof[i][0])*100)}
  let lo=Math.min(...prof.map(p=>p[1])),hi=Math.max(...prof.map(p=>p[1]));if(hi-lo<4){const m=(hi+lo)/2;lo=m-2;hi=m+2}
  const W=320,H=150,px=x=>34+x/L_*(W-42),py=z=>8+(hi-z)/(hi-lo)*(H-30);
  const segs=[];for(let i=0;i<n;i++){const g=Math.abs((prof[i+1][1]-prof[i][1])/(prof[i+1][0]-prof[i][0]||1))*100,col=BINS[BINS.findIndex(bb=>g<bb[0])][1];segs.push(`<line x1="${px(prof[i][0]).toFixed(1)}" y1="${py(prof[i][1]).toFixed(1)}" x2="${px(prof[i+1][0]).toFixed(1)}" y2="${py(prof[i+1][1]).toFixed(1)}" stroke="${col}" stroke-width="2.4"/>`)}
  const area=`M${px(0)},${H-22} `+prof.map(p=>`L${px(p[0]).toFixed(1)},${py(p[1]).toFixed(1)}`).join(' ')+` L${px(L_)},${H-22} Z`;
  const ex=((L_/(W-42))/((hi-lo)/(H-30))).toFixed(1);
  if(out)out.innerHTML=`<svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block;margin-top:8px;background:#0b1116;border-radius:6px" role="img" aria-label="Ground profile from A to B">
    <path d="${area}" fill="rgba(57,194,255,.12)"/>${segs.join('')}
    <text x="4" y="${py(hi)+4}" fill="#9fb0bf" font-size="10">${Math.round(hi)}</text><text x="4" y="${py(lo)+4}" fill="#9fb0bf" font-size="10">${Math.round(lo)}</text>
    <text x="${px(0)}" y="${H-8}" fill="#e8eef3" font-size="11" font-weight="700">A</text><text x="${px(L_)-8}" y="${H-8}" fill="#e8eef3" font-size="11" font-weight="700">B</text>
    <text x="${W/2}" y="${H-8}" fill="#9fb0bf" font-size="10" text-anchor="middle">${Math.round(L_)} ft · height ×${ex}</text></svg>
    <div class="kv"><span>Length</span><b>${Math.round(L_).toLocaleString()} ft</b><span>A → B</span><b>${Math.round(z0)} ft → ${Math.round(z1)} ft (${z1>=z0?'+':''}${(z1-z0).toFixed(1)} ft)</b>
    <span>Average grade</span><b>${(Math.abs(z1-z0)/L_*100).toFixed(1)}%</b><span>Steepest 20 ft</span><b>${steep.toFixed(1)}%</b><span>High / low</span><b>${Math.round(Math.max(...prof.map(p=>p[1])))} / ${Math.round(Math.min(...prof.map(p=>p[1])))} ft</b></div>
    <div class="note" style="margin-top:4px">Elevations are above sea level (NAVD 88), from the ground model named above. Use it for retaining-wall heights, ramp grades and the truck path from the street to the laydown area.</div>`}

// ---------- site conditions ----------
const ARC=(base,lon,lat,fields)=>fetch(`${base}/query?geometry=${lon},${lat}&geometryType=esriGeometryPoint&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=${fields||'*'}&returnGeometry=false&f=json`)
  .then(r=>{if(!r.ok)throw new Error(new URL(base).hostname+' answered '+r.status);return r.json()}).then(j=>{if(j.error)throw new Error(j.error.message||'service error');return (j.features||[]).map(f=>f.attributes||{})});
const FEMA='https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/';
const CGS='https://services2.arcgis.com/zr3KAIbsRSUyARHG/arcgis/rest/services/';
const IDX='https://index.nationalmap.gov/arcgis/rest/services/3DEPElevationIndex/MapServer/8';
const SDA='https://sdmdataaccess.sc.egov.usda.gov/Tabular/post.rest';
const settle=p=>p.then(v=>({ok:true,v}),e=>({ok:false,e:e.message||String(e)}));
async function soil(lon,lat){const q=`SELECT mu.muname, ma.brockdepmin, ma.wtdepannmin, ma.hydgrpdcd, ma.drclassdcd,
  (SELECT TOP 1 c.compname+'|'+CAST(c.comppct_r AS varchar)+'|'+ISNULL(CAST((SELECT MAX(h.lep_r) FROM chorizon h WHERE h.cokey=c.cokey AND h.hzdept_r<150) AS varchar),'') FROM component c WHERE c.mukey=mu.mukey ORDER BY c.comppct_r DESC) AS dom
  FROM mapunit mu JOIN muaggatt ma ON ma.mukey=mu.mukey WHERE mu.mukey IN (SELECT * FROM SDA_Get_Mukey_from_intersection_with_WktWgs84('POINT(${(+lon).toFixed(6)} ${(+lat).toFixed(6)})'))`;
  const r=await fetch(SDA,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query:q,format:'JSON+COLUMNNAME'})});if(!r.ok)throw new Error('soil survey answered '+r.status);
  const j=await r.json(),t=(j&&j.Table)||[];if(t.length<2)return null;const o={};t[0].forEach((k,i)=>o[k]=t[1][i]);return o}
function conditions(C){if(T.conds)return T.conds;return T.conds=condFetch(C.lon,C.lat)}
function condFetch(lon,lat){
  return Promise.all([
    settle(ARC(FEMA+'28',lon,lat,'FLD_ZONE,ZONE_SUBTY,SFHA_TF,STATIC_BFE')),settle(ARC(FEMA+'3',lon,lat,'FIRM_PAN,EFF_DATE')),
    settle(ARC(CGS+'CGS_Liquefaction_Zones/FeatureServer/0',lon,lat)),settle(ARC(CGS+'CGS_Landslide_Zones/FeatureServer/0',lon,lat)),
    settle(ARC(CGS+'CGS_Alquist_Priolo_Fault_Zones/FeatureServer/0',lon,lat)),settle(ARC(CGS+'CGS_SHZ_Unevaluated_Areas/FeatureServer/0',lon,lat)),
    settle(soil(lon,lat)),settle(ARC(IDX,lon,lat,'project,workunit,collect_start,collect_end,dem_gsd_meters,ql'))
  ]).then(([fz,fp,liq,ls,ap,unev,so,li])=>({fz,fp,liq,ls,ap,unev,so,li}))}
const day=ms=>ms?new Date(ms).toLocaleDateString([],{month:'short',year:'numeric'}):'';
const yrs=ms=>ms?((Date.now()-ms)/3.156e10):null;
const tag=(t,cls)=>`<span class="flag ${cls||''}">${t}</span>`;
function lidarHtml(li){if(!li||!li.ok)return `<div class="dim" style="font-size:12px">LiDAR flight dates could not be looked up (${esc(li&&li.e||'')}).</div>`;
  const fl=li.v.filter(a=>a.collect_end).sort((a,b)=>b.collect_end-a.collect_end);if(!fl.length)return '<div class="dim" style="font-size:12px">No LiDAR flight is listed for this spot in the USGS index; the ground model here comes from older mapping.</div>';
  const n=fl[0],age=yrs(n.collect_end);
  return `<div class="row" style="margin:6px 0 2px">${tag(age>5?'Old data':age>2?'Check age':'Recent',age>5?'red':age>2?'amb':'')}<span>Newest LiDAR flight here: <b>${esc(day(n.collect_end))}</b> (${age.toFixed(1)} years ago)</span></div>
    <div class="dim" style="font-size:12px">${esc(String(n.project||n.workunit||'').replace(/_/g,' '))}${fl.length>1?` · ${fl.length} flights cover this spot, oldest ${esc(day(fl[fl.length-1].collect_end))}`:''}. Any grading, pads or buildings since then are not in the ground model.</div>`}
function condRows(c,st){const rows=[],asks=[];
  // flood
  if(c.fz.ok){const z=c.fz.v[0];const panel=c.fp.ok&&c.fp.v[0];
    if(z){const zone=String(z.FLD_ZONE||''),sub=String(z.ZONE_SUBTY||''),sfha=z.SFHA_TF==='T';
      rows.push(['Flood (FEMA)',`${tag(sfha?'In flood zone':zone==='D'?'Not studied':/0\.2|LEVEE/i.test(sub)?'Moderate':'Minimal',sfha?'red':zone==='D'||/0\.2|LEVEE/i.test(sub)?'amb':'')}Zone ${esc(zone)}${sub?' — '+esc(sub.toLowerCase()):''}${sfha?' (1% annual chance)':''}${z.STATIC_BFE>-9000?` · base flood elevation ${esc(z.STATIC_BFE)} ft`:''}`,panel?`FIRM panel ${esc(panel.FIRM_PAN)}, effective ${esc(day(panel.EFF_DATE))}`:'']);
      if(sfha)asks.push('Flood zone: pad and floor elevations and flood design can raise grade beams and stem walls. Check the civil set.')}
    else rows.push(['Flood (FEMA)','No mapped flood zone at the pin','The National Flood Hazard Layer may not be digitized here.'])}
  else rows.push(['Flood (FEMA)',`<span class="dim">Could not be checked (${esc(c.fz.e)})</span>`,'']);
  // seismic hazard zones
  const unev=c.unev.ok&&c.unev.v.length>0,zoneRow=(name,r,what)=>{if(!r.ok)return [name,`<span class="dim">Could not be checked (${esc(r.e)})</span>`,''];const a=r.v[0];
    if(a)return [name,`${tag('In zone','red')}${esc(what)}`,`${esc(a.QUAD_NAME||'')} quadrangle${a.RELEASED?', released '+esc(a.RELEASED):''}${https(a.REPORTLINK)?` · <a href="${esc(a.REPORTLINK)}" target="_blank" rel="noopener" style="color:#9fd0ff">state report</a>`:''}`];
    return [name,unev?`${tag('Not evaluated','amb')}The state has not zoned this area yet`:'Not in a mapped zone',''] };
  rows.push(zoneRow('Liquefaction',c.liq,'Liquefaction zone of required investigation'));
  rows.push(zoneRow('Landslide',c.ls,'Earthquake-induced landslide zone'));
  if(c.ap.ok)rows.push(['Fault zone',c.ap.v[0]?`${tag('In zone','red')}Alquist-Priolo fault zone — a fault study is required before building`:'Not in an Alquist-Priolo zone','']);
  else rows.push(['Fault zone',`<span class="dim">Could not be checked (${esc(c.ap.e)})</span>`,'']);
  if(c.liq.ok&&c.liq.v[0])asks.push('Liquefaction zone: the geotech often calls for ground improvement, a mat or deep foundations. Check the foundation design for pile or caisson cages and heavier mats.');
  if(c.ls.ok&&c.ls.v[0])asks.push('Landslide zone: expect slope repair or retaining work; check for soldier piles, caissons and keyways.');
  if(c.ap.ok&&c.ap.v[0])asks.push('Fault zone: building setbacks from the fault can change the layout late; confirm the fault study is done.');
  // soil
  if(c.so.ok&&c.so.v){const s=c.so.v,[comp,pct,lep]=String(s.dom||'').split('|'),L_=parseFloat(lep),urban=/urban land/i.test(s.muname||'');
    const sw=isNaN(L_)?null:L_<3?['Low','']:L_<6?['Moderate','amb']:L_<9?['High','red']:['Very high','red'];
    rows.push(['Soil (NRCS)',`${esc(s.muname||'')}`,urban?'Urban land: little or no soil data, the ground was disturbed when it was built on.':`Mostly ${esc(comp)} (${esc(pct)}%) · drainage ${esc(String(s.drclassdcd||'–').toLowerCase())} · hydrologic group ${esc(s.hydgrpdcd||'–')}`]);
    if(sw)rows.push(['Shrink-swell',`${tag(sw[0],sw[1])}Linear extensibility up to ${L_}%`,'Clay that swells when wet and shrinks when dry.']);
    const ftOf=cm=>cm==null||cm===''?null:Math.round(+cm/30.48*10)/10;
    const wt=ftOf(s.wtdepannmin),br=ftOf(s.brockdepmin);
    rows.push(['Water table',wt==null?'Not within the soil survey depth (about 6½ ft)':`${tag(wt<5?'Shallow':'Check',wt<5?'red':'amb')}As shallow as ${wt} ft in some months`,'']);
    rows.push(['Bedrock',br==null?'Not within the soil survey depth (about 6½ ft)':`${tag('Shallow','amb')}As shallow as ${br} ft`,'']);
    if(sw&&sw[1]==='red')asks.push('Expansive soil: usually means thicker slabs, a post-tensioned slab on grade or deeper footings per the geotech. Check the slab design and the PT scope.');
    else if(sw&&sw[1])asks.push('Some expansive soil: check the geotech\'s slab recommendations (thickness, PT slab on grade, moisture conditioning) against the structural set.');
    if(wt!=null&&wt<10)asks.push('Shallow water: possible dewatering and waterproofing coordination at deep footings, elevator pits and basements.');
    if(br!=null)asks.push('Shallow rock: footing and caisson excavation may be slow; check who carries the rock clause.')}
  else rows.push(['Soil (NRCS)',c.so.ok?'No soil survey data at the pin':`<span class="dim">Could not be checked (${esc(c.so.e)})</span>`,'']);
  if(st&&(st.pct[3]+st.pct[4]>10||st.mx-st.mn>10))asks.unshift(`Grade change: ${Math.round(st.mx-st.mn)} ft across the reach ring${st.pct[3]+st.pct[4]>1?` and ${Math.round(st.pct[3]+st.pct[4])}% of it steeper than 15%`:''}. Check the civil grading plan for retaining walls, site walls and stepped footings, and confirm who carries them.`);
  return {rows,asks}}

// ---------- panel ----------
function panel(C){const reach=+(C.LS.get('reach')||C.P.r||150),d=T.dem,st=d?stats(d,C,reach):null;
  const srcLine=!d?'<div class="dim">Loading the ground model…</div>':d.src==='3dep'?`<div class="dim" style="font-size:12px">Ground model: <b>USGS 3DEP live service</b>, 8 ft pixels from the best data USGS holds here.</div>`
    :`<div class="dim" style="font-size:12px">Ground model: <b>AWS Terrain Tiles</b> (USGS 3DEP data as compiled around 2017, about ${Math.round(d.g)} ft pixels).${T.up==='loading'?' Asking the live USGS service for a sharper, newer model…':T.up&&T.up!=='loading'?` The live USGS service did not answer (${esc(T.up)}); <a href="#" id="trRetry" style="color:#9fd0ff">try again</a>.`:''}</div>`;
  const sum=st?`<div class="row">${st.pct[4]>5?tag('Steep','red'):st.pct[3]+st.pct[4]>10||st.mx-st.mn>10?tag('Sloped','amb'):tag('Flat')}<span><b>${Math.round(st.mx-st.mn)} ft</b> of grade change inside the ${reach} ft ring (${Math.round(st.mn)} to ${Math.round(st.mx)} ft). Site pin at ${Math.round(st.pin)} ft.</span></div>
    <table><thead><tr><th>Slope</th><th>Share of the ring</th><th></th></tr></thead><tbody>${BINS.map((b,i)=>`<tr><td><i style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${b[1]};margin-right:6px"></i>${b[2]}</td><td>${Math.round(st.pct[i])}%</td><td style="width:45%"><i style="display:block;height:6px;border-radius:3px;background:${b[1]};width:${Math.max(0,Math.min(100,st.pct[i]))}%"></i></td></tr>`).join('')}</tbody></table>`:'';
  $('side').innerHTML=`<h3>Terrain and site conditions</h3>${srcLine}<div id="trLidar"></div>
    ${sum}
    <h4>Map</h4><div class="seg" id="trShade">${[['slope','Slope colors'],['hill','Hillshade'],['off','Photo only']].map(([k,t])=>`<button type="button" data-s="${k}" class="${T.shade===k?'on':''}">${t}</button>`).join('')}</div>
    <div class="row" style="margin-top:8px"><label class="ck"><input type="checkbox" id="trCt" ${T.contours?'checked':''}> Contours every</label>
    <select id="trCi" style="height:30px;border-radius:6px;border:1px solid var(--line);background:#0b1116;color:var(--ink);font:inherit;font-size:13px">${['auto',1,2,5,10,20].map(v=>`<option value="${v}" ${String(T.ci)===String(v)?'selected':''}>${v==='auto'?`Auto${d&&d.step&&T.ci==='auto'?` (${d.step} ft)`:''}`:v+' ft'}</option>`).join('')}</select></div>
    <div class="dim" style="font-size:11px">Contours are drawn within about 650 ft of the site pin.</div>
    <h4>Ground profile</h4><button class="btn ${T.pmode?'on':''}" id="trPm" type="button">${T.pmode?'Stop drawing':'Draw a profile (tap A, then B)'}</button> ${T.pts.length?'<button class="btn" id="trPc" type="button">Clear</button>':''}
    <div id="trProf"></div>
    <h4>Site conditions at the pin</h4><div id="trCond"><div class="dim">Checking flood, seismic and soil maps…</div></div>
    <div class="note">Everything here is a screen from public maps, so it can be out of date or miss things. The geotechnical report, the civil set and the site walk govern. Flood: FEMA National Flood Hazard Layer. Seismic zones: California Geological Survey. Soil: USDA NRCS soil survey (SSURGO). LiDAR dates: USGS 3DEP index.</div>`;
  document.querySelectorAll('#trShade button').forEach(b=>b.onclick=()=>{T.shade=b.dataset.s;C.LS.set('tshade',T.shade);paint(C);panel(C)});
  $('trCt').onchange=e=>{T.contours=e.target.checked;C.LS.set('tct',T.contours);vis(true);key(C)};
  $('trCi').onchange=e=>{T.ci=e.target.value;C.LS.set('tci',T.ci);if(!T.contours){T.contours=true;C.LS.set('tct',true)}paint(C);panel(C)};
  $('trPm').onclick=()=>{T.pmode=!T.pmode;if(T.pmode&&T.pts.length>=2)T.pts=[];if(C.map)C.map.getCanvasContainer().style.cursor=T.pmode?'crosshair':'';panel(C)};
  if($('trPc'))$('trPc').onclick=()=>{T.pts=[];drawProfile(C);panel(C)};
  if($('trRetry'))$('trRetry').onclick=e=>{e.preventDefault();upgrade(C)};
  try{window.SVU&&SVU.section(C)}catch(e){console.warn('utilities',e)}
  try{window.SVC&&SVC.section(C)}catch(e){console.warn('civil',e)}
  if(d)drawProfile(C);if(!T.pmode&&!T.pts.length&&$('trProf'))$('trProf').innerHTML='<div class="dim" style="margin-top:6px;font-size:12px">Turn on drawing, then tap two points on the map. Good for retaining-wall heights, ramp grades and the truck path in from the street.</div>';
  conditions(C).then(c=>{if(C.tab!=='terrain'||!$('trCond'))return;if($('trLidar'))$('trLidar').innerHTML=lidarHtml(c.li);
    const {rows,asks}=condRows(c,st);
    $('trCond').innerHTML=`<div class="kv" style="grid-template-columns:auto minmax(0,1fr);gap:8px 10px">${rows.map(([k,v,s])=>`<span class="dim">${esc(k)}</span><div>${v}${s?`<div class="dim" style="font-size:11px">${s}</div>`:''}</div>`).join('')}</div>
      ${asks.length?`<h4>Questions for the bid review</h4><ul style="margin:4px 0 0;padding-left:18px;font-size:12px">${asks.map(a=>`<li style="margin:4px 0">${esc(a)}</li>`).join('')}</ul>`:''}`})}

// ---------- loading ----------
async function upgrade(C){if(T.up==='loading')return;T.up='loading';if(C.tab==='terrain')panel(C);
  try{const d=await dem3dep(C);T.dem=d;T.up=null;paint(C)}catch(e){T.up=e.name==='AbortError'?'it took too long':(e.message||String(e))}
  if(C.tab==='terrain')panel(C)}
async function load(C){if(T.dem||T.busy)return;T.busy=true;
  try{T.dem=await demTiles(C.lat,C.lon);paint(C)}catch(e){if(C.tab==='terrain'&&$('side'))$('side').insertAdjacentHTML('afterbegin',`<div class="alert">The ground model could not be loaded (${esc(e.message||e)}).</div>`)}
  finally{T.busy=false}
  if(C.tab==='terrain')panel(C);upgrade(C)}

// compact site check for one location, used to precompute the Bid Pipeline Map's "Site conditions" section
X.sitecheck=async(lat,lon,reach=150)=>{const [c,d]=await Promise.all([condFetch(lon,lat),demTiles(lat,lon).catch(()=>null)]);
  const r={la:+lat.toFixed(6),lo:+lon.toFixed(6)};
  if(d){const s=stats(d,{lat,lon},reach);r.g=Math.round((s.mx-s.mn)*10)/10;r.s15=Math.round(s.pct[3]+s.pct[4]);r.s25=Math.round(s.pct[4]);r.z=Math.round(s.pin)}
  if(c.li.ok){const fl=c.li.v.filter(a=>a.collect_end).sort((a,b)=>b.collect_end-a.collect_end);if(fl.length)r.lid=new Date(fl[0].collect_end).toISOString().slice(0,10)}
  if(c.fz.ok){const z=c.fz.v[0];if(z){r.fz=String(z.FLD_ZONE||'');r.fs=String(z.ZONE_SUBTY||'').toLowerCase().slice(0,60);r.sf=z.SFHA_TF==='T'?1:0}else r.fz=''}
  const zf=x=>x.ok?(x.v.length?1:0):null;r.lq=zf(c.liq);r.ls=zf(c.ls);r.ap=zf(c.ap);r.ue=c.unev.ok&&c.unev.v.length?1:0;
  if(c.so.ok&&c.so.v){const s=c.so.v,[comp,,lep]=String(s.dom||'').split('|'),L_=parseFloat(lep),ft=cm=>cm==null||cm===''?null:Math.round(+cm/30.48*10)/10;
    r.mu=String(s.muname||'').slice(0,60);r.sw=isNaN(L_)?null:L_<3?'L':L_<6?'M':L_<9?'H':'VH';r.wt=ft(s.wtdepannmin);r.br=ft(s.brockdepmin)}
  return r};
X.ground=(lon,lat)=>T.dem?sample(T.dem,...ll2p(T.dem,lon,lat)):NaN;
X.layers=(t,C)=>{vis(t==='terrain');try{window.SVC&&SVC.layers(t==='terrain',C)}catch(e){}try{window.SVU&&SVU.layers(t==='terrain',C)}catch(e){}if(t!=='terrain'){const k=$('keyT');if(k)k.remove();if(C&&C.map)C.map.getCanvasContainer().style.cursor=''}};
X.tab=C=>{if(window.SVC&&!T.cvInit)T.cvInit=SVC.init(C.P).then(()=>{if(C.tab==='terrain'){panel(C);SVC.redraw(C)}});
  T.shade=C.LS.get('tshade')||T.shade;T.ci=C.LS.get('tci')||T.ci;const ct=C.LS.get('tct');if(ct!=null)T.contours=!!ct;
  if(C.map){ensureLayers(C);C.map.setCamera({center:[C.lon,C.lat],zoom:16.6,type:'ease',duration:600})}
  panel(C);if(T.dem){paint(C)}else load(C)};
})();
