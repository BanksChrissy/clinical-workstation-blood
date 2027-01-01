# Blood field build for GitHub Pages

Use Node.js 20 or newer. The pinned December 31 commit on `gh-pages` supplies the engine, fonts, reference data and browser assets. The build checks all nine inputs against `pages.sha256`. Use unmodified bytes with LF line endings.

Run these commands from the repository root. The field build needs the original input files from the pinned commit. Using a later Pages build as input fails the checksum check.

```sh
git fetch origin gh-pages
baseline="$(mktemp -d)"
git archive 5d6840ca05f211be2149f777c7830a18e5575c18 | tar -x -C "$baseline"
node field/build.cjs "$baseline"
node --test field/tests/*.cjs
```

The host transform runs before markup, CSS and JavaScript insertion. The static output in `field/dist/` contains the embedded engine and needs no package install. Publish the contents of that directory together at the root of `gh-pages`, preserving `.nojekyll`. Each new build gets a scope-specific offline cache. The worker activates only after the full shell downloads. Offline availability depends on browser support and storage.

The host renders the station's fields and action IDs as native controls. The chart renderer remains available for trends. The device icons and PDF mark use the bag in `field/src/launcher/`. To refresh the raster assets after changing its SVG, run `node field/src/launcher.cjs --render` with Inkscape and ImageMagick installed. The normal build uses the checked-in assets.

For fictional encounters only. Browser data stays on the current origin. This build does not change the native desktop application.
