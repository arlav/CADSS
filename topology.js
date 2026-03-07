/**
 * topology.js
 * Derives structural elements and spatial graph from the CA grid each step.
 *
 * ONTOLOGY (mirrors TopologicPy export)
 * ======================================
 *   Slab   — shared XY face between cell[x,y,z] and cell[x,y,z+1]
 *   Wall   — shared XZ/YZ face between horizontally adjacent cells
 *   Column — vertical edge at cell-corner (cx,cy), ≥2 surrounding cells occupied
 *   Beam   — horizontal edge at cell-corner, ≥2 surrounding cells occupied
 *
 * Structure is NEVER a cell type. All elements carry a dict{} that maps
 * 1:1 to the topologicpy.Dictionary attached to the corresponding Face/Edge.
 *
 * SPATIAL GRAPH
 * =============
 * 6-connected face-adjacency graph over occupied cells. Mirrors the graph
 * that Graph.ByTopology(cc, direct=True) produces in TopologicPy.
 */

'use strict';

// ── Derived topology (rebuilt every step) ───────────────────────────────
let slabs=[], cols=[], beams=[], walls=[];
let graphData={nodes:[],edges:[]};

// ── Commune signals and architectural parameters ─────────────────────────
let sigs=[0,0,0,0], pv=[];
const AP=[
  {n:'Porosity',    c:0,b:.35},{n:'Ceiling Ht',  c:1,b:.55},
  {n:'Corridor W.', c:2,b:.40},{n:'Service Dens.',c:3,b:.25},
  {n:'Bay Rhythm',  c:1,b:.60},{n:'Facade Depth', c:0,b:.30},
  {n:'Floor Height',c:1,b:.50},{n:'Aperture',     c:2,b:.45},
  {n:'Core Pos.',   c:3,b:.50},{n:'Cantilever',   c:1,b:.20},
];

const ZNAMES=['Ground','Podium-1','Podium-2','Podium-3','Tower-1','Tower-2','Tower-3','Tower-4',
              'Upper-1','Upper-2','Upper-3','Upper-4','High-1','High-2','High-3','High-4','Roof'];

