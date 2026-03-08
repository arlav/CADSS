# CADSS - Cellular-Architecture-Design-Stigmergic-Systems

A 3D cellular automaton for architectural space synthesis. Cells are spaces. Faces and edges are structure. Commune signals modulate architectural parameters. Export to [TopologicPy](https://github.com/wassimj/topologicpy) for spatial governance analysis.

The project extends the computational morphogenesis research presented in Dounas, Spaeth, Wu & Zhang (CAAD Futures 2017) [1], translating the logic of Conway's Game of Life [2] from 2D to 3D and grounding its outputs in a topologically rigorous spatial ontology via TopologicPy [3].

---

## Concept

The direct inspiration is Valery Mironov's [Cellular Synthesizer](https://valerymironov.com), which maps a 2D CA grid to musical parameters. Here the same principle is applied to building production: a 3D Moore-neighbourhood CA grows spatial configurations across a variable grid, four commune types modulate programme distribution with altitude, and every structural element — slab, column, beam, wall — is derived from cell adjacency topology rather than assigned as a cell type. The result can be exported as a fully attributed TopologicPy `CellComplex` for downstream governance analysis and BIM integration.

---

## Quick start

```bash
# App — open in any modern browser, no build step needed
open index.html

# Governance analysis — requires topologicpy
pip install topologicpy
python python/governance.py path/to/ca3d_gen000_12x12x8.json
```

The JSON file is produced by the **Export Raw JSON** button in the app. The TopologicPy Python script is produced by **Export TopologicPy Script**.

---

## Repository layout

```
cellular-architect/
├── index.html              HTML entry point; loads all JS modules in order
├── js/
│   ├── ca-engine.js        Grid allocation, CA rules, circulation locking
│   ├── topology.js         Structural derivation, spatial graph, commune signals
│   ├── render.js           Canvas rendering (axonometric / plan / section)
│   ├── export.js           TopologicPy .py generator + JSON debug export
│   └── app.js              UI orchestration, run loop, controls (load last)
├── python/
│   └── governance.py       Standalone TopologicPy governance analysis
└── CLAUDE.md               Developer context (architecture, API notes, decisions)
```

Script load order in `index.html` is mandatory: `ca-engine.js → topology.js → render.js → export.js → app.js`. All files share a single global scope.

---

## Spatial ontology

The central design decision: **structure is never a cell type**. All structural elements are derived from cell-boundary topology after each step, not encoded in the grid.

| Element | Derivation | TopologicPy class |
|---|---|---|
| Space | Cell value: Void / Programme / Circulation / Service | `Cell` |
| Slab | Shared XY face between `cell[x,y,z]` and `cell[x,y,z+1]` | `Face` |
| Wall | Shared XZ or YZ face between laterally adjacent cells | `Face` |
| Column | Vertical edge at corner `(cx,cy)` where ≥ 2 surrounding cells are occupied | `Edge` |
| Beam | Horizontal edge at corner, same occupancy criterion | `Edge` |
| Graph node | Centroid of each occupied cell | `Vertex` |

Every element carries a `dict{}` — a structured dictionary of semantic attributes — that maps 1:1 to a `topologicpy.Dictionary` on export.

---

## CA rules

The neighbourhood is a full 26-cell Moore neighbourhood with **anisotropic weighting**, reflecting the structural primacy of vertical load paths in buildings:

| Category | Offset type | Default weight |
|---|---|---|
| `aniso[0]` | Vertical face (±Z only) | 1.8 |
| `aniso[1]` | Horizontal face (±X or ±Y only) | 1.0 |
| `aniso[2]` | Edge offsets (mixed axes) | 0.5 |
| `aniso[3]` | Corner offsets (all three axes) | 0.2 |

An altitude factor `zf = 1 + (z / GZ) × 0.25` modulates the born and survive thresholds, encoding the tendency of building programmes to thin out at height. This is a direct formalisation of the density gradient observed in the CAAD Futures 2017 experiments [1].

**Step rules:**

- Alive cell: survives if `rSn × zf ≤ w ≤ rSx × zf`, otherwise dies to Void
- Dead cell: born if `w ≈ rB × zf ± 0.5`, type selected by commune bias

Grid dimensions are variable: X/Y from 4–60 cells, Z from 2–79 storeys. Cell dimensions are fixed at 3.0 × 3.0 × 3.2 m, giving real-world coordinates throughout.

---

## Vertical circulation guarantee

The key structural invariant of this version. **Locked circulation cores are columns that the CA cannot kill.**

A `circ_mask` (`Uint8Array[GX×GY]`) marks plan positions as locked cores. Any `(x,y)` position with mask bit = 1 is stamped as `CIRC` across every Z level after every step, by `assertCores()`, regardless of neighbourhood weights. The CA computation is skipped entirely for masked cells in `step()`.

**Core placement** scales deterministically with grid size:

| Grid dimensions | Core layout |
|---|---|
| GX or GY < 8 | 1 central core |
| Both < 16 | 4 cores at ¼/¾ positions |
| Larger | 4 cores at ¼/¾ positions scaled to grid |

**Manual override in plan view:** painting `Circulation` onto any cell promotes its whole column to a locked core; painting `Void` onto a core removes it from the mask.

The topological consequence: every locked core provides a continuous vertical path through the `CellComplex` from Z=0 to Z=GZ−1. `governance.py` verifies this as Gov-0 before running the standard seven checks.

---

## TopologicPy export

### 8-step pipeline

The exported Python script and `governance.py` both implement the same pipeline:

1. `Cell.ByFaces()` — build cuboid Cell objects from bounding-box coordinates
2. `CellComplex.ByCells(topo_cells, tolerance=TOL)` — shared faces auto-discovered
3. Re-assign `Dictionary` to Cells by centroid matching  
   *(Dictionaries set before assembly are silently dropped by `ByCells()` — centroid-key matching post-assembly is the correct approach)*
4. Classify faces: `Face.Normal()[2] > 0.9` → Slab, else Wall; assign Dictionary by centroid
5. Classify edges: `|dz| > 0.1` → Column, else Beam; assign Dictionary by midpoint
6. `Graph.ByTopology(cc, direct=True, useInternalVertex=True, tolerance=TOL)`
7. Re-assign Dictionary to Graph vertices by centroid matching
8. Governance analysis on Graph + CellComplex

### Governance checks

`python/governance.py` reads a JSON export and runs eight checks:

| Check | Description |
|---|---|
| Gov-0 | **Vertical core continuity** — every locked core reaches Z=0 |
| Gov-1 | Programme accessibility via Circulation (BFS from all Circ cells) |
| Gov-2 | Column stack ground continuity (floating stacks flagged) |
| Gov-3 | Slab coverage per floor (structural slabs / GX×GY) |
| Gov-4 | Service proximity to Programme (BFS from all Service cells) |
| Gov-5 | Commune distribution breakdown per Z zone |
| Gov-6 | Degree sequence, betweenness centrality, hub identification |
| Gov-7 | Shortest path: nearest Circulation core → isolated Programme cell |

---

## Controls

| Control | Action |
|---|---|
| Keys `0` `1` `2` `3` | Select space type (Void / Programme / Circulation / Service) |
| `Space` | Run / pause |
| `S` | Single step |
| Paint in plan view | Draw cells at current Z slice |
| Scroll in axo view | Rotate camera |
| Rebuild button | Reallocate grid and reseed with new dimensions |
| α β γ δ sliders | Anisotropy weights for vertical face / horiz face / edge / corner |
| Born / Survive sliders | CA rule thresholds |
| Z-layer dots | Cycle commune assignment per floor |

---

## Stage II — planned extensions

- Feed Gov-0/Gov-1 results back into CA rule modification mid-growth (adaptive governance)
- `Graph.MinimumSpanningTree(g)` → structural skeleton extraction
- `CellComplex.ExternalFaces(cc)` → facade surface extraction
- `Graph.CommunityPartition(g, key='community')` → commune cluster analysis
- UI governance indicators: green/amber/red per check in the right panel

---

## References

**[1]** Dounas, T., Spaeth, A.B., Wu, H. & Zhang, C. (2017). Dense urban typologies and the game of life: evolving cellular automata. In Çagdas, G., Özkar, M., Gül, L.F. & Gürer, E. (eds.), *Future Trajectories of Computation in Design: Proceedings of the 17th International Conference on Computer-Aided Architectural Design Futures (CAAD Futures 2017)*, Istanbul, 12–14 July 2017, pp. 648–666. Istanbul Technical University.  
URL: https://papers.cumincad.org/data/works/att/caadria2017_101.pdf

**[2]** Gardner, M. (1970). Mathematical games: the fantastic combinations of John Conway's new solitaire game "life". *Scientific American*, 223(4), 120–123.  
URL: https://www.scientificamerican.com/article/mathematical-games-1970-10/

**[3]** Jabi, W. & Chatzivasileiadi, A. (2021). Topologic: exploring spatial reasoning through geometry, topology, and semantics. In Eloy, S., Leite Viana, D., Morais, F. & Vieira Vaz, J. (eds.), *Formal Methods in Architecture*, pp. 277–285. Springer International Publishing.  
DOI: https://doi.org/10.1007/978-3-030-57509-0_25

**[4]** Jabi, W. (2025). TopologicPy: a syntopic integration of geometry, topology, and semantics in architectural design. In Marques, B., Ruivo, C., Leite Viana, D. & Vieira Vaz, J. (eds.), *Formal Methods in Architecture (FMA 2024)*. Springer, Cham.  
DOI: https://doi.org/10.1007/978-3-032-02782-5_1  
Code: https://github.com/wassimj/topologicpy

**[5]** Dounas, T. & Lombardi, D. (eds.) (2022). *Blockchain for Construction*. Blockchain Technologies series. Springer, Singapore.  
ISBN: 978-981-19-3758-3. DOI: https://doi.org/10.1007/978-981-19-3759-0

---

## Author

Theodoros Dounas  
Associate Professor, [School of Textiles and Design, Heriot-Watt University](https://researchportal.hw.ac.uk/en/persons/theo-dounas/publications/)
Director, [Adventurous Systems Ltd](https://adventurous.systems)  
Vice Chair of the Board, [European Council for Computing in Construction (EC3)](https://ec-3.org)
