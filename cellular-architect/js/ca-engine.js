/**
 * ca-engine.js
 * Core CA state: grid allocation, circulation core locking, neighbourhood
 * weights, step function, seed, randomize.
 *
 * VERTICAL CIRCULATION GUARANTEE
 * ================================
 * circ_mask is a flat Uint8Array[GX*GY]. Any plan position (x,y) whose
 * mask bit is 1 is a "locked core". Every cell in that column — all Z
 * levels — is unconditionally CIRC and immune to CA rules.
 *
 * Cores are placed deterministically by placeCores() at grid-init time
 * and re-stamped into the grid by assertCores() after every step() and
 * after randomize(). The CA cannot kill them.
 *
 * The number and layout of cores scales with grid dimensions:
 *   GX or GY < 8   → 1 central core
 *   both < 16      → 4 cores at quarter-points
 *   larger          → 4 cores at ~¼ and ~¾ of each axis
 *
 * Manual paint: painting CIRC onto any cell in plan view promotes that
 * whole column to a locked core. Painting VOID onto a core removes it
 * from the mask (user override).
 */

'use strict';

// ── Space-type constants ────────────────────────────────────────────────
const VOID=0, PROG=1, CIRC=2, SERV=3;
const SNAMES  = ['Void','Programme','Circulation','Service'];
const SCOLORS = ['#09090a','#c8a046','#56a07a','#8a6db0'];

// ── Commune constants ───────────────────────────────────────────────────
const CNAMES  = ['Ground/Civic','Podium/Mixed','Tower/Habitation','Roof/Service'];
const CCOLORS = ['#c8a046','#56a07a','#8a6db0','#7898b8'];

// ── Real-world cell dimensions ──────────────────────────────────────────
const CM=3.0; // plan cell width / depth (metres)
const ZM=3.2; // storey height (metres)

// ── Mutable grid state ──────────────────────────────────────────────────
let GX=12, GY=12, GZ=8;

let grid;       // Uint8Array[GX*GY*GZ]  — space type per cell
let communes;   // Uint8Array[GX*GY*GZ]  — commune index per cell
let circ_mask;  // Uint8Array[GX*GY]     — 1 = locked circulation core
let ZC;         // Array[GZ]             — commune index per Z layer
let _ng=null;   // next-gen scratch buffer

// ── CA rule parameters (read by UI sliders) ─────────────────────────────
let rB=3, rSn=4, rSx=7;

// ── Anisotropy weights [vert-face, horiz-face, edge, corner] ────────────
let aniso=[1.8,1.0,0.5,0.2];

// ── Generation counter ──────────────────────────────────────────────────
let gen=0;

// ─────────────────────────────────────────────────────────────────────────
//  INDEX HELPERS
// ─────────────────────────────────────────────────────────────────────────
const II  = (x,y,z) => z*GX*GY + y*GX + x;
const IB  = (x,y,z) => x>=0&&x<GX&&y>=0&&y<GY&&z>=0&&z<GZ;
function XYZ(i){const z=Math.floor(i/(GX*GY)),r=i%(GX*GY);return{x:r%GX,y:Math.floor(r/GX),z};}

// ─────────────────────────────────────────────────────────────────────────
//  ALLOCATION
// ─────────────────────────────────────────────────────────────────────────
function alloc(){
  const T=GX*GY*GZ;
  grid      = new Uint8Array(T);
  communes  = new Uint8Array(T);
  circ_mask = new Uint8Array(GX*GY);
  ZC = Array.from({length:GZ},(_,z)=>Math.min(3,Math.floor(z/(GZ/4))));
}

// ─────────────────────────────────────────────────────────────────────────
//  CIRCULATION CORE PLACEMENT
// ─────────────────────────────────────────────────────────────────────────

/** Compute deterministic core (x,y) positions from grid dimensions. */
function computeCorePositions(){
  if(GX<8||GY<8){
    return [[Math.floor(GX/2), Math.floor(GY/2)]];
  }
  if(GX<16&&GY<16){
    const qx=Math.floor(GX/4), qy=Math.floor(GY/4);
    return [
      [qx,        qy],
      [GX-1-qx,   qy],
      [qx,        GY-1-qy],
      [GX-1-qx,   GY-1-qy],
    ];
  }
  // Larger: 4 cores at ¼ / ¾
  const qx=Math.round(GX/4), qy=Math.round(GY/4);
  return [
    [qx,        qy],
    [GX-1-qx,   qy],
    [qx,        GY-1-qy],
    [GX-1-qx,   GY-1-qy],
  ];
}

/** Write all locked cores into circ_mask. Call once after alloc(). */
function placeCores(){
  circ_mask.fill(0);
  for(const [cx,cy] of computeCorePositions()){
    if(IB(cx,cy,0)) circ_mask[cy*GX+cx]=1;
  }
}

/**
 * Stamp every locked core into the live grid at all Z levels.
 * Called after step() and after randomize() so cores can never die.
 */
function assertCores(){
  for(let y=0;y<GY;y++) for(let x=0;x<GX;x++){
    if(!circ_mask[y*GX+x]) continue;
    for(let z=0;z<GZ;z++){
      const i=II(x,y,z);
      grid[i]=CIRC;
      communes[i]=ZC[z];
    }
  }
}

/** Return number of locked core columns. */
function countCores(){
  let n=0;
  for(let i=0;i<circ_mask.length;i++) if(circ_mask[i]) n++;
  return n;
}

