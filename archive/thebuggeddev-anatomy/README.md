# Inactive organ fitting archive

The simulator uses its original segmented anatomy. Nothing here is needed to run it.

The snapshot preserves the working tree before the fitted organs were disconnected, including uncommitted edits. Paths mirror the project root. Code, tests and HTML carry a .disabled extension to prevent discovery or execution. The detail binaries contain the fitted surfaces and their embedded textures. The generated pancreas alternative is preserved too.

The sources folder contains the seven input GLBs from [thebuggeddev/anatomy](https://github.com/thebuggeddev/anatomy). See snapshot/src/body/data/LICENSE.md for attribution and permissions. No general redistribution license is assumed.

For restoration on a separate branch, remove the .disabled suffix while copying files back. Merge BodyScene.tsx, material-check.html, placement.test.ts and LICENSE.md selectively to retain later work. The GLBs are inputs to decode-organ.mjs. The fitted binaries can be reused directly.
