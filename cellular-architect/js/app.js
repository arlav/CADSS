/**
 * app.js
 * UI orchestration for Cellular Architect 3D.
 * Wires together ca-engine.js, topology.js, render.js, export.js.
 *
 * Load order in index.html:
 *   ca-engine.js → topology.js → render.js → export.js → app.js
 */

'use strict';

// ── UI state ───────────────────────────────────────────────────────────
let view='axo';     // 'axo' | 'plan' | 'sec'
let zsl=0;          // current Z slice shown in plan view
let spt=VOID;       // selected paint type
let showS=true;     // show structural overlays
let showG=true;     // show graph edges
let running=false;
let ival=null;
let spd=500;
let painting=false;

// ─────────────────────────────────────────────────────────────────────────
//  FULL UPDATE — run after every state change
// ─────────────────────────────────────────────────────────────────────────
function fullUpdate(){
  derive();
  buildGraph();
  calcSigs();
  calcParams();
  render();
  updStatus();
  updHdr();
  updStrucUI();
  updTopoUI();
  updAdjPre();
}

// ─────────────────────────────────────────────────────────────────────────
//  STEP / RUN LOOP
// ─────────────────────────────────────────────────────────────────────────
function stepOnce(){
  step();   // ca-engine: includes assertCores() post-step
  fullUpdate();
  logG();
}

function toggleRun(){
  running=!running;
  const b=document.getElementById('bRun');
  if(running){
    b.textContent='⏸ Pause'; b.classList.add('on');
    ival=setInterval(stepOnce,spd);
  } else {
    b.textContent='▶ Run'; b.classList.remove('on');
    clearInterval(ival);
  }
}

// ─────────────────────────────────────────────────────────────────────────
//  GRID ACTIONS
// ─────────────────────────────────────────────────────────────────────────
function doRandomize(){
  randomize();   // ca-engine: preserves cores
  fullUpdate();
  log('ok',`Random ${GX}x${GY}x${GZ}  ρ=${Math.round(countAlive()/(GX*GY*GZ)*100)}%`);
}

function doClear(){
  clearGrid();   // ca-engine: preserves cores
  fullUpdate();
  log('warn','Cleared — circulation cores retained');
}

function rebuildGrid(){
  if(running){clearInterval(ival);running=false;document.getElementById('bRun').textContent='▶ Run';document.getElementById('bRun').classList.remove('on');}
  const nx=Math.max(4,Math.min(60,parseInt(document.getElementById('inX').value)||12));
  const ny=Math.max(4,Math.min(60,parseInt(document.getElementById('inY').value)||12));
  const nz=Math.max(2,Math.min(79,parseInt(document.getElementById('inZ').value)||8));
  GX=nx; GY=ny; GZ=nz;
  alloc(); _ng=null; gen=0;
  const rz=document.getElementById('rZ'); rz.max=GZ-1; rz.value=0; zsl=0;
  document.getElementById('vZ').textContent='0';
  buildZUI(); seed();
  fullUpdate();
  document.getElementById('glbl').textContent=`UNIVERSE ${GX}×${GY}×${GZ}`;
  document.getElementById('cDim').textContent=`${GX}×${GY}×${GZ}`;
  log('ok',`Rebuilt ${GX}×${GY}×${GZ} — ${countCores()} circulation cores locked`);
}

// ─────────────────────────────────────────────────────────────────────────
//  STATUS AND HEADER
// ─────────────────────────────────────────────────────────────────────────
function countAlive(){
  let n=0; for(let i=0;i<grid.length;i++) if(grid[i]!==VOID) n++; return n;
}

function updStatus(){
  let p=0,c=0,s=0,v=0;
  for(let i=0;i<grid.length;i++){
    if(grid[i]===PROG)p++; else if(grid[i]===CIRC)c++; else if(grid[i]===SERV)s++; else v++;
  }
  document.getElementById('sbP').textContent=p;
  document.getElementById('sbC').textContent=c;
  document.getElementById('sbX').textContent=s;
  document.getElementById('sbV').textContent=v;
  document.getElementById('sbSl').textContent=slabs.length;
  document.getElementById('sbCo').textContent=cols.length;
  document.getElementById('sbBe').textContent=beams.length;
  document.getElementById('sbWa').textContent=walls.length;
  document.getElementById('sbN').textContent=graphData.nodes.length;
  document.getElementById('sbE').textContent=graphData.edges.length;
  document.getElementById('sbCp').textContent=(graphData.stats||{c:0}).c;
}

function updHdr(){
  const a=countAlive();
  document.getElementById('hG').textContent=String(gen).padStart(3,'0');
  document.getElementById('hA').textContent=a;
  document.getElementById('hD').textContent=Math.round(a/(GX*GY*GZ)*100)+'%';
  document.getElementById('hSl').textContent=slabs.length;
  document.getElementById('hCo').textContent=cols.length;
  document.getElementById('hN').textContent=graphData.nodes.length;
  document.getElementById('hE').textContent=graphData.edges.length;
  document.getElementById('cG').textContent=String(gen).padStart(3,'0');
  document.getElementById('cDim').textContent=`${GX}×${GY}×${GZ}`;
}

