// Map key used by every Site Viewer tab: explains the colors and symbols drawn on the map.
// mapKey(host, id, groups) where groups = [[title, [[swatchHtml, label], ...]], ...]; returns the element.
(()=>{
const css=`
.key{position:absolute;left:max(10px,env(safe-area-inset-left));bottom:28px;z-index:4;background:rgba(14,21,27,.92);color:#e8eef3;border:1px solid #35444f;border-radius:8px;font-size:11.5px;max-width:min(280px,calc(100% - 80px));max-height:calc(100% - 60px);overflow:auto;box-shadow:0 4px 16px rgba(0,0,0,.35)}
.key>button{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;border:0;background:none;color:inherit;font:700 10.5px system-ui,sans-serif;letter-spacing:.09em;text-transform:uppercase;padding:7px 10px;cursor:pointer}
.key>button svg{width:13px;height:13px;fill:none;stroke:currentColor;stroke-width:2.2;transition:transform .15s}.key.closed>button svg{transform:rotate(180deg)}
.key.closed .kb{display:none}.key .kb{padding:0 10px 8px;display:grid;gap:3px}
.key .kg{font-size:9.5px;letter-spacing:.09em;text-transform:uppercase;color:#9fb0bf;margin-top:5px}
.key .kr{display:flex;align-items:center;gap:7px;line-height:1.3}.key .kr>i{flex:0 0 auto;display:inline-block}
.key .note{color:#9fb0bf;font-size:10.5px;margin-top:3px}
.polebox{position:absolute;left:max(10px,env(safe-area-inset-left));top:10px;z-index:6;max-width:min(270px,calc(100% - 80px));background:rgba(14,21,27,.95);color:#e8eef3;border:1px solid #35444f;border-left:4px solid #d9661f;border-radius:8px;padding:8px 26px 8px 10px;font-size:12px;line-height:1.45;box-shadow:0 6px 20px rgba(0,0,0,.4)}
.polebox>button{position:absolute;top:2px;right:4px;border:0;background:none;color:#9fb0bf;font-size:16px;cursor:pointer}
.polebox .pacts{display:flex;flex-wrap:wrap;gap:6px;margin-top:7px}.polebox .pacts button{border:1px solid #4a5b67;background:#1d2a33;color:#e8eef3;border-radius:6px;font:600 12px system-ui,sans-serif;padding:6px 9px;cursor:pointer}
@media (max-width:760px){.key{bottom:10px;font-size:11px}}
`;
const S={
  ln:(c,st,w)=>`<i style="width:22px;height:0;border-top:${w||3}px ${st||'solid'} ${c}"></i>`,
  dot:(c,b)=>`<i style="width:10px;height:10px;border-radius:50%;background:${c};${b?'border:1.5px solid '+b:''}"></i>`,
  ring:(c,st,fill)=>`<i style="width:12px;height:12px;border-radius:50%;border:1.5px ${st||'solid'} ${c};background:${fill||'transparent'}"></i>`,
  sq:(c,b)=>`<i style="width:10px;height:10px;border-radius:2px;background:${c};${b?'border:1.5px solid '+b:''}"></i>`,
  bar:c=>`<i style="width:4px;height:14px;margin:0 9px;background:${c};border-radius:1px"></i>`
};
window.KEYSW=S;
// pole symbol (same look as the bid map): colored disc, white crossarm; towers get a triangle
window.POLEICON=(c,tower)=>'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="-20 -20 40 40"><circle r="15" fill="${c}" stroke="#fff" stroke-width="3.5"/>${tower?'<path d="M0 -9L8 7H-8Z M-4 1H4" fill="none" stroke="#fff" stroke-width="2.6" stroke-linejoin="round"/>':'<path d="M0 10V-10M-8 -5.5H8M-5 -1H5" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round"/>'}</svg>`);
window.POLECOL=(dft,reach)=>dft<=reach+20?'#e0312b':dft<=300?'#f2b01e':'#d9661f';
// p = [dx, dy, kind, poleNumber, kV, transformer, owner, circuit] in metres from the site pin
const SRC={L:'USGS LiDAR (measured)','':'OpenStreetMap',f:'OCFA pole inspection list',y:'street photos (Mapillary, computer-detected)'};
// p[9], when poles.js has cross-checked the pole: {src:[sources], al:position allowance in metres, ys:last seen in street photos, live}
window.poleHtml=(p,reach)=>{const [dx,dy,k,r,kv,tx,op,ckt,src]=p,m=p[9]&&typeof p[9]==='object'&&Array.isArray(p[9].src)?p[9]:null,d=Math.round(Math.hypot(dx,dy)*3.28084),a=Math.atan2(dx,dy)*180/Math.PI,dir=['N','NE','E','SE','S','SW','W','NW'][Math.round(((a+360)%360)/45)%8];
  const e=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const ft=v=>Math.round(v*3.28084),lv=m&&m.lv&&m.lv.length?m.lv:null;
  // a redrawn pole: shaft to its measured height, a crossarm at each level where LiDAR found wires or hardware
  const sk=m&&m.top&&!m.weak?(()=>{const H=140,s=(H-26)/Math.max(m.top,9),y=v=>H-10-v*s,L=(lv||[]).map(v=>({v,y:y(v)}));for(let i=1;i<L.length;i++)L[i].ty=Math.max(L[i].y,(L[i-1].ty||L[i-1].y)+12);
    const nm=v=>v>=8.5?'upper power':v>=6.2?'lower power':'phone / cable',cl=v=>v>=8.5?'#ff5a36':v>=6.2?'#ffb020':'#4db8ff';
    return `<svg viewBox="0 0 190 ${H}" width="190" height="${H}" style="display:block;margin:6px 0" role="img" aria-label="Pole elevation"><line x1="6" y1="${H-10}" x2="184" y2="${H-10}" stroke="#5b6b78"/><line x1="34" y1="${H-10}" x2="34" y2="${y(m.top)}" stroke="#b98a4a" stroke-width="4" stroke-linecap="round"/>${L.map(o=>`<line x1="16" y1="${o.y}" x2="52" y2="${o.y}" stroke="${cl(o.v)}" stroke-width="3" stroke-linecap="round"/><line x1="52" y1="${o.y}" x2="62" y2="${(o.ty||o.y)}" stroke="#5b6b78"/><text x="65" y="${(o.ty||o.y)+4}" font-size="11" fill="#dbe4ea">${ft(o.v)} ft · ${nm(o.v)}</text>`).join('')}<text x="34" y="${y(m.top)-5}" font-size="11" fill="#fff" text-anchor="middle">${ft(m.top)} ft</text></svg>`})():'';
  if(m&&m.weak)return [`<b>Unconfirmed pole</b>`,`${d} ft ${dir} of the site pin`,m.weak==='light'?`LiDAR shows a pole here${m.top?` about ${ft(m.top)} ft tall`:''} with <b>no crossarm</b>: most likely a street light, signal or sign pole.`:'A street photo or map reported a pole here, but the LiDAR survey shows <b>no pole</b> at this spot. It may be a light or sign seen from the road, a tree trunk, or a pole removed since.',`<span style="color:#9fb0bf">Listed as something to check, not as a confirmed conflict. Open Street View to look.</span>`].join('<br>');
  return [`<b>${k==='t'?'Transmission tower':'Utility pole'}${r?' #'+e(r):''}</b>${op?' · '+e(op):''}`,
    m&&m.hid?'LiDAR cannot see this spot (trees or a building overhead), so this pole is <b>not checked</b> against the survey.':'',
    m&&m.top?`<b style="color:#7fd28d">Measured in LiDAR</b>: ${ft(m.top)} ft tall${lv?`, wires or hardware at ${lv.map(ft).join(', ')} ft above ground`:''}.${sk}`:'',
    (ckt||kv)?`Carries ${ckt?'SCE circuit '+e(ckt)+' ':''}${kv?kv+' kV':''}`:'',tx?'Has a transformer':'',
    `${d} ft ${dir} of the site pin${d<=reach+20?` — <b style="color:#ff6b62">inside the ${reach} ft reach + 20 ft clearance</b>`:d<=300?' — within 300 ft':''}`,
    m?`${m.src.length>1?`<b style="color:#7fd28d">Confirmed by ${m.src.length} sources</b>`:'<b>1 source</b>'}: ${m.src.map(x=>SRC[x]||SRC['']).join(' + ')}. Allow ±${Math.round((m.al||4.5)*3.28084)} ft on its position.`:'',
    m&&m.ys?`Last seen in street photos ${new Date(m.ys).toLocaleDateString([],{month:'short',year:'numeric'})}${m.nd>1?` (spotted on ${m.nd} passes)`:''}${m.src.length===1&&m.src[0]==='y'?' — <b>not on the utility or street maps</b>':''}`:'',
    `<span style="color:#9fb0bf">${m?'':`Source: ${SRC[src]||SRC['']}. `}Verify on site.</span>`].filter(Boolean).join('<br>')};
window.poleBox=(host,html)=>{let el=host.querySelector('.polebox');if(!el){el=document.createElement('div');el.className='polebox';host.appendChild(el)}
  el.innerHTML=`<button type="button" aria-label="Close">×</button>${html}`;el.hidden=false;el.firstChild.onclick=()=>{el.hidden=true}};
window.mapKey=(host,id,groups,note)=>{
  if(!document.getElementById('keycss')){const s=document.createElement('style');s.id='keycss';s.textContent=css;document.head.appendChild(s)}
  let el=document.getElementById(id);if(el)el.remove();
  el=document.createElement('div');el.className='key';el.id=id;
  let open=true;try{const v=localStorage.getItem('site3d-key-open');open=v==null?!matchMedia('(max-width:760px)').matches:v==='1'}catch(e){}
  el.classList.toggle('closed',!open);
  el.innerHTML=`<button type="button" aria-expanded="${open}"><span>Map key</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg></button><div class="kb">${groups.map(([t,rows])=>`<div class="kg">${t}</div>${rows.map(([sw,l])=>`<div class="kr">${sw}<span>${l}</span></div>`).join('')}`).join('')}${note?`<div class="note">${note}</div>`:''}</div>`;
  el.firstChild.onclick=()=>{const c=el.classList.toggle('closed');el.firstChild.setAttribute('aria-expanded',!c);try{localStorage.setItem('site3d-key-open',c?'0':'1')}catch(e){}};
  host.appendChild(el);return el};
// the site hazards drawn on the satellite, truck route and 3D tabs
window.siteKeyGroups=(reach,extra,o)=>{const s=S;o=o||{};return [
  ['Crane',[[s.ring('#e0312b','solid','rgba(224,49,43,.15)'),`Crane reach (${reach} ft from the site pin)`],[s.ring(o.solid?'rgba(224,49,43,.7)':'#e0312b',o.solid?'solid':'dashed'),'Reach + 20 ft power-line clearance (OSHA)']]],
  ['Measured in LiDAR',[[s.ln('#ff5a36'),'Wire, upper power level (about 28 ft up and higher)'],[s.ln('#ffb020'),'Wire, lower power level (about 20 to 28 ft up)'],[s.ln('#4db8ff'),'Wire, phone / cable level (under about 20 ft)'],[s.ln('#ff5a36','dashed'),'Span between two measured poles (dashed)'],[s.ln('#35d0e0','dashed'),'Lot outline (county parcel); search reaches 500 ft beyond it'],[`<i><img src="${POLEICON('#7d8a95')}" width="10" height="10" alt=""></i>`,'Reported pole LiDAR does not show as a utility pole (still listed to check)']]],
  ['Overhead power',[[s.ln('#e0312b'),'Line inside the clearance — danger'],[s.ln('#f07a1a'),'Line 60 kV and up (transmission)'],[s.ln('#ffcf33'),'Line under 60 kV or voltage unknown'],[s.ln('#8a97a3','dashed'),'Circuit, overhead not confirmed'],[`<i><img src="${POLEICON('#d9661f')}" width="14" height="14" alt=""></i>`,'Utility pole (tap for details)'],[`<i><img src="${POLEICON('#f2b01e')}" width="14" height="14" alt=""></i>`,'Pole within 300 ft'],[`<i><img src="${POLEICON('#e0312b')}" width="14" height="14" alt=""></i>`,'Pole inside the clearance'],...(o.rings?[[s.ring('#f2b01e','solid'),'Ring: where the pole may really stand (2 sources agree, ±10 ft)'],[s.ring('#f2b01e','dashed'),'Dashed ring: 1 source only (±15 to 20 ft)'],[s.ln('#ffcf33','dashed'),'Circuit with poles along it — likely overhead'],[s.ln('#e6edf2','dotted'),'Likely span between poles (not on any map)']]:[]),...(o.ug?[[s.ln('#9b6bff','dotted'),'Underground (not a crane hazard; call 811 before digging)']]:[])]],
  ...(extra||[])]};
})();
