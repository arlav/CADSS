# CLAUDE.md
# Cellular Architect 3D — Project Context

## What this project is

A 3D cellular automaton that synthesises architectural space, analogous to Valery Mironov's Cellular Synthesizer (valerymironov.com) translated from music to building production. Cells are spaces, faces and edges are structure, commune signals modulate architectural parameters. The project is developed by Theo Dounas (Heriot-Watt University / Adventurous Systems Ltd) and extends his 2017 CAADRIA paper (with Spaeth, Wu & Zhang) on 3D Game of Life for architectural morphogenesis.

## Repository layout

```
cellular-architect/
├── index.html          Single HTML entry point; loads all JS in order
├── js/
│   ├── ca-engine.js    Grid state, CA rules, circulation locking
│   ├── topology.js     Structural derivation, spatial graph, commune signals
│   ├── render.js       Canvas rendering (axo / plan / section)
│   ├── export.js       TopologicPy Python export + JSON debug export
│   └── app.js          UI orchestration, run loop, controls (load last)
├── python/
│   └── governance.py   Standalone TopologicPy governance analysis
└── CLAUDE.md           This file
```

**Script load order in index.html is mandatory:**
`ca-engine.js → topology.js → render.js → export.js → app.js`

All files share a single global scope (plain `<script>` tags, no ES modules). Variables defined in earlier files are consumed by later ones.

## Ontological model

This is the core design decision. Structure is **never** a cell type.

| Topological class | CA analogue | TopologicPy class |
|---|---|---|
| Cell | Space (Void/Programme/Circulation/Service) | `topologicpy.Cell` |
| Face (horizontal) | Slab — shared XY face between vertically adjacent cells | `topologicpy.Face` |
| Face (vertical) | Wall — shared XZ/YZ face between lateral cells | `topologicpy.Face` |
| Edge (vertical) | Column — vertical edge at cell-corner, ≥2 adj. cells occupied | `topologicpy.Edge` |
| Edge (horizontal) | Beam — horizontal edge at cell-corner | `topologicpy.Edge` |
| Graph vertex | Space node (centroid of each occupied cell) | `topologicpy.Vertex` |

All elements carry a `dict{}` that maps to a `topologicpy.Dictionary` on export.

## Vertical circulation guarantee

**The key invariant of this version.** Circulation cores are locked columns that the CA cannot modify.

### How it works

1. `placeCores()` in `ca-engine.js` computes deterministic `(x,y)` positions from grid geometry and writes them to `circ_mask` (a flat `Uint8Array[GX*GY]`).
2. `assertCores()` stamps every masked position as `CIRC` across all Z levels. Called after every `step()` and after `randomize()`.
3. `step()` skips the CA entirely for masked cells — they go straight to `_ng[i] = CIRC`.
4. Core scaling: `GX|GY < 8` → 1 central core; both `< 16` → 4 cores at quarter-points; larger → 4 cores at ~¼/¾.
5. Manual override: painting `CIRC` in plan view promotes a column to a locked core (updates `circ_mask`); painting `VOID` removes it.

### Why this matters topologically

A locked core guarantees a continuous vertical path through the CellComplex from Z=0 to Z=GZ-1. In `governance.py` this is verified as Gov-0 before the standard seven checks. In TopologicPy, `Graph.ShortestPath` from any Programme cell to a core vertex will always find a path if the building is spatially connected.

## CA rules (Moore 26-cell neighbourhood)

Anisotropic weighting — the neighbourhood is not uniform:

| Category | Offset type | Default weight |
|---|---|---|
| `aniso[0]` | Vertical face (±Z only) | 1.8 |
| `aniso[1]` | Horizontal face (±X or ±Y) | 1.0 |
| `aniso[2]` | Edge (dz≠0 + one horiz, or two horiz) | 0.5 |
| `aniso[3]` | Corner (all three axes non-zero) | 0.2 |

Altitude factor `zf = 1 + (z/GZ)*0.25` makes upper floors harder to populate (models decreasing programme density with height, from the Dounas et al. paper).

Rules:
- **Alive** → survives if `rSn*zf ≤ w ≤ rSx*zf`
- **Dead** → born if `w ≈ rB*zf ± 0.5`

## TopologicPy export

Two export functions in `export.js`:

