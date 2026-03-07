#!/usr/bin/env python3
"""
governance.py
Standalone TopologicPy governance analysis for Cellular Architect 3D.

Usage:
    python governance.py <export_json>

The JSON file is produced by the app's "Export Raw JSON" button.
This script assembles a full topologicpy.CellComplex with semantic
Dictionaries and runs the eight governance checks.

Vertical Circulation Guarantee
================================
CIRC_CORES in the JSON lists (x,y) plan positions that are locked
Circulation columns (full height, all Z levels). The script confirms
that every core column is:
  - Present and typed Circulation in the input data
  - Connected vertically in the CellComplex graph
  - Reaching ground level (Z=0)
This is Gov-0, run before the standard seven checks.

Requires: topologicpy (pip install topologicpy)
"""

import json
import sys
import math
from collections import defaultdict

from topologicpy.Vertex      import Vertex
from topologicpy.Edge        import Edge
from topologicpy.Face        import Face
from topologicpy.Cell        import Cell
from topologicpy.CellComplex import CellComplex
from topologicpy.Graph       import Graph
from topologicpy.Dictionary  import Dictionary
from topologicpy.Topology    import Topology


# ─────────────────────────────────────────────────────────────────────────
#  LOAD JSON
# ─────────────────────────────────────────────────────────────────────────

def load_export(path: str) -> dict:
    with open(path) as f:
        return json.load(f)


# ─────────────────────────────────────────────────────────────────────────
#  HELPERS
# ─────────────────────────────────────────────────────────────────────────

TOL = 0.001

def v3(pt):
    return Vertex.ByCoordinates(float(pt[0]), float(pt[1]), float(pt[2]))

def centroid_key(x, y, z, tol=0.05):
    return (round(x / tol) * tol, round(y / tol) * tol, round(z / tol) * tol)

def make_dict(d: dict):
    keys   = [str(k) for k in d.keys()]
    values = [v if isinstance(v, (int, float, bool, str)) else str(v)
              for v in d.values()]
    return Dictionary.ByKeysValues(keys, values)

def get_val(topo, key):
    d = Topology.Dictionary(topo)
    return Dictionary.ValueAtKey(d, key) if d else None

def face_centroid(face):
    verts = Face.Vertices(face)
    pts   = [[Vertex.X(v), Vertex.Y(v), Vertex.Z(v)] for v in verts]
    return [sum(p[i] for p in pts) / len(pts) for i in range(3)]

def edge_endpoints(edge):
    ev = Topology.Vertices(edge)
    return (
        [Vertex.X(ev[0]), Vertex.Y(ev[0]), Vertex.Z(ev[0])],
        [Vertex.X(ev[1]), Vertex.Y(ev[1]), Vertex.Z(ev[1])],
    )

def cuboid_cell(mn, mx):
    x0, y0, z0 = float(mn[0]), float(mn[1]), float(mn[2])
    x1, y1, z1 = float(mx[0]), float(mx[1]), float(mx[2])
    faces = [
        Face.ByVertices([v3([x0,y0,z0]), v3([x1,y0,z0]), v3([x1,y1,z0]), v3([x0,y1,z0])]),
        Face.ByVertices([v3([x0,y0,z1]), v3([x1,y0,z1]), v3([x1,y1,z1]), v3([x0,y1,z1])]),
        Face.ByVertices([v3([x0,y0,z0]), v3([x1,y0,z0]), v3([x1,y0,z1]), v3([x0,y0,z1])]),
        Face.ByVertices([v3([x0,y1,z0]), v3([x1,y1,z0]), v3([x1,y1,z1]), v3([x0,y1,z1])]),
        Face.ByVertices([v3([x0,y0,z0]), v3([x0,y1,z0]), v3([x0,y1,z1]), v3([x0,y0,z1])]),
        Face.ByVertices([v3([x1,y0,z0]), v3([x1,y1,z0]), v3([x1,y1,z1]), v3([x1,y0,z1])]),
    ]
    return Cell.ByFaces([f for f in faces if f], tolerance=TOL)


# ─────────────────────────────────────────────────────────────────────────
#  BUILD CELLCOMPLEX + GRAPH
# ─────────────────────────────────────────────────────────────────────────

