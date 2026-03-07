/**
 * render3d.js
 * Three.js 3D renderer — replaces the canvas axonometric view with a
 * free-look orbit camera.
 *
 * Coordinate mapping (grid → THREE):
 *   THREE.x = grid.x   (east)
 *   THREE.y = grid.z   (up — Three.js Y is vertical)
 *   THREE.z = grid.y   (south)
 *
 * Globals consumed at load time (must be already defined):
 *   THREE, THREE.OrbitControls  — from CDN scripts
 *   VOID, PROG, CIRC, SERV, SCOLORS, II, GX, GY, GZ, grid — ca-engine.js
 *
 * Globals consumed at call time (defined later in app.js):
 *   showS, showG, cols, graphData
 */

'use strict';

const _3cont = document.getElementById('three-container');

let _3scene  = null;
let _3cam    = null;
let _3ren    = null;
let _3ctrl   = null;

let _3cellMeshes = null;   // { [spaceType]: THREE.InstancedMesh }
let _3colLines   = null;   // THREE.LineSegments — structural columns
let _3graphLines = null;   // THREE.LineSegments — space graph

const _3dm = new THREE.Object3D();  // reusable dummy for matrix ops

// Colour objects keyed by space type — built once from SCOLORS
const _3C = {};
_3C[PROG] = new THREE.Color(SCOLORS[PROG]);
_3C[CIRC] = new THREE.Color(SCOLORS[CIRC]);
_3C[SERV] = new THREE.Color(SCOLORS[SERV]);

// ─── Init ────────────────────────────────────────────────────────────────────

function _3init() {
  if (_3ren) return;  // already initialised

  _3scene = new THREE.Scene();
  _3scene.background = new THREE.Color(0x09090a);

  const w = _3cont.clientWidth || 600;
  const h = _3cont.clientHeight || 400;

  _3cam = new THREE.PerspectiveCamera(45, w / h, 0.1, 2000);

  _3ren = new THREE.WebGLRenderer({ antialias: true });
  _3ren.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  _3ren.setSize(w, h);
  _3cont.appendChild(_3ren.domElement);

  // Lighting
  _3scene.add(new THREE.AmbientLight(0xffffff, 0.50));
  const sun = new THREE.DirectionalLight(0xfff8e0, 1.10);
  sun.position.set(20, 40, 15);
  _3scene.add(sun);
  const fill = new THREE.DirectionalLight(0xd0ddff, 0.30);
  fill.position.set(-15, 8, -10);
  _3scene.add(fill);

  // Subtle ground grid
  const gsize = Math.max(GX, GY, 12) * 2 + 4;
  const gh = new THREE.GridHelper(gsize, gsize, 0x1c1c22, 0x1c1c22);
  gh.position.set(GX * 0.5, 0, GY * 0.5);
  _3scene.add(gh);

  // OrbitControls
  _3ctrl = new THREE.OrbitControls(_3cam, _3ren.domElement);
  _3ctrl.enableDamping    = true;
  _3ctrl.dampingFactor    = 0.08;
  _3ctrl.screenSpacePanning = true;
  _3ctrl.minDistance      = 1;
  _3ctrl.maxDistance      = 1000;

  _3positionCam();

  window.addEventListener('resize', _3onResize);

  // Render loop — runs independently of CA step rate
  (function loop() {
    requestAnimationFrame(loop);
    _3ctrl.update();
    _3ren.render(_3scene, _3cam);
  })();
}

// Reset camera to a good default framing for the current grid size
function _3positionCam() {
  const cx = GX * 0.5, cy = GY * 0.5, cz = GZ * 0.5;
  const d  = Math.max(GX, GY, GZ * 1.5) * 1.7;
  _3cam.position.set(cx + d * 0.65, cz + d * 0.50, cy + d * 0.85);
  if (_3ctrl) {
    _3ctrl.target.set(cx, cz, cy);
    _3ctrl.update();
  } else {
    _3cam.lookAt(cx, cz, cy);
  }
}

function _3onResize() {
  if (!_3ren || !_3cont.clientWidth) return;
  const w = _3cont.clientWidth, h = _3cont.clientHeight;
  _3cam.aspect = w / h;
  _3cam.updateProjectionMatrix();
  _3ren.setSize(w, h);
}

