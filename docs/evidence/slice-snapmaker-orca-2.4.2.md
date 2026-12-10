# Rewritten 3MF sliced in Snapmaker Orca 2.4.2-alpha (10 Dec 2026)

Question: does the file `--out` (and the web page's "Download 4-slot 3MF") write open and slice in the slicer a U1 owner uses?

Slicer: the official `Snapmaker_Orca_Linux_ubuntu_2404_V2.4.2-alpha.AppImage` from github.com/Snapmaker/OrcaSlicer/releases, extracted, run headless in WSL Ubuntu 24.04 under `xvfb-run`:

```
squashfs-root/AppRun --allow-newer-file --slice 0 --outputdir out <file>.3mf
```

Input: `examples/ooglees-santa/santa.3mf` (4 colours, 3 painted on faces) with `examples/ooglees-santa/zoe-shelf.txt`.

| file | how it was made | sha256 (first 12) | rc | result.json | tools in G-code | filament used [mm] | filament changes |
|---|---|---|---|---|---|---|---|
| `santa_u1.3mf` | `node cli.mjs santa.3mf zoe-shelf.txt --out santa_u1.3mf` | 12a2996ca110 | 0 | Success, 97,888 triangles | T0 56, T1 33, T2 104, T3 74 | 3618.10, 1676.59, 8291.36, 2660.00 | 263 |
| `santa_u1_3slots.3mf` | `fit(bytes, spools, 3)` + `remap3mf` (black folded into red) | 165afe3cb09a | 0 | Success | T0 68, T1 93, T2 85 (no T3) | 4852.33, 7891.54, 2548.77 | 242 |

`extruder_colour` in the G-code header is the spool plan: `#FF0000;#000000;#FFFFFF;#FFFF00` for 4 slots and `#FF0000;#FFFFFF;#FFFF00` for 3. In the folded file the black faces print with the red tool and the fourth tool never appears.

Not shown here: a print on a U1 (nobody has printed a rewritten file yet), and `examples/six-colour-demo.3mf`, the synthetic file built for the tests, which makes this slicer segfault at start-up even unmodified, so it says nothing about the rewrite.