function updStrucUI(){
  document.getElementById('cSl').textContent=slabs.length+' slabs';
  document.getElementById('cCo').textContent=cols.length+' cols';
  document.getElementById('cBe').textContent=beams.length+' beams';
  document.getElementById('stSt').innerHTML=[
    {l:'Slabs',v:slabs.length,c:'var(--slab)'},{l:'Columns',v:cols.length,c:'var(--col)'},
    {l:'Beams',v:beams.length,c:'var(--beam)'},{l:'Walls',v:walls.length,c:'var(--wall)'},
  ].map(s=>`<div class="ssi"><div class="ssil">${s.l}</div><div class="ssiv" style="color:${s.c}">${s.v}</div></div>`).join('');
}

function updTopoUI(){
  const st=graphData.stats||{c:0,avg:'0'};
  document.getElementById('tg').innerHTML=[
    {l:'Space cells',v:graphData.nodes.length},{l:'Adj edges',v:graphData.edges.length},
    {l:'Slabs',v:slabs.length},{l:'Columns',v:cols.length},
    {l:'Components',v:st.c},{l:'Avg degree',v:st.avg},
    {l:'Circ cores',v:countCores()+' cols'},{l:'Vol m³',v:(GX*CM*GY*CM*GZ*ZM).toFixed(0)},
  ].map(s=>`<div class="ts"><div class="tsl">${s.l}</div><div class="tsv">${s.v}</div></div>`).join('');
}

function updAdjPre(){
  const es=graphData.edges;
  document.getElementById('ap').innerHTML=es.slice(0,6).map(e=>{
    const fc=SCOLORS[e.from_space==='Programme'?1:e.from_space==='Circulation'?2:e.from_space==='Service'?3:0];
    const tc=SCOLORS[e.to_space==='Programme'?1:e.to_space==='Circulation'?2:e.to_space==='Service'?3:0];
    return `<span style="color:${fc}">${e.from_space.slice(0,3)}</span>`+
           `<span style="color:var(--mu)">&nbsp;[${e.structural_face}]&nbsp;</span>`+
           `<span style="color:${tc}">${e.to_space.slice(0,3)}</span>`+
           `<span style="color:var(--mu);font-size:6px"> ${e.semantic}</span>`;
  }).join('<br>')||'<span>&#8212;</span>';
}

// ─────────────────────────────────────────────────────────────────────────
//  LOG
// ─────────────────────────────────────────────────────────────────────────
function log(t,m){
  const el=document.getElementById('lg');
  const cls={ok:'lok',warn:'lw',gen:'lg'}[t]||'';
  const d=document.createElement('div');
  d.innerHTML=`<span class="${cls}">G${String(gen).padStart(3,'0')}</span> ${m}`;
  el.insertBefore(d,el.firstChild);
  while(el.children.length>24) el.removeChild(el.lastChild);
}
function logG(){log('gen',`spaces:${countAlive()} sl:${slabs.length} co:${cols.length} n:${graphData.nodes.length}`);}

// ─────────────────────────────────────────────────────────────────────────
//  CONTROL SYNC
// ─────────────────────────────────────────────────────────────────────────
function syncR(){
  rB=+document.getElementById('rB').value;
  rSn=+document.getElementById('rSn').value;
  rSx=+document.getElementById('rSx').value;
  document.getElementById('rvB').textContent=rB;
  document.getElementById('rvSn').textContent=rSn;
  document.getElementById('rvSx').textContent=rSx;
}
function syncA(){
  aniso[0]=+document.getElementById('aRA').value/10;
  aniso[1]=+document.getElementById('aRB').value/10;
  aniso[2]=+document.getElementById('aRC').value/10;
  aniso[3]=+document.getElementById('aRD').value/10;
  document.getElementById('aA').textContent=aniso[0].toFixed(1);
  document.getElementById('aB').textContent=aniso[1].toFixed(1);
  document.getElementById('aC').textContent=aniso[2].toFixed(1);
  document.getElementById('aD').textContent=aniso[3].toFixed(1);
}
function syncZ(){
  zsl=+document.getElementById('rZ').value;
  document.getElementById('vZ').textContent=zsl;
  if(view==='plan') render();
}
function syncSpd(){
  spd=+document.getElementById('spd').value;
  if(running){clearInterval(ival);ival=setInterval(stepOnce,spd);}
}
function setST(t){
  spt=t;
  document.querySelectorAll('.sb').forEach((b,i)=>b.classList.toggle('active',i===t));
  const el=document.getElementById('cMd');
  el.textContent=SNAMES[t].toUpperCase(); el.style.color=t?SCOLORS[t]:'#333';
}
function setV(v){
  view=v;
  ['vA','vP','vS'].forEach(id=>document.getElementById(id).classList.remove('on'));
  document.getElementById({axo:'vA',plan:'vP',sec:'vS'}[v]).classList.add('on');
  render();
}
function togSV(){showS=!showS;document.getElementById('svl').textContent=showS?'ON':'OFF';render();}
function togGV(){showG=!showG;document.getElementById('gvl').textContent=showG?'ON':'OFF';render();}

