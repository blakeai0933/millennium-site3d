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

X.load=(lat,lon,R=120)=>job||(job=(async()=>{X.state='loading';X.pct=0;emit();
  try{const raw=await fetchPoints(lat,lon,R,p=>{X.pct=p;emit()});X.raw=raw;X.res=X.detect?X.detect(raw):null;X.state='ok';X.note=''}
  catch(e){X.state='err';X.note=String(e.message||e)}
  emit();return X.res})());
})();
