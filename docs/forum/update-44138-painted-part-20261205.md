Update, 5 December: a part that is painted over entirely no longer stays in the plan just because another part in the same file is still bare.

Before, any unpainted face in the file marked every extruder named in model_settings as used. A mesh that is actually in the archive is now counted on its own faces. If every face of that mesh is painted, its own extruder is not kept. A part whose mesh is not in the archive still counts while some other face is bare, because there is nothing to read.

Tested on a two-object 3MF. Object 1, extruder 1, one bare triangle. Object 2, extruder 2, one triangle painted as filament 4 (paint_color 1C). Used filaments are 1 and 4. Before this change the same file also kept 2. The other 24 tests still pass, including the OOglees Santa record.

Repo: https://github.com/DesignMaster-Solutions/u1-palette-fit

Recorded in https://github.com/DesignMaster-Solutions/u1-palette-fit/commit/ae82705de15731773c54c5878b236ac0fa9a27a1

Posted as https://forum.snapmaker.com/t/44138/11 (post 154519).
