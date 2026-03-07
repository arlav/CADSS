/**
 * render.js
 * Canvas rendering: Axonometric, Plan (Z-slice), Section (X-cut).
 * Faithful port of working monolith with circulation core markers added.
 *
 * Core markers:
 *   Plan view  — green square ring + dot at every locked (x,y) position
 *   Section    — green outline on X columns that contain a core
 *   Axo        — core cells get slightly brightened top face + hairline ring
 */

'use strict';

const mc  = document.getElementById('mc');
const ctx = mc.getContext('2d');

function resC(){
  const z=document.querySelector('.czone');
  mc.width=z.clientWidth; mc.height=z.clientHeight-28;
}
window.addEventListener('resize',()=>{resC();render();});
resC();

function hr(h,a){
  const r=parseInt(h.slice(1,3),16),g=parseInt(h.slice(3,5),16),b=parseInt(h.slice(5,7),16);
  return `rgba(${r},${g},${b},${a})`;
}

function render(){
  if(view==='axo'){
    if(typeof show3D==='function') show3D(); else rAxo();
  } else {
    if(typeof hide3D==='function') hide3D();
    if(view==='plan') rPlan(); else rSec();
  }
}

// ─────────────────────────────────────────────────────────────────────────
//  AXONOMETRIC
// ─────────────────────────────────────────────────────────────────────────
function rAxo(){
  const W=mc.width,H=mc.height;
  ctx.fillStyle='#09090a'; ctx.fillRect(0,0,W,H);
  const th=parseInt(document.getElementById('rCam').value)*Math.PI/180;
  const CS=Math.min(W,H)/(GX+GY+GZ*2.0)*1.05;
  const ox=W/2, oy=H*.56;
  const iso=(x,y,z)=>({sx:(x-y)*Math.cos(th), sy:(x+y)*Math.sin(th)*.5-z});
  const ICX=Math.cos(th)*CS, ICY=Math.sin(th)*.5*CS;

  // Ground grid
  ctx.globalAlpha=.045; ctx.strokeStyle='#bfbcb4'; ctx.lineWidth=.4;
  for(let g=0;g<=GX;g++){const a=iso(g,0,0),b=iso(g,GY,0);ctx.beginPath();ctx.moveTo(ox+a.sx*CS,oy+a.sy*CS);ctx.lineTo(ox+b.sx*CS,oy+b.sy*CS);ctx.stroke();}
  for(let g=0;g<=GY;g++){const a=iso(0,g,0),b=iso(GX,g,0);ctx.beginPath();ctx.moveTo(ox+a.sx*CS,oy+a.sy*CS);ctx.lineTo(ox+b.sx*CS,oy+b.sy*CS);ctx.stroke();}
  ctx.globalAlpha=1;

  // Sort cells back-to-front
  const cells=[];
  for(let z=0;z<GZ;z++) for(let y=0;y<GY;y++) for(let x=0;x<GX;x++){
    const t=grid[II(x,y,z)]; if(t===VOID) continue;
    const p=iso(x,y,z); cells.push({x,y,z,t,p,d:p.sy});
  }
  cells.sort((a,b)=>a.d-b.d);

  for(const{x,y,z,t,p} of cells){
    const px=ox+p.sx*CS, py=oy+p.sy*CS;
    const col=SCOLORS[t], sig=sigs[communes[II(x,y,z)]], a=.6+sig*.35;
    const isCore=circ_mask[y*GX+x]===1;
    // Top face
    ctx.beginPath();ctx.moveTo(px,py);ctx.lineTo(px+ICX,py-ICY);ctx.lineTo(px,py-ICY*2);ctx.lineTo(px-ICX,py-ICY);ctx.closePath();
    ctx.fillStyle=hr(col,a*.88+(isCore?.12:0)); ctx.fill();
    ctx.strokeStyle=hr('#fff',isCore?.18:.04); ctx.lineWidth=isCore?.8:.3; ctx.stroke();
    // Right face
    ctx.beginPath();ctx.moveTo(px+ICX,py-ICY);ctx.lineTo(px+ICX,py-ICY-CS);ctx.lineTo(px,py-ICY*2-CS);ctx.lineTo(px,py-ICY*2);ctx.closePath();
    ctx.fillStyle=hr(col,a*.48); ctx.fill(); ctx.lineWidth=.3; ctx.strokeStyle=hr('#fff',.04); ctx.stroke();
    // Left face
    ctx.beginPath();ctx.moveTo(px-ICX,py-ICY);ctx.lineTo(px-ICX,py-ICY-CS);ctx.lineTo(px,py-ICY*2-CS);ctx.lineTo(px,py-ICY*2);ctx.closePath();
    ctx.fillStyle=hr(col,a*.3); ctx.fill(); ctx.lineWidth=.3; ctx.stroke();
  }

  // Structural overlays
  if(showS){
    if(cols.length<5000){
      ctx.globalAlpha=.38; ctx.strokeStyle='#eeece6'; ctx.lineWidth=.9;
      for(const c of cols){const p0=iso(c.cx,c.cy,c.z),p1=iso(c.cx,c.cy,c.z+1);ctx.beginPath();ctx.moveTo(ox+p0.sx*CS,oy+p0.sy*CS);ctx.lineTo(ox+p1.sx*CS,oy+p1.sy*CS);ctx.stroke();}
      ctx.globalAlpha=1;
    }
    if(slabs.length<6000){
      ctx.globalAlpha=.12;
      for(const s of slabs){
        if(!s.structural) continue;
        const p=iso(s.x,s.y,s.z+1),px=ox+p.sx*CS,py=oy+p.sy*CS;
        ctx.beginPath();ctx.moveTo(px,py);ctx.lineTo(px+ICX,py-ICY);ctx.lineTo(px,py-ICY*2);ctx.lineTo(px-ICX,py-ICY);ctx.closePath();
        ctx.fillStyle='rgba(221,213,194,0.55)'; ctx.fill();
      }
      ctx.globalAlpha=1;
    }
  }
  if(showG&&graphData.edges.length<700){
    ctx.globalAlpha=.055;
    const nm={}; graphData.nodes.forEach(n=>nm[n.id]=n);
    for(const e of graphData.edges){
      const fn=nm[e.from],tn=nm[e.to]; if(!fn||!tn) continue;
      const p0=iso(fn.x+.5,fn.y+.5,fn.z+.5),p1=iso(tn.x+.5,tn.y+.5,tn.z+.5);
      ctx.beginPath();ctx.moveTo(ox+p0.sx*CS,oy+p0.sy*CS-.5*CS);ctx.lineTo(ox+p1.sx*CS,oy+p1.sy*CS-.5*CS);
      ctx.strokeStyle=CCOLORS[fn.commune]; ctx.lineWidth=.5; ctx.stroke();
    }
    ctx.globalAlpha=1;
  }
}