// ─────────────────────────────────────────────────────────────────────────
//  DERIVE ALL STRUCTURAL ELEMENTS
// ─────────────────────────────────────────────────────────────────────────
function derive(){
  slabs=[]; cols=[]; beams=[]; walls=[];

  // ── SLABS ── shared XY face between cell[x,y,z] and cell[x,y,z+1]
  for(let z=0;z<GZ-1;z++) for(let y=0;y<GY;y++) for(let x=0;x<GX;x++){
    const lo=grid[II(x,y,z)], hi=grid[II(x,y,z+1)];
    if(lo===VOID&&hi===VOID) continue;
    const structural=lo!==VOID&&hi!==VOID;
    const comm=ZC[z];
    slabs.push({
      verts:[
        [x*CM,    y*CM,    (z+1)*ZM],
        [(x+1)*CM,y*CM,    (z+1)*ZM],
        [(x+1)*CM,(y+1)*CM,(z+1)*ZM],
        [x*CM,    (y+1)*CM,(z+1)*ZM],
      ],
      dict:{
        type:'Slab', structural,
        space_below:SNAMES[lo], space_above:SNAMES[hi],
        commune:CNAMES[comm], commune_id:comm, z_level:z,
        load_bearing:structural&&(lo===PROG||lo===CIRC||hi===PROG||hi===CIRC),
      },
      x,y,z,structural,
    });
  }

  // ── WALLS ── YZ-face: between cell[x,y,z] and cell[x+1,y,z]
  for(let z=0;z<GZ;z++) for(let y=0;y<GY;y++) for(let x=0;x<GX-1;x++){
    const a=grid[II(x,y,z)], b=grid[II(x+1,y,z)];
    if(a===VOID&&b===VOID) continue;
    walls.push({
      verts:[
        [(x+1)*CM,y*CM,    z*ZM],[(x+1)*CM,(y+1)*CM,z*ZM],
        [(x+1)*CM,(y+1)*CM,(z+1)*ZM],[(x+1)*CM,y*CM,(z+1)*ZM],
      ],
      dict:{
        type:'Wall', orientation:'YZ',
        exterior:a===VOID||b===VOID,
        space_neg_x:SNAMES[a], space_pos_x:SNAMES[b],
        commune:CNAMES[ZC[z]], commune_id:ZC[z], z_level:z,
        party_wall:a!==VOID&&b!==VOID,
      },
      x,y,z,
    });
  }
  // XZ-face: between cell[x,y,z] and cell[x,y+1,z]
  for(let z=0;z<GZ;z++) for(let y=0;y<GY-1;y++) for(let x=0;x<GX;x++){
    const a=grid[II(x,y,z)], b=grid[II(x,y+1,z)];
    if(a===VOID&&b===VOID) continue;
    walls.push({
      verts:[
        [x*CM,    (y+1)*CM,z*ZM],[(x+1)*CM,(y+1)*CM,z*ZM],
        [(x+1)*CM,(y+1)*CM,(z+1)*ZM],[x*CM,(y+1)*CM,(z+1)*ZM],
      ],
      dict:{
        type:'Wall', orientation:'XZ',
        exterior:a===VOID||b===VOID,
        space_neg_y:SNAMES[a], space_pos_y:SNAMES[b],
        commune:CNAMES[ZC[z]], commune_id:ZC[z], z_level:z,
        party_wall:a!==VOID&&b!==VOID,
      },
      x,y,z,
    });
  }

  // ── COLUMNS ── vertical edge at corner (cx,cy), present when ≥2 adjacent cells occupied
  const colMap={};
  for(let z=0;z<GZ-1;z++) for(let cy=0;cy<=GY;cy++) for(let cx=0;cx<=GX;cx++){
    let occ=0;
    if(IB(cx-1,cy-1,z)&&grid[II(cx-1,cy-1,z)]!==VOID) occ++;
    if(IB(cx,  cy-1,z)&&grid[II(cx,  cy-1,z)]!==VOID) occ++;
    if(IB(cx-1,cy,  z)&&grid[II(cx-1,cy,  z)]!==VOID) occ++;
    if(IB(cx,  cy,  z)&&grid[II(cx,  cy,  z)]!==VOID) occ++;
    if(occ<2) continue;
    const key=`${cx},${cy}`;
    if(!colMap[key]) colMap[key]=[];
    colMap[key].push(z);
  }
  for(const [key,zlevels] of Object.entries(colMap)){
    const [cx,cy]=key.split(',').map(Number);
    const grounded=zlevels.includes(0);
    const sorted=[...zlevels].sort((a,b)=>a-b);
    for(const z of sorted){
      const adj=[];
      if(IB(cx-1,cy-1,z)) adj.push(SNAMES[grid[II(cx-1,cy-1,z)]]);
      if(IB(cx,  cy-1,z)) adj.push(SNAMES[grid[II(cx,  cy-1,z)]]);
      if(IB(cx-1,cy,  z)) adj.push(SNAMES[grid[II(cx-1,cy,  z)]]);
      if(IB(cx,  cy,  z)) adj.push(SNAMES[grid[II(cx,  cy,  z)]]);
      cols.push({
        v0:[cx*CM,cy*CM,z*ZM], v1:[cx*CM,cy*CM,(z+1)*ZM],
        dict:{
          type:'Column', reaches_ground:grounded, z_level:z,
          adjacent_spaces:[...new Set(adj.filter(s=>s!=='Void'))],
          structurally_continuous:grounded,
          commune:CNAMES[ZC[z]],
        },
        cx,cy,z,grounded,
      });
    }
  }

  // ── BEAMS ── horizontal edges at cell-corner positions
  // X-direction
  for(let z=0;z<GZ;z++) for(let cy=0;cy<=GY;cy++) for(let x=0;x<GX;x++){
    let occ=0;
    if(IB(x,cy-1,z)&&grid[II(x,cy-1,z)]!==VOID) occ++;
    if(IB(x,cy,  z)&&grid[II(x,cy,  z)]!==VOID) occ++;
    if(occ<2) continue;
    beams.push({
      v0:[x*CM,    cy*CM,z*ZM], v1:[(x+1)*CM,cy*CM,z*ZM],
      dict:{type:'Beam',direction:'X',z_level:z,commune:CNAMES[ZC[z]],
        adjacent_spaces:[IB(x,cy-1,z)?SNAMES[grid[II(x,cy-1,z)]]:'Void',
                         IB(x,cy,  z)?SNAMES[grid[II(x,cy,  z)]]:'Void'].filter(s=>s!=='Void')},
      x,cy,z,dir:'x',
    });
  }
  // Y-direction
  for(let z=0;z<GZ;z++) for(let cx=0;cx<=GX;cx++) for(let y=0;y<GY;y++){
    let occ=0;
    if(IB(cx-1,y,z)&&grid[II(cx-1,y,z)]!==VOID) occ++;
    if(IB(cx,  y,z)&&grid[II(cx,  y,z)]!==VOID) occ++;
    if(occ<2) continue;
    beams.push({
      v0:[cx*CM,y*CM,    z*ZM], v1:[cx*CM,(y+1)*CM,z*ZM],
      dict:{type:'Beam',direction:'Y',z_level:z,commune:CNAMES[ZC[z]],
        adjacent_spaces:[IB(cx-1,y,z)?SNAMES[grid[II(cx-1,y,z)]]:'Void',
                         IB(cx,  y,z)?SNAMES[grid[II(cx,  y,z)]]:'Void'].filter(s=>s!=='Void')},
      cx,y,z,dir:'y',
    });
  }
}