// ─────────────────────────────────────────────────────────────────────────
//  MOORE 26-CELL NEIGHBOURHOOD — ANISOTROPIC WEIGHTING
//
//  Offset categories:
//    0  vert face (±Z only)               weight: aniso[0]
//    1  horiz face (±X or ±Y only)         weight: aniso[1]
//    2  edge (dz≠0+one horiz, or 2 horiz)  weight: aniso[2]
//    3  corner (all three non-zero)         weight: aniso[3]
// ─────────────────────────────────────────────────────────────────────────
function catOff(dx,dy,dz){
  const s=Math.abs(dx)+Math.abs(dy)+Math.abs(dz), az=Math.abs(dz);
  if(Math.abs(dx)===0&&Math.abs(dy)===0) return 0;
  if(az===0&&s===1) return 1;
  if(s===2&&az===1) return 2;
  if(az===0&&s===2) return 2;
  return 3;
}
const OFFS=[];
for(let dz=-1;dz<=1;dz++) for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++){
  if(!dx&&!dy&&!dz) continue;
  OFFS.push({dx,dy,dz,cat:catOff(dx,dy,dz)});
}

function wN(x,y,z){
  let w=0;
  for(const o of OFFS){
    const nx=x+o.dx,ny=y+o.dy,nz=z+o.dz;
    if(IB(nx,ny,nz)&&grid[II(nx,ny,nz)]!==VOID) w+=aniso[o.cat];
  }
  return w;
}

// ─────────────────────────────────────────────────────────────────────────
//  SPACE TYPE SELECTION FOR NEW CELLS
//  Commune-biased weights. Locked cores bypass this — always CIRC.
// ─────────────────────────────────────────────────────────────────────────
function pickSp(c){
  // Weights: [unused-VOID, PROG, CIRC, SERV] per commune
  const W=[[0,4,2,1],[0,3,2,1],[0,3,1,1],[0,1,1,4]];
  const w=W[c]; let r=Math.random()*(w[1]+w[2]+w[3]);
  if((r-=w[1])<=0) return PROG;
  if((r-=w[2])<=0) return CIRC;
  return SERV;
}

// ─────────────────────────────────────────────────────────────────────────
//  CA STEP
//
//  Rules per cell:
//    Locked core  → always CIRC, no CA applied
//    Alive        → survives if rSn*zf ≤ w ≤ rSx*zf, else dies to Void
//    Dead         → born if w ≈ rB*zf (±0.5), picks type via pickSp()
//
//  zf = 1 + (z/GZ)*0.25  — altitude penalty (harder to populate upper floors)
//
//  assertCores() is called after committing _ng so cores are inviolable.
// ─────────────────────────────────────────────────────────────────────────
function step(){
  if(!_ng||_ng.length!==grid.length) _ng=new Uint8Array(grid.length);
  for(let z=0;z<GZ;z++) for(let y=0;y<GY;y++) for(let x=0;x<GX;x++){
    // Locked cores: skip CA entirely, stamp CIRC directly
    if(circ_mask[y*GX+x]){ _ng[II(x,y,z)]=CIRC; continue; }
    const i=II(x,y,z), w=wN(x,y,z), alive=grid[i]!==VOID;
    const zf=1+(z/GZ)*0.25;
    if(alive){
      _ng[i]=(w>=rSn*zf&&w<=rSx*zf)?grid[i]:VOID;
    } else {
      const b=rB*zf;
      _ng[i]=(w>=b-0.5&&w<=b+0.5)?pickSp(communes[i]):VOID;
    }
  }
  grid.set(_ng);
  // Keep communes consistent for newly born cells
  for(let z=0;z<GZ;z++) for(let y=0;y<GY;y++) for(let x=0;x<GX;x++){
    const i=II(x,y,z);
    if(grid[i]!==VOID) communes[i]=ZC[z];
  }
  gen++;
}

// ─────────────────────────────────────────────────────────────────────────
//  SEED — initial grid state
//  Cores are placed first; everything else is stochastic.
// ─────────────────────────────────────────────────────────────────────────
function seed(){
  grid.fill(VOID); communes.fill(0);
  placeCores();

  // Ground floor: dense programme
  for(let y=1;y<GY-1;y++) for(let x=1;x<GX-1;x++){
    if(circ_mask[y*GX+x]) continue;
    if(Math.random()<0.5){ grid[II(x,y,0)]=PROG; communes[II(x,y,0)]=0; }
  }
  // Mid floors: mixed
  for(let z=1;z<GZ-1;z++) for(let y=1;y<GY-1;y++) for(let x=1;x<GX-1;x++){
    if(circ_mask[y*GX+x]) continue;
    if(Math.random()<0.28){ grid[II(x,y,z)]=pickSp(ZC[z]); communes[II(x,y,z)]=ZC[z]; }
  }
  // Top floor: service
  const zt=GZ-1;
  for(let y=Math.floor(GY/4);y<Math.floor(3*GY/4);y++) for(let x=Math.floor(GX/4);x<Math.floor(3*GX/4);x++){
    if(circ_mask[y*GX+x]) continue;
    if(Math.random()<0.38){ grid[II(x,y,zt)]=SERV; communes[II(x,y,zt)]=3; }
  }

  // Stamp cores last — overrides any stochastic content
  assertCores();
}

// ─────────────────────────────────────────────────────────────────────────
//  PUBLIC GRID ACTIONS
// ─────────────────────────────────────────────────────────────────────────
function randomize(){
  for(let z=0;z<GZ;z++) for(let y=0;y<GY;y++) for(let x=0;x<GX;x++){
    if(circ_mask[y*GX+x]) continue;
    const i=II(x,y,z); communes[i]=ZC[z]; grid[i]=Math.random()<0.26?pickSp(ZC[z]):VOID;
  }
  assertCores();
  gen=0; _ng=null;
}

function clearGrid(){
  grid.fill(VOID);
  assertCores(); // restore cores even after clear
  gen=0; _ng=null;
}