// ─────────────────────────────────────────────────────────────────────────
//  PLAN VIEW (Z-slice)
// ─────────────────────────────────────────────────────────────────────────
function rPlan(){
  const W=mc.width,H=mc.height;
  ctx.fillStyle='#09090a'; ctx.fillRect(0,0,W,H);
  const z=zsl,cw=Math.floor((W-36)/GX),ch=Math.floor((H-36)/GY),ox=18,oy=18;

  // Commune tint
  ctx.globalAlpha=.035;
  for(let y=0;y<GY;y++) for(let x=0;x<GX;x++){
    ctx.fillStyle=CCOLORS[communes[II(x,y,z)]]; ctx.fillRect(ox+x*cw,oy+y*ch,cw,ch);
  }
  ctx.globalAlpha=1;

  // Grid dots
  ctx.fillStyle=hr('#bfbcb4',.1);
  for(let gy=0;gy<=GY;gy++) for(let gx=0;gx<=GX;gx++) ctx.fillRect(ox+gx*cw-.5,oy+gy*ch-.5,1,1);

  // Cells
  for(let y=0;y<GY;y++) for(let x=0;x<GX;x++){
    const t=grid[II(x,y,z)],px=ox+x*cw,py=oy+y*ch,sig=sigs[communes[II(x,y,z)]];
    if(t!==VOID){
      ctx.fillStyle=hr(SCOLORS[t],.1+sig*.42); ctx.fillRect(px+1,py+1,cw-2,ch-2);
      const ww=Math.max(.5,1.6*(1-(pv[0]||.35))); ctx.lineWidth=ww; ctx.strokeStyle=hr(SCOLORS[t],.7);
      if(!IB(x,y-1,z)||grid[II(x,y-1,z)]===VOID){ctx.beginPath();ctx.moveTo(px,py);ctx.lineTo(px+cw,py);ctx.stroke();}
      if(!IB(x,y+1,z)||grid[II(x,y+1,z)]===VOID){ctx.beginPath();ctx.moveTo(px,py+ch);ctx.lineTo(px+cw,py+ch);ctx.stroke();}
      if(!IB(x-1,y,z)||grid[II(x-1,y,z)]===VOID){ctx.beginPath();ctx.moveTo(px,py);ctx.lineTo(px,py+ch);ctx.stroke();}
      if(!IB(x+1,y,z)||grid[II(x+1,y,z)]===VOID){ctx.beginPath();ctx.moveTo(px+cw,py);ctx.lineTo(px+cw,py+ch);ctx.stroke();}
    }
    // Circulation core marker — always shown regardless of cell state
    if(circ_mask[y*GX+x]){
      ctx.strokeStyle=hr('#56a07a',t===VOID?.28:.75); ctx.lineWidth=1.1;
      ctx.strokeRect(px+2,py+2,cw-4,ch-4);
      ctx.fillStyle=hr('#56a07a',.65);
      ctx.fillRect(px+cw/2-1,py+ch/2-1,3,3);
    }
  }

  // Structural overlays
  if(showS){
    ctx.fillStyle='rgba(238,236,230,.62)';
    for(const c of cols) if(c.z===z) ctx.fillRect(ox+c.cx*cw-2,oy+c.cy*ch-2,4,4);
    ctx.strokeStyle='rgba(221,213,194,.18)'; ctx.lineWidth=.5; ctx.setLineDash([2,3]);
    for(const s of slabs) if(s.z===z&&s.structural) ctx.strokeRect(ox+s.x*cw+1,oy+s.y*ch+1,cw-2,ch-2);
    ctx.setLineDash([]);
  }
  ctx.fillStyle='#232330'; ctx.font='7px DM Mono,monospace';
  ctx.fillText(`Z=${z}  ${CNAMES[ZC[z]||0]}  GEN:${String(gen).padStart(3,'0')}`,ox,H-4);
}