// ─────────────────────────────────────────────────────────────────────────
//  Z-LAYER COMMUNE UI
// ─────────────────────────────────────────────────────────────────────────
function buildZUI(){
  const el=document.getElementById('zll'); el.innerHTML='';
  for(let z=GZ-1;z>=0;z--){
    const c=ZC[z], nm=ZNAMES[Math.min(z,ZNAMES.length-1)];
    const d=document.createElement('div'); d.className='zi';
    d.innerHTML=`<div class="znum">${z}</div><div class="zname" style="color:${CCOLORS[c]}">${nm}</div><div class="zdot" style="background:${CCOLORS[c]}" onclick="cycleZC(${z})" title="Cycle commune"></div>`;
    el.appendChild(d);
  }
}
function cycleZC(z){
  ZC[z]=(ZC[z]+1)%4;
  for(let y=0;y<GY;y++) for(let x=0;x<GX;x++) communes[II(x,y,z)]=ZC[z];
  buildZUI(); calcSigs();
  log('warn',`Z${z} → ${CNAMES[ZC[z]]}`);
}

// ─────────────────────────────────────────────────────────────────────────
//  CANVAS INTERACTION — PLAN VIEW PAINT
//
//  Paint rules for locked cores:
//    - Painting CIRC onto any cell promotes its whole column to a locked core
//    - Painting VOID onto a core removes it from circ_mask (user override)
//    - Painting PROG or SERV onto a core is blocked (cores stay CIRC)
// ─────────────────────────────────────────────────────────────────────────
function cellAt(e){
  if(view!=='plan') return null;
  const r=mc.getBoundingClientRect();
  const cw=Math.floor((mc.width-36)/GX), ch=Math.floor((mc.height-36)/GY);
  const x=Math.floor((e.clientX-r.left-18)/cw), y=Math.floor((e.clientY-r.top-18)/ch);
  return IB(x,y,zsl)?{x,y,z:zsl}:null;
}

function paint({x,y,z}){
  const isMask=circ_mask[y*GX+x]===1;
  // Block painting non-circ/non-void onto a locked core
  if(isMask && spt!==VOID && spt!==CIRC) return;
  const i=II(x,y,z);
  grid[i]=spt; communes[i]=ZC[z];
  // Painting CIRC → promote whole column to locked core
  if(spt===CIRC && !isMask){
    circ_mask[y*GX+x]=1;
    assertCores();
  }
  // Painting VOID onto a core → remove from mask
  if(spt===VOID && isMask){
    circ_mask[y*GX+x]=0;
  }
  fullUpdate();
}

function showTip(e){
  const c=cellAt(e), el=document.getElementById('tip');
  if(!c){el.style.opacity='0';return;}
  el.style.left=(e.clientX+10)+'px'; el.style.top=(e.clientY-6)+'px'; el.style.opacity='1';
  const t=grid[II(c.x,c.y,c.z)];
  const coreTag=circ_mask[c.y*GX+c.x]?' [LOCKED CORE]':'';
  el.textContent=`[${c.x},${c.y},${c.z}] ${SNAMES[t]}${coreTag}  ${CNAMES[communes[II(c.x,c.y,c.z)]]}`;
}

mc.addEventListener('mousedown',e=>{painting=true;const c=cellAt(e);if(c)paint(c);});
mc.addEventListener('mousemove',e=>{if(painting){const c=cellAt(e);if(c)paint(c);}showTip(e);});
mc.addEventListener('mouseup',()=>painting=false);
mc.addEventListener('mouseleave',()=>{painting=false;document.getElementById('tip').style.opacity='0';});
mc.addEventListener('wheel',e=>{const r=document.getElementById('rCam');r.value=(+r.value+(e.deltaY>0?5:-5)+360)%360;render();},{passive:true});

// ─────────────────────────────────────────────────────────────────────────
//  KEYBOARD SHORTCUTS
// ─────────────────────────────────────────────────────────────────────────
document.addEventListener('keydown',e=>{
  if('0123'.includes(e.key)) setST(+e.key);
  if(e.key===' '){e.preventDefault();toggleRun();}
  if(e.key==='s'||e.key==='S') stepOnce();
});

// ─────────────────────────────────────────────────────────────────────────
//  INIT
// ─────────────────────────────────────────────────────────────────────────
function init(){
  alloc();
  buildZUI();
  syncR(); syncA();
  seed();
  document.getElementById('rZ').max=GZ-1;
  document.getElementById('glbl').textContent=`UNIVERSE ${GX}×${GY}×${GZ}`;
  fullUpdate();
  log('ok',`Init ${GX}×${GY}×${GZ} | Moore 26-cell | anisotropic weights`);
  log('ok',`${countCores()} circulation cores locked — guaranteed vertical continuity`);
  log('ok','Cells=spaces  Faces/Edges=structure  Dicts=semantics');
  log('ok','Export → TopologicPy CellComplex with Dictionary semantics');
}
init();