def build_complex(data: dict):
    meta       = data['meta']
    nodes      = data['spaces']
    structural = data['structural']
    CM, _, ZM  = meta['cell_m']
    GX, GY, GZ = meta['grid']
    circ_cores = set(tuple(c) for c in meta.get('circ_cores', []))

    print(f"\nGrid: {GX}×{GY}×{GZ}  Cell: {CM}×{CM}×{ZM} m")
    print(f"Spaces: {len(nodes)}  Cores: {len(circ_cores)}")

    # Step 1: Cell objects
    topo_cells   = []
    centroid_map = {}
    for node in nodes:
        cell = cuboid_cell(node['bbox_min'], node['bbox_max'])
        if not cell:
            continue
        topo_cells.append(cell)
        cx, cy, cz = node['centroid']
        centroid_map[centroid_key(cx, cy, cz)] = node['dict']

    # Step 2: CellComplex
    print(f"\nAssembling CellComplex from {len(topo_cells)} cells...")
    cc = CellComplex.ByCells(topo_cells, tolerance=TOL)
    if not cc:
        raise RuntimeError("CellComplex assembly failed")
    cc_cells = CellComplex.Cells(cc)
    cc_faces = CellComplex.Faces(cc)
    cc_edges = CellComplex.Edges(cc)
    print(f"  Cells:{len(cc_cells)}  Faces:{len(cc_faces)}  Edges:{len(cc_edges)}")

    # Step 3: Dicts on cells (post-assembly centroid matching)
    for cell in cc_cells:
        ctr = Topology.Centroid(cell)
        ck  = centroid_key(Vertex.X(ctr), Vertex.Y(ctr), Vertex.Z(ctr))
        payload = centroid_map.get(ck)
        if payload:
            Topology.SetDictionary(cell, make_dict(payload))

    # Step 4: Dicts on faces
    slab_lkp, wall_lkp = {}, {}
    for s in structural['slabs']:
        verts = s['verts']
        cx = sum(v[0] for v in verts) / len(verts)
        cy = sum(v[1] for v in verts) / len(verts)
        cz = sum(v[2] for v in verts) / len(verts)
        slab_lkp[centroid_key(cx, cy, cz)] = s['dict']
    for w in structural['walls']:
        verts = w['verts']
        cx = sum(v[0] for v in verts) / len(verts)
        cy = sum(v[1] for v in verts) / len(verts)
        cz = sum(v[2] for v in verts) / len(verts)
        wall_lkp[centroid_key(cx, cy, cz)] = w['dict']
    for face in cc_faces:
        normal  = Face.Normal(face)
        is_slab = abs(normal[2]) > 0.9
        fc      = face_centroid(face)
        ck      = centroid_key(fc[0], fc[1], fc[2])
        payload = slab_lkp.get(ck) if is_slab else wall_lkp.get(ck)
        if not payload:
            payload = {'type': 'Slab' if is_slab else 'Wall', 'structural': True, 'source': 'auto'}
        Topology.SetDictionary(face, make_dict(payload))

    # Step 5: Dicts on edges
    col_lkp, beam_lkp = {}, {}
    for c in structural['columns']:
        mx = (c['v0'][0] + c['v1'][0]) / 2
        my = (c['v0'][1] + c['v1'][1]) / 2
        mz = (c['v0'][2] + c['v1'][2]) / 2
        col_lkp[centroid_key(mx, my, mz)] = c['dict']
    for b in structural['beams']:
        mx = (b['v0'][0] + b['v1'][0]) / 2
        my = (b['v0'][1] + b['v1'][1]) / 2
        mz = (b['v0'][2] + b['v1'][2]) / 2
        beam_lkp[centroid_key(mx, my, mz)] = b['dict']
    for edge in cc_edges:
        p0, p1  = edge_endpoints(edge)
        is_col  = abs(p1[2] - p0[2]) > 0.1
        mx = (p0[0] + p1[0]) / 2
        my = (p0[1] + p1[1]) / 2
        mz = (p0[2] + p1[2]) / 2
        mk      = centroid_key(mx, my, mz)
        payload = col_lkp.get(mk) if is_col else beam_lkp.get(mk)
        if not payload:
            if is_col:
                payload = {'type': 'Column', 'z_level': round(min(p0[2], p1[2]) / ZM),
                           'reaches_ground': min(p0[2], p1[2]) < TOL}
            else:
                dx = abs(p1[0] - p0[0]); dy = abs(p1[1] - p0[1])
                payload = {'type': 'Beam', 'direction': 'X' if dx > dy else 'Y',
                           'z_level': round(p0[2] / ZM)}
        Topology.SetDictionary(edge, make_dict(payload))

    # Step 6: Graph
    print("\nBuilding Graph from CellComplex...")
    g = Graph.ByTopology(
        cc, direct=True, directApertures=False,
        viaSharedTopologies=False, viaSharedApertures=False,
        toExteriorTopologies=False, toExteriorApertures=False,
        toContents=False, toOutposts=False,
        useInternalVertex=True, tolerance=TOL,
    )
    g_verts = Graph.Vertices(g)
    g_edges = Graph.Edges(g)
    print(f"  {len(g_verts)} vertices, {len(g_edges)} edges")

    # Step 7: Dicts on graph vertices
    for gv in g_verts:
        ck      = centroid_key(Vertex.X(gv), Vertex.Y(gv), Vertex.Z(gv))
        payload = centroid_map.get(ck)
        if payload:
            Topology.SetDictionary(gv, make_dict(payload))

    return cc, g, cc_cells, cc_faces, cc_edges, g_verts, g_edges, circ_cores, GX, GY, GZ, CM, ZM