// ─── Scene object disposal ────────────────────────────────────────────────────

function _3drop(obj) {
  if (!obj) return;
  _3scene.remove(obj);
  if (obj.geometry) obj.geometry.dispose();
  if (obj.material) {
    (Array.isArray(obj.material) ? obj.material : [obj.material])
      .forEach(m => m.dispose());
  }
}

// ─── Rebuild — called after every grid change ─────────────────────────────────

function rebuild3D() {
  if (!_3scene) return;

  // ── Cells (one InstancedMesh per space type) ───────────────────────────
  if (_3cellMeshes) Object.values(_3cellMeshes).forEach(_3drop);
  _3cellMeshes = {};

  const cnt = { [PROG]: 0, [CIRC]: 0, [SERV]: 0 };
  for (let i = 0; i < grid.length; i++) {
    const t = grid[i];
    if (t !== VOID) cnt[t] = (cnt[t] || 0) + 1;
  }

  for (const t of [PROG, CIRC, SERV]) {
    if (!cnt[t]) continue;
    const mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.88, 0.88, 0.88),
      new THREE.MeshLambertMaterial({ color: _3C[t] }),
      cnt[t]
    );
    mesh.count = 0;
    _3scene.add(mesh);
    _3cellMeshes[t] = mesh;
  }

  for (let z = 0; z < GZ; z++) for (let y = 0; y < GY; y++) for (let x = 0; x < GX; x++) {
    const t = grid[II(x, y, z)];
    if (t === VOID || !_3cellMeshes[t]) continue;
    const m = _3cellMeshes[t];
    _3dm.position.set(x + 0.5, z + 0.5, y + 0.5);
    _3dm.updateMatrix();
    m.setMatrixAt(m.count++, _3dm.matrix);
  }

  Object.values(_3cellMeshes).forEach(m => { m.instanceMatrix.needsUpdate = true; });

  // ── Structural columns ─────────────────────────────────────────────────
  _3drop(_3colLines); _3colLines = null;
  if (typeof showS !== 'undefined' && showS && cols.length && cols.length < 12000) {
    const pos = new Float32Array(cols.length * 6);
    let pi = 0;
    for (const c of cols) {
      pos[pi++] = c.cx + 0.5; pos[pi++] = c.z;     pos[pi++] = c.cy + 0.5;
      pos[pi++] = c.cx + 0.5; pos[pi++] = c.z + 1; pos[pi++] = c.cy + 0.5;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    _3colLines = new THREE.LineSegments(geo,
      new THREE.LineBasicMaterial({ color: 0xeeece6, transparent: true, opacity: 0.45 }));
    _3scene.add(_3colLines);
  }

  // ── Space-graph edges ──────────────────────────────────────────────────
  _3drop(_3graphLines); _3graphLines = null;
  if (typeof showG !== 'undefined' && showG &&
      graphData.edges.length && graphData.edges.length < 4000) {
    const nm = {};
    graphData.nodes.forEach(n => nm[n.id] = n);
    const pos = [];
    for (const e of graphData.edges) {
      const fn = nm[e.from], tn = nm[e.to];
      if (!fn || !tn) continue;
      pos.push(fn.x + 0.5, fn.z + 0.5, fn.y + 0.5,
               tn.x + 0.5, tn.z + 0.5, tn.y + 0.5);
    }
    if (pos.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      _3graphLines = new THREE.LineSegments(geo,
        new THREE.LineBasicMaterial({ color: 0x4e4e58, transparent: true, opacity: 0.30 }));
      _3scene.add(_3graphLines);
    }
  }
}

// ─── Show / hide ──────────────────────────────────────────────────────────────

function show3D() {
  if (_3cont.style.display === 'block') {
    // Already visible: just update the scene geometry
    rebuild3D();
    return;
  }
  _3cont.style.display = 'block';
  document.getElementById('mc').style.display = 'none';
  _3init();
  _3onResize();
  rebuild3D();
}

function hide3D() {
  _3cont.style.display = 'none';
  document.getElementById('mc').style.display = 'block';
}