// ─────────────────────────────────────────────────────────────────────────
//  SECTION VIEW (X-cut through all Y)
// ─────────────────────────────────────────────────────────────────────────
function rSec(){
  const W=mc.width,H=mc.height;
  ctx.fillStyle='#09090a'; ctx.fillRect(0,0,W,H);
  const cw=Math.floor((W-36)/GX),ox=18,gnd=H-25;
  const flH=Math.max(10,Math.min(32,Math.floor((H-48)/GZ)));

  for(let x=0;x<GX;x++) for(let z=0;z<GZ;z++){
    let tc=[0,0,0,0];
    for(let y=0;y<GY;y++) tc[grid[II(x,y,z)]]++;
    const dom=tc.indexOf(Math.max(...tc));
    const px=ox+x*cw, py=gnd-(z+1)*flH;
    const sig=sigs[ZC[z]||0];
    // Check if any Y position at this X is a core
    let hasCore=false;
    for(let y=0;y<GY;y++) if(circ_mask[y*GX+x]){hasCore=true;break;}

    if(dom!==VOID){
      ctx.fillStyle=hr(SCOLORS[dom],.1+sig*.32); ctx.fillRect(px+1,py+1,cw-2,flH-2);
      ctx.strokeStyle=hr(SCOLORS[dom],.58); ctx.lineWidth=.6; ctx.strokeRect(px+1,py+1,cw-2,flH-2);
      const aw=cw*(pv[7]||.4)*.58, ah=flH*.34;
      ctx.fillStyle=hr(SCOLORS[dom],.18); ctx.fillRect(px+(cw-aw)/2,py+(flH-ah)*.28,aw,ah);
    }
    // Core column marker in section
    if(hasCore){
      ctx.strokeStyle=hr('#56a07a',.42); ctx.lineWidth=1.0;
      ctx.strokeRect(px+2,py+2,cw-4,flH-4);
    }
    if(showS){
      if(slabs.some(s=>s.x===x&&s.z===z&&s.structural)){
        ctx.strokeStyle='rgba(221,213,194,.4)'; ctx.lineWidth=1.4;
        ctx.beginPath(); ctx.moveTo(px,py+flH); ctx.lineTo(px+cw,py+flH); ctx.stroke();
      }
    }
  }
  if(showS){
    ctx.strokeStyle='rgba(238,236,230,.28)'; ctx.lineWidth=.9; const seen=new Set();
    for(const c of cols){
      const k=`${c.cx},${c.z}`;
      if(!seen.has(k)){seen.add(k);ctx.beginPath();ctx.moveTo(ox+c.cx*cw,gnd-c.z*flH);ctx.lineTo(ox+c.cx*cw,gnd-(c.z+1)*flH);ctx.stroke();}
    }
  }
  // Ground hatch
  ctx.fillStyle='#111'; ctx.fillRect(ox,gnd,GX*cw,25);
  ctx.strokeStyle='#1c1c22'; ctx.lineWidth=.4;
  for(let x=ox;x<ox+GX*cw;x+=5){ctx.beginPath();ctx.moveTo(x,gnd);ctx.lineTo(x-5,gnd+5);ctx.stroke();}
  ctx.fillStyle='#232330'; ctx.font='7px DM Mono,monospace';
  ctx.fillText('SECTION  GEN:'+String(gen).padStart(3,'0'),ox,H-3);
}
