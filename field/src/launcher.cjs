'use strict';

const fs = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, 'launcher');
const icons = [
  ['blood-64.png', 64],
  ['apple-touch-icon.png', 180],
  ['blood-192.png', 192],
  ['blood-512.png', 512],
];

module.exports = function applyLauncher(files) {
  for (const [name] of [['icon.svg'], ...icons]) {
    files.set(name, fs.readFileSync(path.join(dir, name)));
  }
};

// To refresh the checked-in PNGs after editing icon.svg, run
// node src/launcher.cjs --render with Inkscape and ImageMagick installed.
// Normal app builds use only Node and the assets above.
if (require.main === module && process.argv[2] === '--render') {
  const { execFileSync } = require('node:child_process');
  const source = fs.readFileSync(path.join(dir, 'icon.svg'), 'utf8');
  for (const [name, size] of icons) {
    let svg = source;
    // The favicon must hold up at tab size. The maskable 512px artwork
    // must fit, tube included, in a centered circle 80% of the icon width.
    if (size === 64) svg = svg.replace(/stroke-width="2\.[45]"/g, 'stroke-width="3"');
    if (size === 512) svg = svg.replace('translate(35 7.5)', 'translate(39.3 17.5) scale(.83)');
    const width = Math.min(2048, Math.max(1024, size * 8));
    const png = execFileSync('inkscape', [
      '--pipe', '--export-width=' + width, '--export-type=png', '--export-filename=-',
    ], { input: svg, maxBuffer: 24 * 1024 * 1024 });
    const output = execFileSync('magick', [
      'png:-', '-resize', size + 'x' + size, '-depth', '8', '-strip',
      '-define', 'png:exclude-chunk=date,time', 'PNG24:-',
    ], { input: png });
    fs.writeFileSync(path.join(dir, name), output);
  }
}