// ─────────────────────────────────────────────────────────────────────────
//  SPATIAL GRAPH — 6-connected face adjacency over occupied cells
// ─────────────────────────────────────────────────────────────────────────
function buildGraph(){
  const nodes=[], nmap={};
  for(let i=0;i<grid.length;i++){
    if(grid[i]===VOID) continue;
    const{x,y,z}=XYZ(i);
    nodes.push({
      id:i, x,y,z,
      space:SNAMES[grid[i]], space_id:grid[i],
      commune:communes[i], commune_name:CNAMES[communes[i]],
      is_core:circ_mask[y*GX+x]===1,
      centroid:[x*CM+CM/2,y*CM+CM/2,z*ZM+ZM/2],
      bbox:{min:[x*CM,y*CM,z*ZM],max:[(x+1)*CM,(y+1)*CM,(z+1)*ZM]},
      dict:{
        space_type:SNAMES[grid[i]], space_id:grid[i],
        commune:CNAMES[communes[i]], commune_id:communes[i],
        z_level:z, zlayer_name:ZNAMES[Math.min(z,ZNAMES.length-1)],
        grid_x:x, grid_y:y, grid_z:z,
        is_core:circ_mask[y*GX+x]===1,
        centroid_m:[+(x*CM+CM/2).toFixed(2),+(y*CM+CM/2).toFixed(2),+(z*ZM+ZM/2).toFixed(2)],
      },
    });
    nmap[i]=nodes.length-1;
  }
  const F6=[{d:[1,0,0],f:'x+'},{d:[-1,0,0],f:'x-'},{d:[0,1,0],f:'y+'},{d:[0,-1,0],f:'y-'},{d:[0,0,1],f:'z+'},{d:[0,0,-1],f:'z-'}];
  const edges=[], seen=new Set();
  for(const n of nodes){
    for(const f of F6){
      const nx=n.x+f.d[0],ny=n.y+f.d[1],nz=n.z+f.d[2];
      if(!IB(nx,ny,nz)) continue;
      const ni=II(nx,ny,nz);
      if(grid[ni]===VOID) continue;
      const k=Math.min(n.id,ni)+'_'+Math.max(n.id,ni);
      if(seen.has(k)) continue; seen.add(k);
      const vert=f.d[2]!==0;
      edges.push({
        from:n.id, to:ni,
        from_space:SNAMES[grid[n.id]], to_space:SNAMES[grid[ni]],
        direction:vert?'vertical':'horizontal',
        structural_face:vert?'Slab':(f.f[0]==='x'?'Wall_YZ':'Wall_XZ'),
        weight:vert?aniso[0]:aniso[1],
        semantic:edgeSem(grid[n.id],grid[ni]),
        dict:{
          from_space:SNAMES[grid[n.id]], to_space:SNAMES[grid[ni]],
          direction:vert?'vertical':'horizontal',
          structural_face:vert?'Slab':(f.f[0]==='x'?'Wall_YZ':'Wall_XZ'),
          semantic:edgeSem(grid[n.id],grid[ni]),
          anisotropic_weight:vert?aniso[0]:aniso[1],
        },
      });
    }
  }
  const st=gStats(nodes,edges);
  graphData={nodes,edges,stats:st};
}

