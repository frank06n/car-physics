# Car Physics Sandbox — Three.js + TypeScript

A small rendering-only starter project. It loads a terrain heightmap from a plain-text file and places a 3D cube on it. There is **no physics or collision system** yet.

## Requirements

- Node.js `^20.19.0` or `>=22.12.0` (required by Vite 8)
- npm

## Run

```bash
npm install
npm run dev
```

Open the local URL printed by Vite. To create a production build:

```bash
npm run build
npm run preview
```

## Project layout

```text
src/
├── main.ts                    # App entry point / assembles the scene
├── style.css                  # Full-screen canvas and small HUD
├── core/
│   └── SceneManager.ts        # Scene, camera, lights, renderer, orbit controls
├── terrain/
│   └── HeightmapTerrain.ts    # Text parser, terrain mesh, height lookup
└── objects/
    └── DebugCube.ts           # Simple cube mesh

public/
└── terrain/
    └── heightmap.txt          # Editable 2D height grid
```

## Heightmap format

`public/terrain/heightmap.txt` is a whitespace-separated rectangular grid:

```text
0 0 0 0
0 1 2 1
0 2 4 2
0 1 2 1
```

- Each line is one row.
- Each number is one height sample.
- Rows map to the world's **Z** axis; columns map to **X**.
- Blank lines and lines starting with `#` are ignored.
- Rows must all have the same number of values, and the grid must be at least 2 × 2.

Change `cellSize`, `heightScale`, and `heightOffset` in `src/main.ts` to control the terrain's dimensions and elevation.

## Useful extension points

- Add vehicle models or a future vehicle visualizer under `src/objects/`.
- Add input handling under `src/input/`.
- Keep future simulation code separate from Three.js rendering (for example, `src/physics/`).
- `HeightmapTerrain.getHeightAt(x, z)` provides a bilinearly interpolated terrain height in world coordinates. It is only a height query; it does not implement collision response.
