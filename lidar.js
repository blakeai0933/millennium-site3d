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
  const ec=new Uint16Array(W*W);for(let i=0;i<n;i++)if(c[i]!==2&&h[i]>=2.5)ec[ci(y[i])*W+ci(x[i])]++;
  let bm=new Uint8Array(W*W);for(let k=0;k<W*W;k++)bm[k]=gn[k]===0&&ec[k]>=5?1:0;
  for(let pass=0;pass<2;pass++){const o=bm.slice();for(let Y=1;Y<W-1;Y++)for(let Xc=1;Xc<W-1;Xc++){const k=Y*W+Xc;if(bm[k]&&(bm[k-1]+bm[k+1]+bm[k-W]+bm[k+W]>=1)){o[k-1]=o[k+1]=o[k-W]=o[k+W]=o[k-W-1]=o[k-W+1]=o[k+W-1]=o[k+W+1]=1}}bm=o}
  const solid=(px,py)=>bm[ci(py)*W+ci(px)]===1;
  // above-ground returns bucketed on a 0.5 m grid
  const W2=W*2,c2=v=>{const k=Math.floor((v+R)*2);return k<0?0:k>=W2?W2-1:k},cnt=new Uint32Array(W2*W2+1),el=[];
  for(let i=0;i<n;i++)if(c[i]!==2&&h[i]>=1&&h[i]<=45){el.push(i);cnt[c2(y[i])*W2+c2(x[i])+1]++}
  for(let k=0;k<W2*W2;k++)cnt[k+1]+=cnt[k];
  const ord=new Uint32Array(el.length),fill=cnt.slice(0,W2*W2);for(const i of el)ord[fill[c2(y[i])*W2+c2(x[i])]++]=i;
  const around=(px,py,r,fn)=>{const x0=c2(px-r),x1=c2(px+r),y0=c2(py-r),y1=c2(py+r),r2=r*r;
    for(let Y=y0;Y<=y1;Y++)for(let k=Y*W2+x0,e=Y*W2+x1;k<=e;k++)for(let j=cnt[k];j<cnt[k+1];j++){const i=ord[j],d=(x[i]-px)**2+(y[i]-py)**2;if(d<=r2)fn(i,d)}};

  // --- poles: a thin vertical string of returns with clear air around its shaft ---
  const cand=[];
  for(let Y=1;Y<W2-1;Y++)for(let Xc=1;Xc<W2-1;Xc++){const k=Y*W2+Xc;let m=0;for(let j=cnt[k];j<cnt[k+1];j++){const hh=h[ord[j]];if(hh>=2&&hh<=5)m++}
    if(m<2)continue;let ax=(Xc+.5)/2-R,ay=(Y+.5)/2-R;if(solid(ax,ay))continue;
    for(let it=0;it<2;it++){let sx=0,sy=0,sm=0;around(ax,ay,.6,i=>{if(h[i]>=2&&h[i]<=5.5){sx+=x[i];sy+=y[i];sm++}});if(sm){ax=sx/sm;ay=sy/sm}}
    const hs=[];around(ax,ay,.45,i=>hs.push(h[i]));hs.sort((a,b)=>a-b);
    let top=0,started=false;for(const v of hs){if(!started){if(v<=3.5){started=true;top=v}}else if(v-top<=2.5)top=v;else break}
    if(top<5.5)continue;const hi=Math.max(4,top-2);
    let inner=0,ann=0,rr=0;const bins=new Uint8Array(40);
    around(ax,ay,1.6,(i,d)=>{const hh=h[i];if(hh<2||hh>hi)return;if(d<=.2025){inner++;rr+=d;bins[Math.floor((hh-2)/1.5)]=1}else if(d>=.49)ann++});
    const nb=Math.max(1,Math.ceil((hi-2)/1.5));let occ=0;for(let b=0;b<nb;b++)occ+=bins[b];
    if(inner<4||occ/nb<.6||Math.sqrt(rr/inner)>.3)continue;
    const ratio=(inner/.64)/(ann/6.5+.15);if(ratio<4)continue;
    cand.push({x:ax,y:ay,top,inner,ratio})}
  cand.sort((a,b)=>b.inner-a.inner);const poles=[],cand2=[];
  for(const p of cand)if(!poles.some(q=>(q.x-p.x)**2+(q.y-p.y)**2<4))poles.push(p);
  poles.forEach(p=>{let t=p.top;around(p.x,p.y,.6,i=>{if(h[i]>t&&h[i]-p.top<=2.5)t=h[i]});p.top=t;p.g=gAt(p.x,p.y)});

  // --- wires: sparse returns hanging over open ground that line up, at a steady height ---
  const cell={};let nq=0;
  for(const i of el){const hh=h[i];if(hh<4.2||hh>40)continue;const k1=ci(y[i])*W+ci(x[i]);if(gn[k1]<2||bm[k1])continue;
    const k=c2(y[i])*W2+c2(x[i]);let hiN=0;for(let j=cnt[k];j<cnt[k+1];j++)if(h[ord[j]]>=2.5)hiN++;if(hiN>7)continue;
    const q=cell[k]||(cell[k]={x:0,y:0,m:0,ix:[]});q.x+=x[i];q.y+=y[i];q.m++;q.ix.push(i)}
  let Q=Object.values(cell);Q.forEach(q=>{q.x/=q.m;q.y/=q.m});
  const bk=q=>Math.floor((q.x+R)/8)+','+Math.floor((q.y+R)/8);
  const runs=[];let seed=12345;const rnd=()=>(seed=(seed*1103515245+12345)&0x7fffffff)/0x7fffffff;
  for(let guard=0;guard<160&&Q.length>12;guard++){let best=null;
    const B={};Q.forEach(q=>(B[bk(q)]=B[bk(q)]||[]).push(q));
    for(let it=0;it<900;it++){const a=Q[Math.floor(rnd()*Q.length)],bx=Math.floor((a.x+R)/8)+Math.floor(rnd()*5)-2,by=Math.floor((a.y+R)/8)+Math.floor(rnd()*5)-2,nb=B[bx+','+by];if(!nb)continue;
      const b=nb[Math.floor(rnd()*nb.length)],L=Math.hypot(b.x-a.x,b.y-a.y);if(L<5)continue;
      const ux=(b.x-a.x)/L,uy=(b.y-a.y)/L,ts=[];for(const q of Q){const dx=q.x-a.x,dy=q.y-a.y;if(Math.abs(dx*uy-dy*ux)<=.5)ts.push(dx*ux+dy*uy)}
      if(ts.length<12)continue;ts.sort((p,q)=>p-q);let s=0,bs=0,bl=0,be=0;
      for(let i=1;i<=ts.length;i++){if(i===ts.length||ts[i]-ts[i-1]>8){const len=ts[i-1]-ts[s],m=i-s;if(len>=10&&m/len>=.4&&m>bl){bl=m;bs=ts[s];be=ts[i-1]}s=i}}
      if(bl&&(!best||bl>best.m))best={m:bl,ax:a.x,ay:a.y,ux,uy,t0:bs,t1:be}}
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
    const smooth=T=>{const m=T.length,t0=T[0].t,A=[[0,0,0],[0,0,0],[0,0,0]],B=[0,0,0];T.forEach(p=>{const u=p.t-t0,v=[1,u,u*u];for(let i=0;i<3;i++){B[i]+=v[i]*p.z;for(let j=0;j<3;j++)A[i][j]+=v[i]*v[j]}});
      for(let i=0;i<3;i++){let pv=i;for(let r=i+1;r<3;r++)if(Math.abs(A[r][i])>Math.abs(A[pv][i]))pv=r;[A[i],A[pv]]=[A[pv],A[i]];[B[i],B[pv]]=[B[pv],B[i]];if(Math.abs(A[i][i])<1e-9)return m<4;
        for(let r=i+1;r<3;r++){const f=A[r][i]/A[i][i];B[r]-=f*B[i];for(let j=i;j<3;j++)A[r][j]-=f*A[i][j]}}
      const q=[0,0,0];for(let i=2;i>=0;i--){let v=B[i];for(let j=i+1;j<3;j++)v-=A[i][j]*q[j];q[i]=v/A[i][i]}
      let e=0;T.forEach(p=>{const u=p.t-t0;e+=(p.z-q[0]-q[1]*u-q[2]*u*u)**2});return Math.sqrt(e/m)<=.2};
    const good=tracks.filter(T=>T.length>=4&&T[T.length-1].t-T[0].t>=10&&T.length>=.6*(T[T.length-1].b-T[0].b+1)&&smooth(T));
    const tot=mine.reduce((a,q)=>a+q.m,0),used=good.reduce((a,T)=>a+T.reduce((s,p)=>s+p.m,0),0);
    if(used<.55*tot)continue;
    good.forEach(T=>{
      const hs=T.map(p=>p.h).sort((a,b)=>a-b),os=T.map(p=>p.o).sort((a,b)=>a-b),o=os[os.length>>1];
      runs.push({pts:T.map(p=>[best.ax+p.t*best.ux+o*best.uy,best.ay+p.t*best.uy-o*best.ux,p.z,p.h]),h:hs[hs.length>>1],hmin:hs[0],len:T[T.length-1].t-T[0].t,ax:best.ax,ay:best.ay,ux:best.ux,uy:best.uy})})}
  // poles the wires hang from: under each wire, look for a vertical string of returns reaching up to it (trees often hide the lower shaft)
  const seen=new Set();
  runs.forEach(r=>{for(let j=0;j<r.pts.length;j++){const q=r.pts[j],p0=r.pts[Math.max(0,j-1)],p1=r.pts[Math.min(r.pts.length-1,j+1)],sl=Math.hypot(p1[0]-p0[0],p1[1]-p0[1])||1;
    for(let s=-1.5;s<=1.5;s+=.5)for(let o=-1.5;o<=1.5;o+=.5){let ax=q[0]+s*(p1[0]-p0[0])/sl+o*r.uy,ay=q[1]+s*(p1[1]-p0[1])/sl-o*r.ux;const key=c2(ay)*W2+c2(ax);if(seen.has(key))continue;seen.add(key);
      const wh=q[3],col=[];around(ax,ay,.5,i=>{if(h[i]<=wh+2.5)col.push(i)});if(col.length<5)continue;
      let sx=0,sy=0;col.forEach(i=>{sx+=x[i];sy+=y[i]});ax=sx/col.length;ay=sy/col.length;if(solid(ax,ay))continue;
      const hs=[];let rr=0;around(ax,ay,.4,(i,d)=>{if(h[i]<=wh+2.5&&h[i]>=1.5){hs.push(h[i]);rr+=d}});if(hs.length<5||Math.sqrt(rr/hs.length)>.28)continue;hs.sort((a,b)=>a-b);
      // walk down from the wire: the string must be continuous for at least 4.5 m (15 ft) below it
      let lo=hs[hs.length-1];if(lo<wh-1.2)continue;for(let i=hs.length-2;i>=0;i--){if(lo-hs[i]<=2.2)lo=hs[i];else break}
      const top=hs[hs.length-1];if(top-lo<4.5)continue;
      // and it must be thin: clear air beside it over that stretch, away from the wire heights
      let inner=0,ann=0;around(ax,ay,1.6,(i,d)=>{const hh=h[i];if(hh<lo||hh>wh-1.5)return;if(d<=.2025)inner++;else if(d>=.64)ann++});
      if(inner<4||(inner/.64)/(ann/6+.15)<3)continue;
      cand2.push({x:ax,y:ay,top,inner:hs.length,ratio:99,lo})}}});
  cand2.sort((a,b)=>b.inner-a.inner);for(const p of cand2){const near=poles.find(q=>(q.x-p.x)**2+(q.y-p.y)**2<4);if(near){near.top=Math.max(near.top,p.top);continue}p.g=gAt(p.x,p.y);poles.push(p)}
  // a pole that wires come to is a utility pole; one that stands alone is a light, signal or flag pole (or a palm)
  poles.forEach(p=>{p.att=[];runs.forEach(r=>{let bd=6.25,bh=0;for(const q of r.pts){const d=(q[0]-p.x)**2+(q[1]-p.y)**2;if(d<bd){bd=d;bh=q[3]}}if(bh&&bh<=p.top+1.5)p.att.push(bh)});p.att.sort((a,b)=>b-a);p.util=p.att.length>0});
  return {poles,wires:runs,R,src:raw.src,n:raw.n,gAt,h}};