- **Export TopologicPy Script** — generates a self-contained `.py` file implementing the 8-step pipeline below
- **Export Raw JSON** — debug dump including `circ_cores` list

### 8-step pipeline (in exported `.py` and `governance.py`)

1. `Cell.ByFaces()` cuboids from bbox coordinates
2. `CellComplex.ByCells(topo_cells, tolerance=TOL)` — shared faces auto-discovered
3. Re-assign `Dictionary` to Cells by centroid matching (**critical: Dicts are lost during ByCells()**)
4. Classify `Face.Normal()[2] > 0.9` → Slab, else Wall; match centroid → assign Dictionary
5. Classify `|dz| > 0.1` → Column, else Beam; match midpoint → assign Dictionary
6. `Graph.ByTopology(cc, direct=True, useInternalVertex=True, tolerance=TOL)`
7. Re-assign Dictionary to Graph vertices by centroid matching
8. Governance analysis

### Verified TopologicPy API (tested against installed package)

```python
Dictionary.ByKeysValues(keys, values)      # constructor
Topology.SetDictionary(topo, dict)         # set dict on any topology
Topology.Dictionary(topo)                  # retrieve dict
Dictionary.ValueAtKey(dict, key)           # read value
Face.Normal(face)                          # → [nx, ny, nz]
Topology.Vertices(edge)                    # → vertex list
Graph.ByTopology(cc, direct=True, useInternalVertex=True, tolerance=TOL)
Graph.AdjacentVertices(graph, vertex)
Graph.ShortestPath(g, vA, vB, returnVertices=True, tolerance=TOL)
Graph.DegreeSequence(g)                    # → list[int]
Graph.BetweennessCentrality(g)             # → list[float]
Graph.ConnectedComponents(g, key='component', tolerance=TOL)
Graph.CommunityPartition(g, key='community', tolerance=TOL)  # no 'resolution' kwarg
Topology.SharedFaces(cellA, cellB)         # no tolerance arg
CellComplex.ExternalFaces(cc)
CellComplex.InternalFaces(cc)
```

**Critical note:** `CellComplex.ByCells()` silently drops Dictionaries set on Cell objects before assembly. Always set Dictionaries after assembly using centroid-key matching.

## Governance checks (python/governance.py)

| Check | Description |
|---|---|
| Gov-0 | **Vertical core continuity** — confirms every locked core reaches Z=0 |
| Gov-1 | Programme accessibility via Circulation (BFS) |
| Gov-2 | Column stack ground continuity |
| Gov-3 | Slab coverage per floor |
| Gov-4 | Service proximity to Programme |
| Gov-5 | Commune distribution breakdown |
| Gov-6 | Graph degree sequence + betweenness centrality |
| Gov-7 | Shortest path: Circulation core → nearest isolated Programme cell |

Gov-0 is new in this version; the others are carried over from Stage I.

## Stage II extension points

These are documented in the exported Python script but not yet implemented:

- Feed Gov-0/Gov-1 results back into CA rule modification during growth
- `Graph.MinimumSpanningTree(g)` → structural skeleton extraction
- `CellComplex.ExternalFaces(cc)` → facade extraction
- `Graph.CommunityPartition(g, key='community')` → commune cluster analysis
- UI governance indicators (green/amber/red per check in right panel)

## Commune signals → architectural parameters

4 communes (Ground/Civic, Podium/Mixed, Tower/Habitation, Roof/Service) map Z-layers to spatial programmes. Commune signals are occupation densities (0–1) computed each step and fed into 10 architectural parameters (Porosity, Ceiling Ht., Corridor W., Service Dens., Bay Rhythm, Facade Depth, Floor Height, Aperture, Core Pos., Cantilever).

## Running the project

Open `index.html` in a browser. No build step, no server needed for the app itself.

For `governance.py`:
```bash
pip install topologicpy
python python/governance.py path/to/ca3d_gen000_12x12x8.json
```

## Related work and references

- Dounas, T., Spaeth, A.B., Wu, W. & Zhang, W. (2017). Dense Urban Typologies and the Game of Life: Evolving Cellular Automata. *CAADRIA 2017*. https://papers.cumincad.org/data/works/att/caadria2017_101.pdf
- Blockchain for Construction, Dounas et al., Springer 2022
- TopologicPy: https://github.com/wassimj/topologicpy
- Mironov Cellular Synthesizer (musical analogue): https://valerymironov.com