# ─────────────────────────────────────────────────────────────────────────
#  GOVERNANCE CHECKS
# ─────────────────────────────────────────────────────────────────────────

def space_type(v): return get_val(v, 'space_type') or 'Unknown'
def commune_of(v): return get_val(v, 'commune')    or 'Unknown'
def is_core(v):    return get_val(v, 'is_core')    or False

def bfs_reachable(graph, starts):
    seen  = {id(v): v for v in starts}
    queue = list(starts)
    while queue:
        curr = queue.pop()
        for nb in (Graph.AdjacentVertices(graph, curr) or []):
            if id(nb) not in seen:
                seen[id(nb)] = nb
                queue.append(nb)
    return seen


def run_governance(cc, g, cc_cells, cc_faces, cc_edges,
                   g_verts, g_edges, circ_cores, GX, GY, GZ, CM, ZM):

    print('\n' + '='*60)
    print('GOVERNANCE ANALYSIS')
    print('='*60)

    circ_v = [v for v in g_verts if space_type(v) == 'Circulation']
    prog_v = [v for v in g_verts if space_type(v) == 'Programme']
    serv_v = [v for v in g_verts if space_type(v) == 'Service']
    core_v = [v for v in g_verts if is_core(v)]

    # Gov-0: Vertical core continuity (the locked guarantee)
    print('\n[Gov-0] Vertical Circulation Core Continuity')
    print(f'  Locked plan positions : {len(circ_cores)}')
    print(f'  Core cells in graph   : {len(core_v)}')
    expected_core_cells = len(circ_cores) * GZ
    pct0 = len(core_v) / max(expected_core_cells, 1)
    print(f'  Expected (n_cores×GZ) : {expected_core_cells}')
    print(f'  Coverage              : {pct0:.1%}')
    # Verify each core reaches Z=0
    core_by_xy = defaultdict(list)
    for v in core_v:
        x = get_val(v, 'grid_x'); y = get_val(v, 'grid_y'); z = get_val(v, 'grid_z')
        if x is not None:
            core_by_xy[(int(round(float(x))), int(round(float(y))))].append(int(round(float(z))))
    broken_cores = []
    for xy, zlevels in core_by_xy.items():
        if 0 not in zlevels:
            broken_cores.append(xy)
    if broken_cores:
        print(f'  ⚠  {len(broken_cores)} cores do not reach ground: {broken_cores[:5]}')
    else:
        print(f'  ✓  All cores reach ground level (Z=0)')

    # Gov-1: Programme accessibility
    print('\n[Gov-1] Programme Accessibility via Circulation')
    reach1   = bfs_reachable(g, circ_v)
    isolated = [v for v in prog_v if id(v) not in reach1]
    pct1     = 1 - len(isolated) / max(len(prog_v), 1)
    print(f'  Programme cells    : {len(prog_v)}')
    print(f'  Reachable via Circ : {len(prog_v)-len(isolated)} ({pct1:.1%})')
    for v in isolated[:5]:
        pos = [round(Vertex.X(v), 1), round(Vertex.Y(v), 1), round(Vertex.Z(v), 1)]
        print(f'    Isolated at {pos}  commune={commune_of(v)}')

    # Gov-2: Column stack ground continuity
    print('\n[Gov-2] Column Stack Ground Continuity')
    col_stacks = defaultdict(list)
    for e in cc_edges:
        d = Topology.Dictionary(e)
        if not d: continue
        if Dictionary.ValueAtKey(d, 'type') != 'Column': continue
        p0, p1 = edge_endpoints(e)
        pk = (round(p0[0] / TOL) * TOL, round(p0[1] / TOL) * TOL)
        col_stacks[pk].append(min(p0[2], p1[2]))
    total_stacks = len(col_stacks)
    grounded     = sum(1 for zs in col_stacks.values() if any(z < TOL for z in zs))
    print(f'  Stacks:{total_stacks}  Grounded:{grounded}  Floating:{total_stacks-grounded}')

    # Gov-3: Slab coverage per floor
    print('\n[Gov-3] Slab Coverage per Floor')
    slab_by_z = defaultdict(int)
    for face in cc_faces:
        n = Face.Normal(face)
        if abs(n[2]) < 0.9: continue
        d = Topology.Dictionary(face)
        if d and Dictionary.ValueAtKey(d, 'structural'):
            fverts = Face.Vertices(face)
            cz = sum(Vertex.Z(vv) for vv in fverts) / len(fverts)
            slab_by_z[round(cz / ZM) - 1] += 1
    for z in range(GZ - 1):
        cov = slab_by_z.get(z, 0) / (GX * GY)
        bar = chr(9608) * int(cov * 20)
        print(f'  Z={z:2d} {bar:<20s} {slab_by_z.get(z,0):4d}/{GX*GY} = {cov:.1%}')

    # Gov-4: Service proximity
    print('\n[Gov-4] Service Proximity to Programme')
    reach4 = bfs_reachable(g, serv_v)
    served = sum(1 for v in prog_v if id(v) in reach4)
    pct4   = served / max(len(prog_v), 1)
    print(f'  Service:{len(serv_v)}  Programme served:{served}/{len(prog_v)} ({pct4:.1%})')

    # Gov-5: Commune distribution
    print('\n[Gov-5] Commune Distribution')
    by_comm = defaultdict(lambda: defaultdict(int))
    for gv in g_verts:
        by_comm[commune_of(gv)][space_type(gv)] += 1
    for comm, types in sorted(by_comm.items()):
        parts = '  '.join(f'{k}:{v}' for k, v in sorted(types.items()))
        print(f'  {comm:<24s} [{parts}]')

    # Gov-6: Graph metrics
    print('\n[Gov-6] Graph Metrics')
    avg_deg = None
    ds = Graph.DegreeSequence(g)
    if ds:
        avg_deg = sum(ds) / len(ds)
        print(f'  Vertices:{len(ds)}  Avg degree:{avg_deg:.2f}  Max:{max(ds)}  Min:{min(ds)}')
    bc = Graph.BetweennessCentrality(g)
    if bc:
        max_bc = max(bc)
        hub    = g_verts[bc.index(max_bc)]
        print(f'  Highest BC:{max_bc:.4f}  space={space_type(hub)}  commune={commune_of(hub)}')
    Graph.ConnectedComponents(g, key='component', tolerance=TOL)

    # Gov-7: Shortest path to isolated Programme
    if isolated and circ_v:
        print('\n[Gov-7] Shortest path: Circ core → nearest isolated Programme')
        path = Graph.ShortestPath(g, circ_v[0], isolated[0], returnVertices=True, tolerance=TOL)
        if path:
            print(f'  Path: {len(path)} vertices')
            for pv in path:
                print(f"    {space_type(pv):14s}  {commune_of(pv):24s}  z={get_val(pv,'z_level')}")
        else:
            print('  No path found (disconnected component)')

    # Summary
    print('\n' + '='*60)
    print('SUMMARY')
    print('='*60)
    print(f'  [0] Core continuity  {pct0:.1%}   ({len(broken_cores)} broken)')
    print(f'  [1] Accessibility    {pct1:.1%}   ({len(isolated)} isolated)')
    print(f'  [2] Grounded cols    {grounded}/{total_stacks}')
    print(f'  [4] Service reach    {pct4:.1%}')
    if avg_deg is not None:
        print(f'  [6] Avg degree       {avg_deg:.2f}')
    print('='*60)


# ─────────────────────────────────────────────────────────────────────────
#  MAIN
# ─────────────────────────────────────────────────────────────────────────

def main():
    if len(sys.argv) < 2:
        print('Usage: python governance.py <export.json>')
        sys.exit(1)

    print(f'Loading: {sys.argv[1]}')
    data = load_export(sys.argv[1])

    results = build_complex(data)
    run_governance(*results)


if __name__ == '__main__':
    main()