X.dbg=(cx=0,cy=0,span=240,S=560)=>{const r=X.res,raw=X.raw;let cv=document.getElementById('dbgc');if(!cv){cv=document.createElement('canvas');cv.id='dbgc';cv.style.cssText='position:fixed;left:0;top:0;z-index:99999;background:#111';document.body.appendChild(cv)}cv.width=cv.height=S;
 const g=cv.getContext('2d'),k=S/span,px=x=>(x-cx+span/2)*k,py=y=>S-(y-cy+span/2)*k;g.fillStyle='#111';g.fillRect(0,0,S,S);
 const img=g.getImageData(0,0,S,S),d=img.data;
 for(let i=0;i<raw.n;i++){const X_=Math.round(px(raw.x[i])),Y_=Math.round(py(raw.y[i]));if(X_<0||Y_<0||X_>=S||Y_>=S)continue;const hh=r.h[i],o=(Y_*S+X_)*4;if(raw.c[i]===2){if(d[o]<40){d[o]=d[o+1]=d[o+2]=38}}else{const v=Math.min(255,60+hh*8);if(v>d[o+1]){d[o]=hh>4?v*.4:v*.2;d[o+1]=v*.8;d[o+2]=hh<4?v:v*.3}}}
 g.putImageData(img,0,0);
 r.wires.forEach(w=>{g.strokeStyle=w.h>=8.5?'#ff3b30':w.h>=6.2?'#ffb020':'#4db8ff';g.lineWidth=2;g.beginPath();w.pts.forEach((p,i)=>i?g.lineTo(px(p[0]),py(p[1])):g.moveTo(px(p[0]),py(p[1])));g.stroke()});
 r.poles.forEach(p=>{g.strokeStyle=p.util?'#fff':'#f0f';g.lineWidth=2;g.beginPath();g.arc(px(p.x),py(p.y),p.util?7:4,0,7);g.stroke()});
 g.strokeStyle='#0ff';g.beginPath();g.arc(px(0),py(0),4,0,7);g.stroke();return 'ok'};
X.sum=()=>{const r=X.res;return JSON.stringify({poles:r.poles.length,util:r.poles.filter(p=>p.util).length,wires:r.wires.length,
 pl:r.poles.filter(p=>p.util).map(p=>[Math.round(p.x),Math.round(p.y),'top'+Math.round(p.top*3.28),p.inner,p.att.map(a=>Math.round(a*3.28)).join('/')].join(',')),
 wl:r.wires.map(w=>[Math.round(w.pts[0][0]),Math.round(w.pts[0][1]),'>',Math.round(w.pts.at(-1)[0]),Math.round(w.pts.at(-1)[1]),'h'+Math.round(w.h*3.28),'L'+Math.round(w.len)].join(' '))})};

X.load=(lat,lon,R=120)=>job||(job=(async()=>{X.state='loading';X.pct=0;emit();
  try{const raw=await fetchPoints(lat,lon,R,p=>{X.pct=p;emit()});X.raw=raw;X.res=X.detect?X.detect(raw):null;X.state='ok';X.note=''}
  catch(e){X.state='err';X.note=String(e.message||e)}
  emit();return X.res})());
})();
