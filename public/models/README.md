# Blockbench Models (`public/models/`)

Links Tour 2001 automatically loads custom low-poly models exported from **Blockbench** (https://blockbench.net/)!

## Supported Formats
1. **`.glb` (glTF 2.0 Binary — Recommended)** — In Blockbench: `File → Export → Export glTF Model` (enable Embedded Textures).
2. **`.bbmodel` (Native Blockbench Project)** — Drop the `.bbmodel` JSON directly!

## Option A: Live Hot-Swap (Instant, No Reload!)
Just **drag and drop** any `.glb` or `.bbmodel` file from Blockbench straight onto the game window in your browser to swap the 3D model live on the course!
- Include `golfer`, `flag`, `clubhouse`, `tree_pine`, or `tree_oak` in the filename (defaults to `golfer`).

## Option B: Permanent Auto-Load (`public/models/manifest.json`)
Place your exported file in `public/models/` and list it in `public/models/manifest.json`:

```json
{
  "models": {
    "golfer": "golfer.glb",
    "flag": "flag.glb",
    "clubhouse": "clubhouse.bbmodel"
  }
}
```

Any mesh on a custom golfer whose name contains `shirt`, `torso`, `polo`, or `body` is automatically tinted to match the active player's shirt color!
