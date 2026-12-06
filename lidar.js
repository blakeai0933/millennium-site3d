// Millennium Site Viewer: poles and overhead wires measured from the USGS 3DEP LiDAR point cloud.
// The public point cloud (Entwine tiles on AWS, no key) holds every laser return around the site, including the returns
// off poles and wires. This file downloads the returns within about 400 ft of the pin, in the browser, and measures:
//   poles   thin vertical objects standing clear of buildings and trees, with their height and position (about 1 ft)
//   wires   thin near-level strings of returns above the ground, with their height above grade
// LAZ decoding is laz-perf (Apache-2.0), vendored in /vendor.
(()=>{
const RAD=Math.PI/180,S3='https://s3-us-west-2.amazonaws.com/usgs-lidar-public/';
const X=window.SVLIDAR={state:'idle',note:'',res:null,raw:null};
let lp=null,job=null;
const emit=()=>{try{window.dispatchEvent(new Event('svlidar'))}catch(e){}};
const J=async u=>{const r=await fetch(u);if(!r.ok)throw new Error(r.status+' '+u.split('/').slice(-2).join('/'));return r.json()};
const lazperf=()=>lp||(lp=new Promise((res,rej)=>{const s=document.createElement('script');s.src='vendor/laz-perf.js';s.onerror=()=>rej(new Error('LAZ decoder did not load'));
  s.onload=()=>window.createLazPerf({locateFile:f=>'vendor/'+f}).then(res,rej);document.head.appendChild(s)}));

// which public point cloud covers this spot: newest survey first
async function resource(lat,lon){
  const q=await J(`https://index.nationalmap.gov/arcgis/rest/services/3DEPElevationIndex/MapServer/8/query?geometry=${lon},${lat}&geometryType=esriGeometryPoint&inSR=4326&outFields=workunit,collect_start,collect_end,ql&returnGeometry=false&f=json`);
  const c=(q.features||[]).map(f=>f.attributes).sort((a,b)=>(b.collect_end||0)-(a.collect_end||0));
  for(const a of c){const names=[a.workunit,'USGS_LPC_'+a.workunit+'_LAS_'+new Date(a.collect_end).getUTCFullYear()];
    for(const n of names){try{const e=await J(S3+n+'/ept.json');return {name:n,ept:e,from:a.collect_start,to:a.collect_end,ql:a.ql}}catch(e){}}}
  throw new Error('No public LiDAR point cloud covers this site')}

async function fetchPoints(lat,lon,R,prog){
  const src=await resource(lat,lon),e=src.ept,B=S3+src.name+'/';
  if(!/3857/.test(String((e.srs||{}).horizontal||'')))throw new Error('Point cloud is in an unexpected coordinate system');
  const mx=lon*20037508.34/180,my=Math.log(Math.tan((90+lat)*Math.PI/360))/RAD*20037508.34/180,k=1/Math.cos(lat*RAD);
  const box=[mx-R*k,my-R*k,mx+R*k,my+R*k],b=e.bounds,W=b[3]-b[0],hc={},nodes=[];
  const H=key=>hc[key]||(hc[key]=J(B+'ept-hierarchy/'+key+'.json'));
  const walk=async(h,d,x,y,z)=>{const key=`${d}-${x}-${y}-${z}`;let n=h[key];if(n==null)return;if(n===-1){h=await H(key);n=h[key];if(n==null||n<0)return}
    const s=W/2**d,x0=b[0]+x*s,y0=b[1]+y*s;if(x0+s<box[0]||x0>box[2]||y0+s<box[1]||y0>box[3])return;nodes.push(key);
    await Promise.all([0,1,2,3,4,5,6,7].map(i=>walk(h,d+1,x*2+(i&1),y*2+(i>>1&1),z*2+(i>>2&1))))};
  await walk(await H('0-0-0-0'),0,0,0,0);
  nodes.sort(); // fixed tile order: the same site always reads the same points in the same order, so it always measures the same
  const LP=await lazperf();let cap=1<<20,n=0,px=new Float32Array(cap),py=new Float32Array(cap),pz=new Float32Array(cap),pc=new Uint8Array(cap),pr=new Uint8Array(cap);
  const grow=()=>{cap*=2;const g=(A,a)=>{const o=new A(cap);o.set(a);return o};px=g(Float32Array,px);py=g(Float32Array,py);pz=g(Float32Array,pz);pc=g(Uint8Array,pc);pr=g(Uint8Array,pr)};
  let done=0,bytes=0;
  for(let i=0;i<nodes.length;i+=6){
    const bufs=await Promise.all(nodes.slice(i,i+6).map(async key=>{const r=await fetch(B+'ept-data/'+key+'.laz');if(!r.ok)throw new Error('LiDAR tile '+r.status);return new Uint8Array(await r.arrayBuffer())}));
    for(const buf of bufs){bytes+=buf.length;const dv=new DataView(buf.buffer,buf.byteOffset,buf.length);
      const sc=[dv.getFloat64(131,true),dv.getFloat64(139,true),dv.getFloat64(147,true)],of=[dv.getFloat64(155,true),dv.getFloat64(163,true),dv.getFloat64(171,true)];
      const fp=LP._malloc(buf.length);LP.HEAPU8.set(buf,fp);const z=new LP.LASZip();z.open(fp,buf.length);
      const cnt=z.getCount(),len=z.getPointLength(),fmt=z.getPointFormat(),dp=LP._malloc(len);
      for(let j=0;j<cnt;j++){z.getPoint(dp);const hv=new DataView(LP.HEAPU8.buffer,dp,len);
        const x=hv.getInt32(0,true)*sc[0]+of[0],y=hv.getInt32(4,true)*sc[1]+of[1];if(x<box[0]||x>box[2]||y<box[1]||y>box[3])continue;
        if(n>=cap)grow();px[n]=(x-mx)/k;py[n]=(y-my)/k;pz[n]=hv.getInt32(8,true)*sc[2]+of[2];
        const rb=hv.getUint8(14);pc[n]=fmt>=6?hv.getUint8(16):hv.getUint8(15)&31;pr[n]=fmt>=6?rb:((rb&7)|((rb>>3&7)<<4));n++}
      z.delete();LP._free(fp);LP._free(dp)}
    done+=bufs.length;prog&&prog(done/nodes.length);await new Promise(r=>setTimeout(r,0))}
  return {n,x:px.subarray(0,n),y:py.subarray(0,n),z:pz.subarray(0,n),c:pc.subarray(0,n),r:pr.subarray(0,n),R,src:{name:src.name,from:src.from,to:src.to,ql:src.ql},bytes,tiles:nodes.length}}
X.fetchPoints=fetchPoints;
// spans: neighbouring utility poles are joined when they stand in a row (a third pole on the same line), when their crossarms are
// square to the line between them, or when wire was measured along it. Each height the two poles share becomes one span.
// U: poles {x,y,top,g,lv,dir} in metres from the pin (g = ground at the pole relative to the pin); runs: measured wires.
X.spans=(U,runs)=>{const out=[],wireNear=(px,py)=>runs.some(r=>r.pts.some(q=>(q[0]-px)**2+(q[1]-py)**2<=9));
  for(let i=0;i<U.length;i++)for(let j=i+1;j<U.length;j++){const a=U[i],b=U[j],d=Math.hypot(b.x-a.x,b.y-a.y);if(d<12||d>85)continue;const ux=(b.x-a.x)/d,uy=(b.y-a.y)/d;
    if(U.some(c=>{if(c===a||c===b)return false;const t=(c.x-a.x)*ux+(c.y-a.y)*uy;return t>3&&t<d-3&&Math.abs((c.x-a.x)*uy-(c.y-a.y)*ux)<2.5}))continue;
    // a row is four or more poles of one height class on one line; three count only when the crossarms also point along it
    // (three poles line up by chance often enough once a block has twenty of them)
    const rowN=Math.abs(a.top-b.top)>3?0:U.filter(c=>{const t=(c.x-a.x)*ux+(c.y-a.y)*uy;return Math.abs((c.x-a.x)*uy-(c.y-a.y)*ux)<1.6&&t>-200&&t<d+200&&Math.abs(c.top-a.top)<=3&&Math.abs(c.top-b.top)<=3}).length;
    const al=p=>!p.dir||Math.abs(p.dir[0]*ux+p.dir[1]*uy)>.94,row=rowN>=4||(rowN===3&&(a.dir||b.dir)&&al(a)&&al(b));
    const sq=d<=60&&Math.abs(a.top-b.top)<=3&&a.dir&&b.dir&&Math.abs(a.dir[0]*ux+a.dir[1]*uy)>.9&&Math.abs(b.dir[0]*ux+b.dir[1]*uy)>.9;
    let ok=0,nn=0;for(let t=.1;t<1;t+=.1){nn++;if(wireNear(a.x+t*d*ux,a.y+t*d*uy))ok++}
    if(!(row||(sq&&ok>=.2*nn)||ok>=.5*nn))continue; // crossarms square to the line count only with some wire seen along it
    const L=[];(a.lv||[]).forEach(v=>{const u=(b.lv||[]).filter(w=>Math.abs(w-v)<=1.3).sort((p,q)=>Math.abs(p-v)-Math.abs(q-v))[0];if(u!=null&&!L.some(o=>o[1]===u))L.push([v,u])});
    if(!L.length)L.push([a.top,b.top]);const low=Math.min(...L.map(o=>Math.min(o[0],o[1])));
    L.forEach(([v,u],n)=>{const hm=(v+u)/2,za=(a.g||0)+v,zb=(b.g||0)+u,sag=Math.min(.8,d/50);
      out.push({est:1,main:n===0?1:0,low,h:hm,len:d,pts:[[a.x,a.y,za,v],[(a.x+b.x)/2,(a.y+b.y)/2,(za+zb)/2-sag,hm-sag],[b.x,b.y,zb,u]]})})}
  return out};
// was this spot (metres from the pin) hidden from the survey by a roof or heavy canopy?
X.blindAt=(res,x,y)=>{if(!res||!res.blind)return false;const bx=Math.floor((x-(res.ox||0)+res.R)/4),by=Math.floor((y-(res.oy||0)+res.R)/4);if(bx<0||by<0||bx>=res.nb||by>=res.nb)return true;const k=by*res.nb+bx;return !!(atob(res.blind).charCodeAt(k>>3)>>(k&7)&1)};

// measured once per site and browser, then kept for 30 days (the download is 15 to 50 MB).
// area = {cx, cy, R}: the square to survey, centred cx/cy metres east/north of the pin, R metres from centre to edge.
// ---- measuring poles and wires from the returns ----
// raw: {n,x,y,z,c,R} with x east / y north in metres from the pin, z elevation (m), c LAS class (2 = ground)
X.detect=raw=>{const {n,x,y,z,c,R}=raw,W=Math.ceil(2*R),ci=v=>{const k=Math.floor(v+R);return k<0?0:k>=W?W-1:k};
  // ground: lowest ground return per 1 m cell, holes (under roofs) filled from their edges
  const gz=new Float32Array(W*W).fill(NaN),gn=new Uint16Array(W*W);
  for(let i=0;i<n;i++)if(c[i]===2){const k=ci(y[i])*W+ci(x[i]);gn[k]++;if(!(gz[k]<=z[i]))gz[k]=z[i]}
  for(let pass=0,left=1;pass<120&&left;pass++){left=0;const add=[];
    for(let Y=0;Y<W;Y++)for(let Xc=0;Xc<W;Xc++){const k=Y*W+Xc;if(gz[k]===gz[k])continue;let s=0,m=0;
      if(Xc>0&&gz[k-1]===gz[k-1]){s+=gz[k-1];m++}if(Xc<W-1&&gz[k+1]===gz[k+1]){s+=gz[k+1];m++}if(Y>0&&gz[k-W]===gz[k-W]){s+=gz[k-W];m++}if(Y<W-1&&gz[k+W]===gz[k+W]){s+=gz[k+W];m++}
      if(m)add.push(k,s/m);else left++}
    for(let i=0;i<add.length;i+=2)gz[add[i]]=add[i+1]}
  const gAt=(px,py)=>{const v=gz[ci(py)*W+ci(px)];return v===v?v:0};
  const h=new Float32Array(n);for(let i=0;i<n;i++)h[i]=z[i]-gAt(x[i],y[i]);
  // roofs and dense canopy: cells full of raised returns with no ground seen beneath, grown by 2 m so walls and eaves are covered
  const ec=new Uint16Array(W*W),elo=new Float32Array(W*W).fill(1e9),ehi=new Float32Array(W*W).fill(-1e9);
  for(let i=0;i<n;i++)if(c[i]!==2&&h[i]>=2.5){const k=ci(y[i])*W+ci(x[i]);ec[k]++;if(z[i]<elo[k])elo[k]=z[i];if(z[i]>ehi[k])ehi[k]=z[i]}
  // a roof, deck or balcony: a cell of raised returns all at one height with no ground seen through it (a tree fills many heights).
  // Grown by one cell, it marks where a building face stands, so a wall is never read as a pole.
  const flat0=new Uint8Array(W*W);for(let k=0;k<W*W;k++)flat0[k]=gn[k]===0&&ec[k]>=5&&ehi[k]-elo[k]<=1?1:0;
  const flat=flat0.slice();for(let Y=1;Y<W-1;Y++)for(let Xc=1;Xc<W-1;Xc++){const k=Y*W+Xc;if(flat0[k])flat[k-1]=flat[k+1]=flat[k-W]=flat[k+W]=flat[k-W-1]=flat[k-W+1]=flat[k+W-1]=flat[k+W+1]=1}
  const onBldg=(px,py)=>flat[ci(py)*W+ci(px)]===1;
  let bm=new Uint8Array(W*W);for(let k=0;k<W*W;k++)bm[k]=gn[k]===0&&ec[k]>=5?1:0;
  const roof=bm.slice(),roof1=bm.slice();for(let Y=1;Y<W-1;Y++)for(let Xc=1;Xc<W-1;Xc++){const k=Y*W+Xc;if(roof[k])roof1[k-1]=roof1[k+1]=roof1[k-W]=roof1[k+W]=roof1[k-W-1]=roof1[k-W+1]=roof1[k+W-1]=roof1[k+W+1]=1}
  const wallish=(px,py)=>roof1[ci(py)*W+ci(px)]===1;
  for(let pass=0;pass<2;pass++){const o=bm.slice();for(let Y=1;Y<W-1;Y++)for(let Xc=1;Xc<W-1;Xc++){const k=Y*W+Xc;if(bm[k]&&(bm[k-1]+bm[k+1]+bm[k-W]+bm[k+W]>=1)){o[k-1]=o[k+1]=o[k-W]=o[k+W]=o[k-W-1]=o[k-W+1]=o[k+W-1]=o[k+W+1]=1}}bm=o}
  const solid=(px,py)=>bm[ci(py)*W+ci(px)]===1;
  // above-ground returns bucketed on a 0.5 m grid
  const W2=W*2,c2=v=>{const k=Math.floor((v+R)*2);return k<0?0:k>=W2?W2-1:k},cnt=new Uint32Array(W2*W2+1),el=[];
  for(let i=0;i<n;i++)if(c[i]!==2&&h[i]>=1&&h[i]<=45){el.push(i);cnt[c2(y[i])*W2+c2(x[i])+1]++}
  for(let k=0;k<W2*W2;k++)cnt[k+1]+=cnt[k];
  const ord=new Uint32Array(el.length),fill=cnt.slice(0,W2*W2);for(const i of el)ord[fill[c2(y[i])*W2+c2(x[i])]++]=i;
  const around=(px,py,r,fn)=>{const x0=c2(px-r),x1=c2(px+r),y0=c2(py-r),y1=c2(py+r),r2=r*r;
    for(let Y=y0;Y<=y1;Y++)for(let k=Y*W2+x0,e=Y*W2+x1;k<=e;k++)for(let j=cnt[k];j<cnt[k+1];j++){const i=ord[j],d=(x[i]-px)**2+(y[i]-py)**2;if(d<=r2)fn(i,d)}};

  // --- poles: a thin vertical string of returns (often only one or two per metre of height) with clear air around its shaft.
  // Read column by column: returns within 0.4 m of an axis must appear at 6 or more different metres of height between 2 and 12 m,
  // and the ring 0.9 to 2 m around the lower shaft must hold fewer returns than the column itself. A wall fails the ring test
  // (the wall carries on beside it), a tree fails it (foliage all round), a roof never fills the column.
  const col=(px,py)=>{const bins=new Uint8Array(13),hs=[];let sx=0,sy=0;around(px,py,.4,i=>{const hh=h[i];if(hh<1.5)return;hs.push(hh);if(hh<12)bins[Math.floor(hh)]=1;sx+=x[i];sy+=y[i]});
    let o=0;for(let b=2;b<12;b++)o+=bins[b];return {o,m:hs.length,sx,sy,hs}};
  const cand=[];
  for(let Y=1;Y<W2-1;Y++)for(let Xc=1;Xc<W2-1;Xc++){const k=Y*W2+Xc;if(cnt[k+1]===cnt[k])continue;
    let ax=(Xc+.5)/2-R,ay=(Y+.5)/2-R,c=col(ax,ay);if(c.o<5)continue;ax=c.sx/c.m;ay=c.sy/c.m;c=col(ax,ay);if(c.o<6)continue;
    if(onBldg(ax,ay))continue;c.hs.sort((p,q)=>p-q);let top=c.hs[0];for(const v of c.hs){if(v-top<=4)top=v;else break}if(top<6||top>27)continue;
    const lim=Math.min(top,9);let ring=0,low=0;around(ax,ay,2,(i,d)=>{const hh=h[i];if(hh<2||hh>lim)return;if(d>=.81)ring++;else if(d<=.16)low++});
    const wk=ring>Math.max(10,2.5*low)?1:0; // crowded shaft (a tree beside it): kept only if it later proves to stand in a row of poles
    // nothing roof-like at its top: a wall or balcony stack ends in a slab of returns, a pole ends in air (arms and wires are few)
    let cap=0;around(ax,ay,3,(i,d)=>{if(d>.25&&h[i]>=top-1.5)cap++});if(cap>=40)continue;cand.push({x:ax,y:ay,top,inner:c.m,ring,wk})}
  // upper shafts: on a busy street the lower pole is often hidden (awnings, trucks, signs) and only the top third is surveyed.
  // Returns within 0.5 m of an axis at 4 or more different metres between 7 and 21 m, with nearly everything near it inside
  // crossarm reach (a tree spreads wider) and no slab at its top. Weak on its own: kept only if it stands in a row of measured poles.
  {const colU=(px,py)=>{const bins=new Uint8Array(22),hs=[];let sx=0,sy=0;around(px,py,.5,i=>{const hh=h[i];if(hh<7||hh>27)return;hs.push(hh);if(hh<21)bins[Math.floor(hh)]=1;sx+=x[i];sy+=y[i]});
      let o=0;for(let b=7;b<21;b++)o+=bins[b];return {o,m:hs.length,sx,sy,hs}};
    for(let Y=1;Y<W2-1;Y++)for(let Xc=1;Xc<W2-1;Xc++){const k=Y*W2+Xc;if(cnt[k+1]===cnt[k])continue;
      let ax=(Xc+.5)/2-R,ay=(Y+.5)/2-R,c=colU(ax,ay);if(c.o<4)continue;ax=c.sx/c.m;ay=c.sy/c.m;c=colU(ax,ay);if(c.o<4||onBldg(ax,ay))continue;
      c.hs.sort((p,q)=>p-q);let top=c.hs[0];for(const v of c.hs){if(v-top<=4)top=v;else break}if(top<9)continue;
      const lo=Math.max(6,top-9);let n16=0,n3=0,cap=0;around(ax,ay,3,(i,d)=>{const hh=h[i];if(hh<lo||hh>top+1)return;n3++;if(d<=2.56)n16++;if(d>.25&&hh>=top-1.5)cap++});
      if(n16<12||n3>1.35*n16||cap>=40)continue;cand.push({x:ax,y:ay,top,inner:c.m,ring:0,wk:1,up:1})}}
  cand.sort((p,q)=>p.wk-q.wk||q.inner-p.inner);const poles=[],cand2=[];
  for(const p of cand)if(!poles.some(q=>(q.x-p.x)**2+(q.y-p.y)**2<2.25))poles.push(p);
  poles.forEach(p=>{p.g=gAt(p.x,p.y)});

  // --- wires: sparse returns hanging over open ground that line up, at a steady height ---
  const cell={};let nq=0;
  // a wire return has clear air right beneath it and almost nothing level with it; a roof is a dense sheet, a tree has returns below
  for(const i of el){const hh=h[i];if(hh<4.6||hh>40)continue;let below=0,slab=0;
    around(x[i],y[i],1,(j,d)=>{const dh=hh-h[j];if(dh>=-.35&&dh<=.35)slab++;else if(dh>.6&&dh<=3.2)below++;else if(dh<-.6&&dh>=-3.2)below+=.5});
    if(below>8||slab>20||(roof||bm)[ci(y[i])*W+ci(x[i])])continue;
    const k=c2(y[i])*W2+c2(x[i]),q=cell[k]||(cell[k]={x:0,y:0,m:0,ix:[]});q.x+=x[i];q.y+=y[i];q.m++;q.ix.push(i)}
  let Q=Object.keys(cell).map(Number).sort((p,q)=>p-q).map(k=>cell[k]);Q.forEach(q=>{q.x/=q.m;q.y/=q.m});
  const bk=q=>Math.floor((q.x+R)/8)+','+Math.floor((q.y+R)/8);
  const runs=[];let seed=12345;const rnd=()=>(seed=(seed*1103515245+12345)&0x7fffffff)/0x7fffffff;
  for(let guard=0;guard<(raw.maxLines||450)&&Q.length>12;guard++){let best=null;
    const B={};Q.forEach(q=>(B[bk(q)]=B[bk(q)]||[]).push(q));
    for(let it=0;it<900;it++){const a=Q[Math.floor(rnd()*Q.length)],bx=Math.floor((a.x+R)/8)+Math.floor(rnd()*5)-2,by=Math.floor((a.y+R)/8)+Math.floor(rnd()*5)-2,nb=B[bx+','+by];if(!nb)continue;
      const b=nb[Math.floor(rnd()*nb.length)],L=Math.hypot(b.x-a.x,b.y-a.y);if(L<5)continue;
      const ux=(b.x-a.x)/L,uy=(b.y-a.y)/L,ts=[];for(const q of Q){const dx=q.x-a.x,dy=q.y-a.y;if(Math.abs(dx*uy-dy*ux)<=.5)ts.push(dx*ux+dy*uy)}
      if(ts.length<12)continue;ts.sort((p,q)=>p-q);let s=0,bs=0,bl=0,be=0;
      for(let i=1;i<=ts.length;i++){if(i===ts.length||ts[i]-ts[i-1]>8){const len=ts[i-1]-ts[s],m=i-s;if(len>=10&&m/len>=.4&&m>bl){bl=m;bs=ts[s];be=ts[i-1]}s=i}}
      if(bl&&(!best||bl>best.m))best={m:bl,ax:a.x,ay:a.y,ux,uy,t0:bs,t1:be}}
    raw.guard=guard+1;
    if(!best||best.m<12)break;
    // refit the line through its cells, then read the returns along it
    {let sx=0,sy=0,m=0,sxx=0,sxy=0,syy=0;const inl=Q.filter(q=>{const dx=q.x-best.ax,dy=q.y-best.ay,t=dx*best.ux+dy*best.uy;return Math.abs(dx*best.uy-dy*best.ux)<=.6&&t>=best.t0-.5&&t<=best.t1+.5});
      inl.forEach(q=>{sx+=q.x;sy+=q.y;m++});sx/=m;sy/=m;inl.forEach(q=>{sxx+=(q.x-sx)**2;sxy+=(q.x-sx)*(q.y-sy);syy+=(q.y-sy)**2});
      const th=.5*Math.atan2(2*sxy,sxx-syy),ux=Math.cos(th),uy=Math.sin(th);let t0=1e9,t1=-1e9;inl.forEach(q=>{const t=(q.x-sx)*ux+(q.y-sy)*uy;if(t<t0)t0=t;if(t>t1)t1=t});
      Object.assign(best,{ax:sx,ay:sy,ux,uy,t0,t1})}
    const mine=[],rest=[];for(const q of Q){const dx=q.x-best.ax,dy=q.y-best.ay,t=dx*best.ux+dy*best.uy,pd=Math.abs(dx*best.uy-dy*best.ux);(pd<=1.3&&t>=best.t0-1&&t<=best.t1+1?mine:rest).push(q)}
    Q=rest;
    // heights along the run: 3 m steps, group returns by height, then follow each height from step to step
    const nbin=Math.max(1,Math.ceil((best.t1-best.t0)/3)),bin=Array.from({length:nbin},()=>[]);
    mine.forEach(q=>q.ix.forEach(i=>{const t=(x[i]-best.ax)*best.ux+(y[i]-best.ay)*best.uy,b=Math.min(nbin-1,Math.max(0,Math.floor((t-best.t0)/3)));bin[b].push([z[i],t,h[i],(x[i]-best.ax)*best.uy-(y[i]-best.ay)*best.ux])}));
    const tracks=[];
    bin.forEach((pts,b)=>{pts.sort((p,q)=>p[0]-q[0]);let s=0;for(let i=1;i<=pts.length;i++){if(i===pts.length||pts[i][0]-pts[i-1][0]>.45){const g=pts.slice(s,i);s=i;
        const mid=g[g.length>>1],node={b,z:mid[0],t:g.reduce((a,p)=>a+p[1],0)/g.length,h:mid[2],o:g.reduce((a,p)=>a+p[3],0)/g.length,m:g.length};
        let tr=null,bd=.6;for(const T of tracks){const l=T[T.length-1];if(l.b===b||b-l.b>3)continue;const d=Math.abs(l.z-node.z);if(d<bd){bd=d;tr=T}}
        if(tr)tr.push(node);else tracks.push([node])}}});
    // a real wire holds a smooth height along its length and accounts for most of the returns near the line; a tree does neither
    const smooth=T=>{const d=[];for(let i=1;i<T.length-1;i++)d.push(Math.abs(T[i].z-(T[i-1].z+T[i+1].z)/2));d.sort((p,q)=>p-q);return !d.length||d[d.length>>1]<=.18};
    const good=tracks.filter(T=>T.length>=5&&T[T.length-1].t-T[0].t>=15&&T.length>=.6*(T[T.length-1].b-T[0].b+1)&&smooth(T));
    const tot=mine.reduce((a,q)=>a+q.m,0),used=good.reduce((a,T)=>a+T.reduce((s,p)=>s+p.m,0),0);
    if(used<.55*tot)continue;
    good.forEach(T=>{
      const hs=T.map(p=>p.h).sort((a,b)=>a-b),os=T.map(p=>p.o).sort((a,b)=>a-b),o=os[os.length>>1];
      runs.push({pts:T.map(p=>[best.ax+p.t*best.ux+o*best.uy,best.ay+p.t*best.uy-o*best.ux,p.z,p.h]),h:hs[hs.length>>1],hmin:hs[0],len:T[T.length-1].t-T[0].t,ax:best.ax,ay:best.ay,ux:best.ux,uy:best.uy})})}
  // floor edges, balconies and ledges of a building (above all one under construction) also read as straight lines in the air.
  // They give themselves away by stacking: many levels on one plan line, a storey apart, or a short line far too high for a pole.
  const fac=[];{const par=runs.map((_,i)=>i),find=i=>par[i]===i?i:(par[i]=find(par[i]));
    const iv=r=>{const a=r.pts[0],b=r.pts[r.pts.length-1];return [a,b]};
    for(let i=0;i<runs.length;i++)for(let j=i+1;j<runs.length;j++){const A=runs[i],B=runs[j];if(Math.abs(A.ux*B.uy-A.uy*B.ux)>.1)continue;
      const [a0,a1]=iv(A),[b0,b1]=iv(B),bm_=[(b0[0]+b1[0])/2,(b0[1]+b1[1])/2];if(Math.abs((bm_[0]-a0[0])*A.uy-(bm_[1]-a0[1])*A.ux)>1.5)continue;
      const ta=[0,(a1[0]-a0[0])*A.ux+(a1[1]-a0[1])*A.uy].sort((p,q)=>p-q),tb=[(b0[0]-a0[0])*A.ux+(b0[1]-a0[1])*A.uy,(b1[0]-a0[0])*A.ux+(b1[1]-a0[1])*A.uy].sort((p,q)=>p-q);
      const ov=Math.min(ta[1],tb[1])-Math.max(ta[0],tb[0]);if(ov>=.5*Math.min(ta[1]-ta[0],tb[1]-tb[0]))par[find(i)]=find(j)}
    const G={};runs.forEach((r,i)=>(G[find(i)]=G[find(i)]||[]).push(r));
    Object.values(G).forEach(g=>{const lv=[];g.map(r=>r.h).sort((p,q)=>p-q).forEach(v=>{if(!lv.length||v-lv[lv.length-1]>1)lv.push(v)});
      const gaps=lv.slice(1).map((v,i)=>v-lv[i]).sort((p,q)=>p-q),med=gaps.length?gaps[gaps.length>>1]:0;
      const regular=lv.length>=4&&med>=2.6&&med<=5&&gaps.every(v=>Math.abs(v-med)<=.25*med);
      if(lv.length>=6||regular||g.some(r=>r.h>20&&r.len<45))g.forEach(r=>{r.fac=1;fac.push(r)})});
    const kept=runs.filter(r=>!r.fac);runs.length=0;runs.push(...kept)}
  const onFac=(px,py)=>fac.some(r=>{const a=r.pts[0],b=r.pts[r.pts.length-1],L=Math.hypot(b[0]-a[0],b[1]-a[1])||1,ux=(b[0]-a[0])/L,uy=(b[1]-a[1])/L,t=(px-a[0])*ux+(py-a[1])*uy;
    return t>=-2&&t<=L+2&&Math.abs((px-a[0])*uy-(py-a[1])*ux)<=2});
  // poles the wires hang from: under each wire, look for a vertical string of returns reaching up to it (trees often hide the lower shaft)
  const occAt=(ax,ay,wh)=>{const lo=Math.max(2,wh-8),nb=Math.ceil(wh-.5-lo),bins=new Uint8Array(nb+1);let m=0;around(ax,ay,.4,i=>{const hh=h[i];if(hh>=lo&&hh<wh-.5){bins[Math.floor(hh-lo)]=1;m++}});let o=0;for(let b=0;b<nb;b++)o+=bins[b];return [o,m,nb]};
  runs.forEach(r=>{const hits=[];for(let j=0;j<r.pts.length-1;j++){const p=r.pts[j],q=r.pts[j+1],L=Math.hypot(q[0]-p[0],q[1]-p[1]);
    for(let s=0;s<L;s+=.5){const f=s/L,bx=p[0]+f*(q[0]-p[0]),by=p[1]+f*(q[1]-p[1]),wh=p[3]+f*(q[3]-p[3]);
      if(wh>24)continue;for(let o=-1;o<=1;o+=.5){let ax=bx+o*r.uy,ay=by-o*r.ux;let [oc,m,nb]=occAt(ax,ay,wh);if(nb<5||oc<Math.min(5,nb-1))continue;
        let sx=0,sy=0,sm=0;around(ax,ay,.5,i=>{if(h[i]>=2&&h[i]<wh-.5){sx+=x[i];sy+=y[i];sm++}});ax=sx/sm;ay=sy/sm;[oc,m,nb]=occAt(ax,ay,wh);if(oc<Math.min(5,nb-1)||wallish(ax,ay))continue;
        // thin: the same test 1.2 m and 1.8 m to either side of the wire finds little
        let side=0;for(const d of [-1.8,-1.2,1.2,1.8])side=Math.max(side,occAt(ax+d*r.uy,ay-d*r.ux,wh)[0]);if(side>oc-2||m<8)continue;
        // and not a wall: the same test 1.5 m and 2.5 m along the wire finds only the wire levels, not a continuous face
        let along=0;for(const d of [-2.5,-1.5,1.5,2.5])along=Math.max(along,occAt(ax+d*r.ux,ay+d*r.uy,wh)[0]);if(along>oc-2)continue;
        let top=wh;around(ax,ay,.6,i=>{if(h[i]>top&&h[i]<=wh+3)top=h[i]});hits.push({x:ax,y:ay,top,inner:m,oc,ratio:99})}}}
    hits.sort((a,b)=>b.oc-a.oc||b.inner-a.inner);const keep=[];for(const p of hits)if(!keep.some(q=>(q.x-p.x)**2+(q.y-p.y)**2<64))keep.push(p);cand2.push(...keep)});
  cand2.sort((a,b)=>b.inner-a.inner);for(const p of cand2){const near=poles.find(q=>(q.x-p.x)**2+(q.y-p.y)**2<4);if(near){near.top=Math.max(near.top,p.top);continue}p.g=gAt(p.x,p.y);poles.push(p)}
  for(let i=poles.length-1;i>=0;i--)if(onFac(poles[i].x,poles[i].y))poles.splice(i,1);
  // a line of returns that hugs a roof edge and has no pole on it is an eave or parapet, not a wire
  {const kept=runs.filter(r=>{let e=0;r.pts.forEach(q=>{if(solid(q[0],q[1]))e++});if(e<=.5*r.pts.length)return true;
    return poles.some(p=>!p.up&&r.pts.some(q=>(q[0]-p.x)**2+(q[1]-p.y)**2<=9))});runs.length=0;runs.push(...kept)}
  // what hangs on each pole: heights where returns bunch up beside the shaft are crossarms, wire attachments or equipment.
  // LiDAR alone calls it a utility pole only on hard evidence: a straight two-sided crossarm, or wire measured coming to it.
  // (A palm is also a thin tall shaft, but its crown is round, not a straight bar. Street lights carry a one-sided arm.)
  poles.forEach(p=>{p.att=[];runs.forEach(r=>{let bd=6.25,bh=0;for(const q of r.pts){const d=(q[0]-p.x)**2+(q[1]-p.y)**2;if(d<bd){bd=d;bh=q[3]}}if(bh&&bh<=p.top+1.5)p.att.push(bh)});
    const hist=new Uint16Array(120),arm={};around(p.x,p.y,1.6,(i,d)=>{const hh=h[i];if(d<.1225||hh<4||hh>p.top+.4)return;const b=Math.floor(hh*2);hist[b]++;(arm[b]=arm[b]||[]).push(i)});
    const pk=[];for(let b=8;b<118;b++){const v=hist[b]+hist[b+1];if(v>=5&&hist[b]>=hist[b-1]&&hist[b]>=hist[b+1])pk.push([(b+.5)/2,v,b])}
    pk.sort((a,b)=>b[1]-a[1]);const lv=[];for(const q of pk){if(lv.length<4&&!lv.some(o=>Math.abs(o[0]-q[0])<1.2))lv.push(q)}
    p.arm=0;p.dir=null;for(const L of lv){const pts=[...(arm[L[2]]||[]),...(arm[L[2]+1]||[])];if(pts.length<6)continue;let sxx=0,sxy=0,syy=0;pts.forEach(i=>{const dx=x[i]-p.x,dy=y[i]-p.y;sxx+=dx*dx;sxy+=dx*dy;syy+=dy*dy});
      const th=.5*Math.atan2(2*sxy,sxx-syy),ux=Math.cos(th),uy=Math.sin(th);let lo=0,hi=0,across=0,along=0;pts.forEach(i=>{const t=(x[i]-p.x)*ux+(y[i]-p.y)*uy,w=(x[i]-p.x)*uy-(y[i]-p.y)*ux;if(t<lo)lo=t;if(t>hi)hi=t;along+=t*t;across+=w*w});
      if(lo<-.45&&hi>.45&&across<.2*along){p.arm=1;p.dir=[-uy,ux];break}} // wires run square to the crossarm
    p.lv=lv.map(q=>q[0]);if(!p.lv.some(v=>p.top-v<1.2))p.lv.push(p.top);p.lv.sort((a,b)=>b-a);
    p.util=!p.wk&&(p.att.length>0||p.arm===1)});
  // poles stand in rows: a shaft on the line through two measured utility poles (within 4 ft of it, all three within 8 ft of each other in height,
  // between them or up to 200 ft beyond) is the next pole in that row, even when trees crowd it or hide its crossarm.
  for(let pass=0,nu=-1;pass<8;pass++){const U=poles.filter(p=>p.util);if(U.length===nu)break;nu=U.length;
    poles.forEach(c=>{if(c.util)return;for(let i=0;i<U.length&&!c.util;i++)for(let j=i+1;j<U.length;j++){const a=U[i],b=U[j],d=Math.hypot(b.x-a.x,b.y-a.y);if(d<15||d>130)continue;
        const ux=(b.x-a.x)/d,uy=(b.y-a.y)/d,t=(c.x-a.x)*ux+(c.y-a.y)*uy;if(t<-60||t>d+60||Math.abs(t)<8||Math.abs(t-d)<8)continue;
        if(Math.abs((c.x-a.x)*uy-(c.y-a.y)*ux)>(t>0&&t<d?1.6:1.2)||Math.abs(c.top-a.top)>2.5||Math.abs(c.top-b.top)>2.5)continue;c.util=true;c.row=1;if(!c.dir)c.dir=[ux,uy];break}})}
  for(let i=poles.length-1;i>=0;i--)if(poles[i].wk&&!poles[i].util)poles.splice(i,1);
  const pin=raw.pin||[0,0],ox=-pin[0],oy=-pin[1],g0=gAt(pin[0],pin[1]),r1=v=>Math.round(v*10)/10;
  // where the survey could not see the ground well (under roofs and heavy canopy), on a 4 m grid, packed as bits
  const NB=Math.ceil(W/4),bits=new Uint8Array(Math.ceil(NB*NB/8));
  for(let by=0;by<NB;by++)for(let bx=0;bx<NB;bx++){let t=0,b=0;for(let Y=by*4;Y<Math.min(W,by*4+4);Y++)for(let Xc=bx*4;Xc<Math.min(W,bx*4+4);Xc++){t++;if(bm[Y*W+Xc]||gn[Y*W+Xc]===0)b++}if(b>=.5*t){const k=by*NB+bx;bits[k>>3]|=1<<(k&7)}}
  // a wire hangs from poles: a run with no measured utility pole on its line (within 4 m of it, up to 15 m past either end)
  // may be a real line whose poles hide under trees, or a canopy, sign or wall edge. It is reported, but as "check", not as a span.
  const anch=r=>{const a=r.pts[0],b=r.pts[r.pts.length-1],L=Math.hypot(b[0]-a[0],b[1]-a[1])||1,ux=(b[0]-a[0])/L,uy=(b[1]-a[1])/L;
    return poles.some(p=>{if(!p.util)return false;const t=(p.x-a[0])*ux+(p.y-a[1])*uy;return t>=-15&&t<=L+15&&Math.abs((p.x-a[0])*uy-(p.y-a[1])*ux)<=4})};
  return {R,ox:r1(ox),oy:r1(oy),src:raw.src,n:raw.n,den:Math.round(raw.n/(4*R*R)),nb:NB,blind:btoa(String.fromCharCode(...bits)),g0:r1(g0),
    poles:poles.map(p=>({x:r1(p.x+ox),y:r1(p.y+oy),top:r1(p.top),g:r1(p.g-g0),util:p.util?1:0,arm:p.arm?1:0,row:p.row?1:0,lv:(p.lv||[]).map(r1),dir:p.dir?[+p.dir[0].toFixed(3),+p.dir[1].toFixed(3)]:null})),
    wires:runs.map(w=>({h:r1(w.h),len:Math.round(w.len),a:anch(w)?1:0,pts:w.pts.map(q=>[r1(q[0]+ox),r1(q[1]+oy),r1(q[2]-g0),r1(q[3])])}))}};

X.load=(lat,lon,area)=>job||(job=(async()=>{const A=area||{cx:0,cy:0,R:120},key=`site3d-lidar18-${(+lat).toFixed(5)},${(+lon).toFixed(5)},${Math.round(A.cx)},${Math.round(A.cy)},${Math.round(A.R)}`;
  try{const c=JSON.parse(localStorage.getItem(key));if(c&&c.t>Date.now()-30*864e5&&c.res){X.res=c.res;X.state='ok';emit();return X.res}}catch(e){}
  X.state='loading';X.pct=0;emit();
  try{const raw=await fetchPoints(+lat+A.cy/111320,+lon+A.cx/111320/Math.cos(lat*RAD),A.R,p=>{X.pct=p;emit()});raw.pin=[-A.cx,-A.cy];X.res=X.detect(raw);X.state='ok';X.note='';try{localStorage.setItem(key,JSON.stringify({t:Date.now(),res:X.res}))}catch(e){}}
  catch(e){X.state='err';X.note=String(e.message||e)}
  emit();return X.res})());
})();