function edgeSem(a,b){
  if(a===CIRC||b===CIRC) return 'circulation_link';
  if(a===SERV||b===SERV) return 'service_connection';
  return 'spatial_adjacency';
}

function gStats(ns,es){
  if(!ns.length) return{c:0,avg:'0',max:0};
  const adj={};
  ns.forEach(n=>adj[n.id]=[]);
  es.forEach(e=>{adj[e.from].push(e.to);adj[e.to].push(e.from);});
  const vis=new Set(); let c=0;
  for(const n of ns){
    if(vis.has(n.id)) continue; c++;
    const q=[n.id];
    while(q.length){const x=q.pop();if(vis.has(x))continue;vis.add(x);(adj[x]||[]).forEach(y=>q.push(y));}
  }
  const d=ns.map(n=>(adj[n.id]||[]).length);
  return{c,avg:d.length?(d.reduce((a,b)=>a+b,0)/d.length).toFixed(1):'0',max:d.length?Math.max(...d):0};
}

// ─────────────────────────────────────────────────────────────────────────
//  COMMUNE SIGNALS AND ARCHITECTURAL PARAMETERS
// ─────────────────────────────────────────────────────────────────────────
function calcSigs(){
  const t=[0,0,0,0], c=[0,0,0,0];
  for(let i=0;i<grid.length;i++){ c[communes[i]]++; if(grid[i]!==VOID) t[communes[i]]++; }
  for(let k=0;k<4;k++) sigs[k]=c[k]?t[k]/c[k]:0;
  document.getElementById('commP').innerHTML=CNAMES.map((n,i)=>{
    const p=Math.round(sigs[i]*100);
    return `<div class="cmi"><div class="cmh"><div class="cmdt" style="background:${CCOLORS[i]}"></div><div class="cmnm">${n}</div><div class="cmpct" style="color:${CCOLORS[i]}">${p}%</div></div><div class="cmbar"><div class="cmfill" style="width:${p}%;background:${CCOLORS[i]}"></div></div></div>`;
  }).join('');
}

function calcParams(){
  pv=AP.map(p=>Math.min(1,p.b*0.5+sigs[p.c]*0.5));
  document.getElementById('paramP').innerHTML=AP.map((p,i)=>{
    const pct=Math.round(pv[i]*100),col=CCOLORS[p.c];
    return `<div class="pri"><div class="prnm">${p.n}</div><div class="prtr"><div class="prfill" style="width:${pct}%;background:${col}"></div></div><div class="prsc" style="color:${col}">${['G','M','T','R'][p.c]}</div><div class="prv">${pct}%</div></div>`;
  }).join('');
}
