# U1 Palette Fit

**Community voting is open until 3 January 2027, 23:59 UTC.** If this tool is useful to you, you can vote for it (card #44138) in the [Cash Fund gallery](https://app.easypromosapp.com/gallery/3055899/426629). One ballot per person, 10 different projects, email confirmation required.

[![ci](https://github.com/DesignMaster-Solutions/u1-palette-fit/actions/workflows/ci.yml/badge.svg)](https://github.com/DesignMaster-Solutions/u1-palette-fit/actions/workflows/ci.yml) `node --test` on every push, Node 20/22/24

You downloaded a multicolour model, your shelf has other colours, and the U1 holds four spools. U1 Palette Fit tells you which of your spools go in which slot, and says so when none of them fits, before you print. It reads the 3MF and runs in the browser or from the command line, with no dependencies.

Demo video (75 s): https://youtu.be/MSwfx5TIhws ([docs/demo.mp4](docs/demo.mp4)). Recorded on the live page with the Snapmaker Space Santa from `examples/ooglees-santa`: the Snapmaker Matte PLA line gets three exact matches and Engine Red at dE00 5.09; the four spools a community tester had leave the white with "no spool in reach"; then Download 4-slot 3MF and the slice in Snapmaker Orca 2.4.2-alpha ([evidence](docs/evidence/slice-snapmaker-orca-2.4.2.md)). Source of the video: `docs/video/demo.json`.

## Tested by someone else, and what changed

On 9 November 2026 Zoe_M, from Snapmaker's Community Team, ran the tool on a real file, the OOglees Santa, with four spools ([their post](https://forum.snapmaker.com/t/44138/2)). They reported three problems. All three were fixed the same day:

| What Zoe_M reported | What the tool does now |
| --- | --- |
| "I'm nor sure the RGB value of each color." | You pick a spool by name: 120 colours from the Snapmaker store ([9317172](https://github.com/DesignMaster-Solutions/u1-palette-fit/commit/9317172)), and Bambu Lab lines since 1 December. |
| "Why it said used? No but there are numbers next to it?" | It was a bug. The red body prints in filament 1 without the file naming it, so the tool called it unused. Fixed in [66fb092](https://github.com/DesignMaster-Solutions/u1-palette-fit/commit/66fb092), with a test built from that case. |
| With a dE00 far above 5, "maybe the slot plan is not supposed to give the following recommendation?" | A colour with nothing close gets "no spool in reach". On those four spools that is the white, the largest surface of the model (156.5 cm²). The red, at dE00 11.9, still gets the red spool, with the number shown. |

This was a test of the plan on screen. Nobody has reported a print made from it yet.

## Why

A MakerWorld or Printables project ships with the designer's filaments. The slicer's filament mapping dialog lets you re-assign them, but it does not know what is on your shelf, and the U1 has exactly four slots. This tool reads the palette, tells you which filaments the model really uses, folds the closest pair together when there are more than four, and picks the nearest spool for each slot. Distance is CIEDE2000 (dE00), the perceptual standard: under 2 is hard to see, 2 to 5 is visible side by side, over 5 is clearly different. Above 25 nothing on your shelf is even the same colour family (red vs dark red is 23.8, navy vs black 29.7, white vs yellow 30.5): the plan then says "no spool in reach" for that slot, names the nearest spool and its dE00, and leaves it for a spool you still need, instead of forcing a wrong one and taking it from another colour. The same holds when a spool is in reach but closer to another slot: the colour that loses it reads "no spool left within dE00 25" with the slot that holds its nearest spool, and never falls back to a spool beyond 25 (the four-colour MasterYoda.3mf attached to Snapmaker/OrcaSlicer#926, on `examples/spools.txt`, used to get Sunlu Lime at dE00 28.29 for its olive body).

## Use

Web: open `index.html` locally (any static server or straight from disk in a browser that allows module scripts from `file://`), or use https://designmaster-solutions.github.io/u1-palette-fit/. Drop the 3MF, paste your spools as `name,#RRGGBB` lines (or just `#RRGGBB`, or a Spoolman JSON export; if you do not know a spool's hex, type its name, pick the colour in the colour box and press "Add spool"), press Fit. Snapmaker spools can be picked by name instead: the selector under the spool list holds the 120 colours of the ten Snapmaker lines (SnapSpeed PLA, Matte PLA, Silk PLA, PLA Glow, PLA Translucent, PLA-CF, PETG HF, PETG Translucent, PETG-CF, TPU 95A HF), one colour or a whole line at a time. The values are the ones the official store prints in each colour selector, e.g. "Pearl White (E2DEDB)", read on 9 November 2026 from https://us.snapmaker.com/products/snapspeed-pla-filament and kept in `snapmaker_filaments.mjs`; they are nominal, like every hex here. With the Matte PLA line loaded, the Santa in `examples/ooglees-santa` gets Carbon Black, Ivory White and Sunburst Yellow at dE00 0.00 and Engine Red at 5.09. Bambu Lab spools are in the same selector: the 322 single-colour entries of the table Bambu Studio ships for its RFID spools (`resources/profiles/BBL/filament/filaments_color_codes.json`, commit 19843bf, kept in `bambu_filaments.mjs`). Most MakerWorld projects are painted with those values, so they often match exactly: the Santa's red is Bambu PLA Basic Red (#C12E1F), and on the PLA Basic line it gets Red, Black and Jade White at dE00 0.00 and Sunflower Yellow at 2.60. The spool list is kept in `localStorage`. "Copy plan as text" gives the same output as the CLI.

Releases: https://github.com/DesignMaster-Solutions/u1-palette-fit/releases (zip of the CLI, the web page and the examples; nothing to install).

CLI (Node 18 or newer):

```
node cli.mjs model.3mf spools.txt
node cli.mjs model.3mf spools.txt --json
```

Write the file the U1 can take in one job (`--out`): same geometry, every filament moved to the slot of the colour it was folded into (painted faces, part extruders and the per-filament settings), slot colours set to the chosen spools. Open it in Snapmaker Orca and slice as usual.

```
node cli.mjs model.3mf spools.txt --out model_u1.3mf
```

Checked on the real OOglees Santa below: rewritten with its 4 colours, every surface comes back unchanged (60.2, 17.1, 156.5 and 31.5 cm²); folded to 3 slots, black goes into red and the red slot reads 77.3 cm² = 60.2 + 17.1, total 265.35 cm² in and out. Limits: only Bambu Studio / OrcaSlicer project files (with `Metadata/project_settings.config`) are rewritten, plain basematerials/OpenSCAD files are refused with a message; the output is stored uncompressed (bigger than the input); the rewritten Santa (4 slots, and folded to 3) slices with rc 0 in the official Snapmaker Orca 2.4.2-alpha, each slot a separate tool and no T3 in the folded file ([evidence](docs/evidence/slice-snapmaker-orca-2.4.2.md)), but nobody has printed one on a U1 yet, so a before/after print report on the forum topic helps.

Try it with the bundled demo:

```
node cli.mjs examples/six-colour-demo.3mf examples/spools.txt
```

A real file: the OOglees Santa that Snapmaker staff tested on the forum, with the slicer's grams next to the tool's surfaces, is documented in [`examples/ooglees-santa/`](examples/ooglees-santa/README.md) (its licence forbids redistribution, so you download it there).

Tests: `node --test`.

## How it reads the 3MF

Palette comes from `filament_colour` in `Metadata/project_settings.config` (Bambu Studio, OrcaSlicer, Snapmaker Orca). Used filaments come from the `extruder` entries in `Metadata/model_settings.config`. Painted models are decoded: each `paint_color` (Bambu Studio, OrcaSlicer) or `mmu_segmentation` (PrusaSlicer) triangle attribute is walked as the libslic3r `TriangleSelector` bit tree, so a filament counts as used when it is painted on at least one face, when it prints any surface (the unpainted faces of an object that names no extruder go to filament 1, which is then used even if `model_settings.config` never lists it), and a part's own extruder counts as used while any face is left unpainted. Without `project_settings.config` we fall back to `displaycolor` in the `basematerials` of `3D/3dmodel.model` (the plain 3MF that PrusaSlicer, OpenSCAD and CAD tools export): the surface of each colour follows `pindex` on the object and `p1` on the triangle, and a base material with no face is reported unused. OpenSCAD's "color" export has no `basematerials`: it puts every colour in one `m:colorgroup`, leaves the object on `pindex` 0 (its "Default") and sets the real colour per triangle with `p1`; that group is read the same way, so the unused Default does not take a slot. It also writes the archive as ZIP64 however small, which the built-in ZIP reader now follows (checked on the two exports a U1 owner attached to [Snapmaker/OrcaSlicer#1322](https://github.com/Snapmaker/OrcaSlicer/pull/1322#issuecomment-7401349855) on 4 Dec 2026: before, both stopped at "bad ZIP central directory"; now each gives 4 colours used out of 5, the Default unused). If nothing is there we say so.

Each filament also gets the surface it prints, in mm² (cm² on screen): the area of every triangle it covers, with a painted triangle shared among its paint leaves by the tree splits (siblings share their parent evenly). Unpainted faces go to the extruder of their part or object in `model_settings.config`. It is surface, not weight: this tool never slices, so it cannot know walls, infill or layer height, and the slicer's gram estimate is the one to trust for filament usage. For a colour decision the visible surface is the number that matters, which is why the merge cost is dE00 times surface.

Merges use that surface. A pair under dE00 2 (nobody can tell them apart) folds first whatever its size; above that the cost is dE00 times the surface that changes colour, so a 2 mm detail folds before a whole body, and the plan says how many cm² are repainted. When no surface is known (a file with no mesh we can read) merges fall back to the closest pair by dE00, keeping the colour with more parts, then the lower palette index.

Buried parts. A part whose box sits inside a part of another filament listed after it in the same object gets a `!` line. Snapmaker Orca 2.4.2 gives the overlap to the later part: in the project attached to Snapmaker/OrcaSlicer#1366 (six bells, 28 white letter parts inlaid in each green body) white slices to 0.00 g as the file comes, and to 4.96 g once the body is listed first. The check uses boxes and the component's translation, so a part sitting in the cavity of a hollow body is flagged too.

Spool assignment is exact (brute force over the six nearest spools per slot) for up to four slots, greedy beyond that.

## What it does not do

- No 3D preview. You get tables, not a render.
- The web page writes the same file ("Download 4-slot 3MF", shown after Fit for Bambu Studio / OrcaSlicer projects); it runs in the browser, nothing is uploaded.
- A mesh that is in the archive is counted on its own faces: if that mesh is painted over entirely, its extruder is not kept just because another part is still bare. A part listed in `model_settings.config` whose mesh was not in the archive still counts while any face in the file is unpainted.
- dE00 is computed on the nominal hex in the file, not on the measured filament. Two PLA spools with the same hex can still print differently.
- Only `.3mf` input. STL has no colour.

## Licence

GPL-3.0. See `LICENSE`.
