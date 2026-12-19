import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { deltaE00, hexToLab, parse3mf, parseSpools, reduceTo, assign, paintStates, planText, fit, NO_MATCH, remapPaint, remap3mf } from '../palette_fit.mjs';

const HERE = new URL('.', import.meta.url).pathname;

// --- tiny ZIP writer (deflate, with CRC32) so the fixture is a real archive other tools can open
function crc32(b) {
  let c = ~0;
  for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); }
  return ~c >>> 0;
}
export function makeZip(files) {
  const enc = new TextEncoder(), local = [], central = [];
  let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = enc.encode(name), raw = enc.encode(text), z = deflateRawSync(raw), crc = crc32(raw);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(8, 8, true);
    h.setUint32(14, crc, true); h.setUint32(18, z.length, true); h.setUint32(22, raw.length, true); h.setUint16(26, n.length, true);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(10, 8, true);
    c.setUint32(16, crc, true); c.setUint32(20, z.length, true); c.setUint32(24, raw.length, true); c.setUint16(28, n.length, true);
    c.setUint32(42, off, true);
    local.push(new Uint8Array(h.buffer), n, z); central.push(new Uint8Array(c.buffer), n);
    off += 30 + n.length + z.length;
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, local.length / 3, true); e.setUint16(10, local.length / 3, true);
  e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
  return Buffer.concat([...local, ...central, new Uint8Array(e.buffer)]);
}

const SIX = ['#FF0000', '#FA0505', '#00FF00', '#0000FF', '#FFFFFF', '#000000'];
const demo3mf = () => makeZip(demoFiles());
const demoFiles = () => ({
  '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/><Default Extension="config" ContentType="text/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>',
  '_rels/.rels': '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>',
  '3D/3dmodel.model': '<?xml version="1.0"?><model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><object id="1" type="model"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="10" y="0" z="0"/><vertex x="0" y="10" z="0"/><vertex x="0" y="0" z="10"/></vertices><triangles><triangle v1="0" v2="2" v3="1"/><triangle v1="0" v2="1" v3="3"/><triangle v1="0" v2="3" v3="2"/><triangle v1="1" v2="2" v3="3"/></triangles></mesh></object></resources><build><item objectid="1"/></build></model>',
  'Metadata/project_settings.config': JSON.stringify({ filament_colour: SIX, filament_type: SIX.map(() => 'PLA') }),
  'Metadata/model_settings.config': '<?xml version="1.0"?><config><object id="1"><metadata key="name" value="demo"/><metadata key="extruder" value="1"/>'
    + [1, 2, 3, 5, 6].map((e, i) => `<part id="${i + 1}" subtype="normal_part"><metadata key="name" value="part ${e}"/><metadata key="extruder" value="${e}"/></part>`).join('')
    + '</object></config>',
});
const SPOOLS = `Bambu PLA Basic Red,#FF0000
Sunlu Lime,#10F010
eSUN Snow White,#FAFAFA
Polymaker Jet Black,#101010
Sky Blue,#3080FF
Yellow,#FFE000
#808080
`;

test('deltaE00 matches Sharma 2005 pairs', () => {
  const pairs = [
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, 0, 0], [50, -1, 2], 2.3669],
    [[50, 2.5, 0], [73, 25, -18], 27.1492],
    [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
  ];
  for (const [p, q, want] of pairs) {
    const lab = ([L, a, b]) => ({ L, a, b });
    assert.ok(Math.abs(deltaE00(lab(p), lab(q)) - want) < 1e-4, `${p} vs ${q}: ${deltaE00(lab(p), lab(q))} != ${want}`);
  }
});

test('hexToLab white and red', () => {
  assert.ok(Math.abs(hexToLab('#FFFFFF').L - 100) < 0.01);
  const red = hexToLab('#FF0000');
  assert.ok(Math.abs(red.L - 53.23) < 0.05 && Math.abs(red.a - 80.11) < 0.05 && Math.abs(red.b - 67.22) < 0.05, JSON.stringify(red));
});

test('synthetic 3MF: parse, reduce, assign', async () => {
  const bytes = demo3mf();
  writeFileSync(`${HERE}../examples/six-colour-demo.3mf`, bytes); // keeps the CLI demo in sync with the test
  writeFileSync(`${HERE}../examples/spools.txt`, SPOOLS);
  const { palette, painted } = await parse3mf(bytes);
  assert.equal(painted, false);
  assert.equal(palette.length, 6);
  const used = palette.filter(c => c.used);
  assert.deepEqual(used.map(c => c.index), [1, 2, 3, 5, 6]);

  const { kept, merges } = reduceTo(used, 4);
  assert.equal(kept.length, 4);
  assert.equal(merges.length, 1);
  assert.deepEqual([merges[0].into.hex, merges[0].from.hex], ['#FF0000', '#FA0505']);
  assert.ok(merges[0].deltaE < 2 && merges[0].label === 'hard to see');

  const spools = parseSpools(SPOOLS);
  assert.equal(spools.length, 7);
  assert.equal(spools[6].name, '#808080');
  const plan = assign(kept, spools);
  assert.equal(plan.length, 4);
  assert.equal(new Set(plan.map(p => p.spool.name)).size, 4);
  assert.deepEqual(plan.map(p => p.slot), ['T1', 'T2', 'T3', 'T4']);
  assert.equal(plan[0].spool.name, 'Bambu PLA Basic Red');
  assert.equal(plan[0].deltaE, 0);
});

test('spoolman JSON export', () => {
  const s = parseSpools(JSON.stringify([{ id: 1, filament: { name: 'PLA Basic Red', color_hex: 'ff0000', vendor: { name: 'Bambu' } } },
    { id: 2, filament: { name: 'Clear', color_hex: 'ffffff80', vendor: null } }]));
  assert.deepEqual(s, [{ name: 'Bambu PLA Basic Red', hex: '#FF0000' }, { name: 'Clear', hex: '#FFFFFF' }]);
  assert.throws(() => parseSpools('Red,#FF00'), /line 1/);
});

test('real coaster.3mf without project_settings does not throw', async () => {
  const bytes = readFileSync(`${HERE}../examples/coaster.3mf`);
  const r = await parse3mf(bytes);
  assert.ok(r.palette.length >= 1 || r.source === 'none', JSON.stringify(r));
});

// --- paint_color: mirror of libslic3r TriangleSelector::serialize (bits LSB first, 4 per hex digit, string written last nibble first)
// tree: number = leaf state; [special, child0, child1, ...] = split triangle (children serialized in reverse, like the slicer)
function encodePaint(tree) {
  const bits = [];
  const push = (v, n) => { for (let b = 0; b < n; b++) bits.push((v >> b) & 1); };
  const walk = (t) => {
    if (typeof t === 'number') {
      push(0, 2);
      if (t >= 3) { push(3, 2); if (t <= 17) push(t - 3, 4); else { push(15, 4); push(t - 18, 4); } } else push(t, 2);
      return;
    }
    const [special, ...kids] = t;
    push(kids.length - 1, 2); push(special, 2);
    for (let i = kids.length - 1; i >= 0; i--) walk(kids[i]);
  };
  walk(tree);
  while (bits.length % 4) bits.push(0);
  let s = '';
  for (let i = 0; i < bits.length; i += 4) s = (bits[i] | bits[i + 1] << 1 | bits[i + 2] << 2 | bits[i + 3] << 3).toString(16).toUpperCase() + s;
  return s;
}

test('paintStates: hand-derived vectors from the serializer', () => {
  assert.deepEqual(paintStates('8'), [2]); // leaf, state 2: bits 00 01 -> nibble 8
  assert.deepEqual(paintStates('2C'), [5]); // leaf, escape 11 + nibble 2 (5-3): bits 0011 0100 -> C then 2
  assert.deepEqual(paintStates('1C'), [4]);
  assert.deepEqual(paintStates('409'), [0, 1]); // one split, special side 2, children written in reverse: 1 then 0
  assert.throws(() => paintStates(''), /truncated/);
  assert.throws(() => paintStates('G'), /bad digit/);
});

test('paintStates: round trip through the mirror encoder (escape nibbles and three-way split)', () => {
  assert.equal(encodePaint(2), '8');
  assert.equal(encodePaint(5), '2C');
  assert.equal(encodePaint([2, 1, 0]), '409');
  for (const tree of [0, 1, 3, 17, 18, 20, [1, 4, 0], [3, 7, 18, 2, 16], [0, [1, 5, 6], 0, [2, 1, 19]]])
    assert.deepEqual(paintStates(encodePaint(tree)), leaves(tree), JSON.stringify(tree));
  function leaves(t) { return typeof t === 'number' ? [t] : t.slice(1).reverse().flatMap(leaves); } // slicer writes children in reverse
});

const paintedDemo = (paints) => {
  const files = demoFiles();
  let i = 0;
  files['3D/3dmodel.model'] = files['3D/3dmodel.model'].replace(/<triangle /g, () => { const p = paints[i++]; return p ? `<triangle paint_color="${p}" ` : '<triangle '; });
  return makeZip(files);
};

test('painted 3MF: a filament painted on a face is used even with no part on it', async () => {
  const { palette, painted } = await parse3mf(paintedDemo(['8', '1C'])); // filaments 2 and 4 on two of four faces
  assert.equal(painted, true);
  assert.deepEqual(palette.filter((c) => c.painted).map((c) => c.index), [2, 4]);
  assert.deepEqual(palette.filter((c) => c.used).map((c) => c.index), [1, 2, 3, 4, 5, 6]); // 4 joins the parts' extruders
});

test('painted 3MF: a part painted over entirely does not stay used because another part is bare', async () => {
  const files = demoFiles();
  files['Metadata/model_settings.config'] = '<?xml version="1.0"?><config>'
    + '<object id="1"><metadata key="extruder" value="1"/></object>'
    + '<object id="2"><metadata key="extruder" value="2"/></object></config>';
  const mesh = '<mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="10" y="0" z="0"/><vertex x="0" y="10" z="0"/></vertices><triangles>';
  files['3D/3dmodel.model'] = '<?xml version="1.0"?><model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources>'
    + `<object id="1" type="model">${mesh}<triangle v1="0" v2="2" v3="1"/></triangles></mesh></object>`
    + `<object id="2" type="model">${mesh}<triangle paint_color="1C" v1="0" v2="2" v3="1"/></triangles></mesh></object>`
    + '</resources><build><item objectid="1"/><item objectid="2"/></build></model>';
  const { palette } = await parse3mf(makeZip(files));
  assert.deepEqual(palette.filter((c) => c.used).map((c) => c.index), [1, 4]); // bare part keeps 1; painted part is filament 4, not its own extruder 2
});

test('painted 3MF: when every face is painted, only the painted filaments are used', async () => {
  const bytes = paintedDemo(['8', '1C', '8', encodePaint([2, 4, 2])]);
  writeFileSync(`${HERE}../examples/painted-demo.3mf`, bytes); // CLI demo of a fully painted model
  const { palette } = await parse3mf(bytes);
  assert.deepEqual(palette.filter((c) => c.used).map((c) => c.index), [2, 4]);
});

// --- surface area per filament: tetrahedron faces are 50, 50, 50 and 86.60 mm² (vertices in demoFiles)
test('painted 3MF: area per filament follows the faces, split leaves share the face evenly', async () => {
  const { palette } = await parse3mf(paintedDemo([encodePaint(1), encodePaint(2), encodePaint([0, 5, 6]), encodePaint([0, 5, [0, 5, [0, 5, 3]]])]));
  const area = Object.fromEntries(palette.map((c) => [c.index, +c.area.toFixed(2)]));
  assert.deepEqual(area, { 1: 50, 2: 50, 3: 10.83, 4: 0, 5: 100.78, 6: 25 });
});

test('reduce: a pair nobody can tell apart folds first whatever its size', async () => {
  const { palette } = await parse3mf(paintedDemo([encodePaint(1), encodePaint(2), encodePaint([0, 5, 6]), encodePaint([0, 5, [0, 5, [0, 5, 3]]])]));
  const { merges } = reduceTo(palette.filter((c) => c.used), 4);
  assert.equal(merges.length, 1);
  assert.deepEqual([merges[0].from.index, merges[0].into.index], [2, 1]); // the two reds, dE00 1.05, not the 10.8 mm² green
  assert.equal(+merges[0].area.toFixed(2), 50);
});

test('reduce: above dE00 2 the colour on the smallest surface is the one repainted', async () => {
  const { palette } = await parse3mf(paintedDemo([encodePaint(1), encodePaint(4), encodePaint([0, 5, 6]), encodePaint([0, 5, [0, 5, [0, 5, 3]]])]));
  const used = palette.filter((c) => c.used); // red 50, blue 50, green 10.83, white 100.83, black 25 mm²
  const weighted = reduceTo(used, 4);
  assert.equal(weighted.merges[0].from.index, 3);
  assert.equal(+weighted.merges[0].area.toFixed(2), 10.83);
  const byDeltaOnly = reduceTo(used.map(({ area, ...c }) => c), 4); // no areas known: closest pair by dE00 alone
  assert.notEqual(byDeltaOnly.merges[0].from.index, 3);
  assert.equal(byDeltaOnly.merges[0].area, undefined);
});

// --- Zoe_M (Snapmaker staff) on topic 44138, 09/11/2026: a Santa whose unpainted faces print in filament 1 showed "no  60.2 cm²",
// and the white of the model, with no white spool on her shelf, was sent to the red spool at dE00 45.81
test('a filament that prints the unpainted faces is used even when model_settings never names it', async () => {
  const files = demoFiles();
  files['Metadata/model_settings.config'] = '<?xml version="1.0"?><config><object id="1"><metadata key="name" value="santa"/><part id="7" subtype="normal_part"><metadata key="extruder" value="2"/></part></object></config>';
  files['3D/3dmodel.model'] = files['3D/3dmodel.model'].replace('<triangle ', '<triangle paint_color="8" '); // one face painted 2, three faces left to the default extruder 1
  const { palette } = await parse3mf(makeZip(files));
  assert.ok(palette[0].area > 0);
  assert.equal(palette[0].used, true);
  assert.deepEqual(palette.filter((c) => c.used).map((c) => c.index), [1, 2]);
});

test('assign: nothing within dE00 25 means "no spool in reach", not a far spool, and the colour takes no spool from the others', () => {
  const spools = parseSpools('Snapmaker red,#FF0000\nSnapmaker black,#000000\nSnapmaker yellow,#FFFF00\nSnapmaker green,#008000');
  const plan = assign(['#C12E1F', '#000000', '#FFFFFF', '#F0BE02'].map((hex) => ({ hex })), spools);
  assert.deepEqual(plan.map((p) => p.spool?.hex ?? null), ['#FF0000', '#000000', null, '#FFFF00']);
  assert.equal(plan[2].label, 'no spool in reach');
  assert.equal(plan[2].nearest.hex, '#FFFF00');
  assert.ok(plan[2].deltaE > NO_MATCH && plan[2].deltaE < 31);
  assert.equal(plan[0].label, 'clearly different'); // 11.89: still shown, the owner decides
  assert.match(planText({ palette: [{ index: 1, hex: '#FFFFFF', used: true }], source: 'test', merges: [], plan }), /no spool within dE00 25 .*nearest Snapmaker yellow #FFFF00/);
  assert.throws(() => assign([{ hex: '#FFFFFF' }], []), /spool/);
});

// --- real file: OOglees Santa Claus (Snapmaker Space 47460), the model Zoe_M (Snapmaker staff) tested on topic 44138. Its licence
// forbids redistribution, so the 3MF is downloaded by hand (examples/ooglees-santa/README.md) and this test skips without it.
const SANTA = `${HERE}../examples/ooglees-santa/`;
test('real OOglees Santa: palette, printed surfaces and slot plan match the committed record', { skip: !existsSync(`${SANTA}santa.3mf`) && 'examples/ooglees-santa/santa.3mf not downloaded' }, async () => {
  const want = JSON.parse(readFileSync(`${SANTA}expected.json`, 'utf8'));
  const got = await fit(readFileSync(`${SANTA}santa.3mf`), readFileSync(`${SANTA}zoe-shelf.txt`, 'utf8'));
  assert.equal(got.source, 'project_settings');
  assert.deepEqual(got.palette.map((c) => ({ hex: c.hex, used: c.used, cm2: Math.round(c.area / 100) })), want.palette);
  assert.deepEqual(got.plan.map((p) => ({ slot: p.slot, spool: p.spool?.hex ?? null, dE00: Math.round(p.deltaE * 10) / 10, label: p.label })), want.plan);
  assert.equal(got.merges.length, 0); // four colours, four slots: nothing to fold
});

// --- Snapmaker's own filament lines as one-click spools (Zoe_M, topic 44138: "the hex colour code is on our official stores")
const { LINES, spoolLines } = await import('../snapmaker_filaments.mjs');

test('Snapmaker presets: every line is valid, unique by name and reads back through parseSpools', () => {
  assert.equal(LINES['SnapSpeed PLA'].length, 30); // the 30 swatches of the store's colour selector
  assert.ok(LINES['SnapSpeed PLA'].some(([n, hex]) => n === 'Pearl White' && hex === '#E2DEDB')); // the swatch in her screenshot
  for (const [line, colours] of Object.entries(LINES)) {
    assert.equal(new Set(colours.map(([n]) => n)).size, colours.length, `${line}: a colour name twice`);
    for (const [n, hex] of colours) assert.match(hex, /^#[0-9A-F]{6}$/, `${line} ${n}`);
    assert.deepEqual(parseSpools(spoolLines(line)).map((s) => s.hex), colours.map(([, hex]) => hex), line);
  }
  assert.equal(spoolLines('Matte PLA', 'Sunburst Yellow'), 'Snapmaker Matte PLA Sunburst Yellow,#F0BE02');
});

test('the Santa palette on the Snapmaker Matte PLA line: black, white and yellow are that line exactly, red is Engine Red', () => {
  const plan = assign(['#C12E1F', '#000000', '#FFFFFF', '#F0BE02'].map((hex) => ({ hex })), parseSpools(spoolLines('Matte PLA')));
  assert.deepEqual(plan.map((p) => p.spool.name.replace('Snapmaker Matte PLA ', '')), ['Engine Red', 'Carbon Black', 'Ivory White', 'Sunburst Yellow']);
  assert.deepEqual(plan.map((p) => +p.deltaE.toFixed(2)), [5.09, 0, 0, 0]);
});

// Snapmaker/OrcaSlicer#1279 (2026-11-27): marketplace platypus, in-app remap goes gray.
// These four hexes are what project_settings of that 3MF holds. The mesh stays with the reporter.
test('platypus palette from OrcaSlicer#1279 on Matte PLA: cream, tan, exact black, light grey', () => {
  const plan = assign(['#DECDAF', '#C5A177', '#000000', '#DAD9DB'].map((hex) => ({ hex })), parseSpools(spoolLines('Matte PLA')));
  assert.deepEqual(plan.map((p) => p.spool.name.replace('Snapmaker Matte PLA ', '')), ['Butter Cream', 'Latte Brown', 'Carbon Black', 'Ivory White']);
  assert.deepEqual(plan.map((p) => +p.deltaE.toFixed(2)), [9.84, 10.66, 0, 8.11]);
});

// Core-spec 3MF (PrusaSlicer, OpenSCAD, Fusion): colour per object (pid/pindex) and per triangle (pid/p1) into basematerials.
// Shape found in public files on 2026-11-10: three single-colour objects, and one object with three colours by triangle.
test('basematerials 3MF: surface follows pindex of the object and p1 of the triangle; a base with no face is unused', async () => {
  const tri = (extra = '') => `<mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="10" y="0" z="0"/><vertex x="0" y="10" z="0"/></vertices><triangles><triangle v1="0" v2="1" v3="2"${extra}/></triangles></mesh>`;
  const model = `<model><resources><basematerials id="1"><base name="a" displaycolor="#505050FF"/><base name="b" displaycolor="#8B0000FF"/><base name="c" displaycolor="#FF8C00FF"/><base name="d" displaycolor="#00FF00FF"/></basematerials>`
    + `<object id="2" type="model" pid="1" pindex="1">${tri()}</object>`
    + `<object id="3" type="model">${tri(' pid="1" p1="2"')}</object>`
    + `<object id="4" type="model">${tri()}</object></resources></model>`;
  const r = await parse3mf(makeZip({ '3D/3dmodel.model': model }));
  assert.equal(r.source, 'basematerials');
  assert.deepEqual(r.palette.map((c) => c.area), [50, 50, 50, 0]);
  assert.deepEqual(r.palette.map((c) => c.used), [true, true, true, false]);
});

test('CLI: a file that is not a 3MF says so in one line and exits 1 (a Git LFS pointer saved as .3mf did a stack trace)', async () => {
  const { spawnSync } = await import('node:child_process');
  const bad = `${HERE}not-a-3mf.tmp`;
  writeFileSync(bad, 'version https://git-lfs.github.com/spec/v1\n');
  const p = spawnSync(process.execPath, [`${HERE}../cli.mjs`, bad, `${HERE}../examples/spools.txt`], { encoding: 'utf8' });
  (await import('node:fs')).rmSync(bad);
  assert.equal(p.status, 1);
  assert.match(p.stderr, /^.*not a ZIP file.*\n$/);
});

test('assign: when the only spool in reach goes to another colour, the loser gets "no spool left in reach", never a spool beyond dE00 25 (palette of the MasterYoda.3mf in Snapmaker/OrcaSlicer#926 on examples/spools.txt gave T1 Sunlu Lime at 28.29)', () => {
  const yoda = ['#768D48', '#AE9F7D', '#FF8000', '#080A0D'].map((hex) => ({ hex }));
  const plan = assign(yoda, parseSpools(readFileSync(`${HERE}../examples/spools.txt`, 'utf8')));
  for (const p of plan) if (p.spool) assert.ok(p.deltaE <= NO_MATCH, `${p.slot} got ${p.spool.name} at ${p.deltaE.toFixed(2)}`);
  const grey = plan.filter((p) => p.spool?.hex === '#808080'), left = plan.filter((p) => !p.spool);
  assert.equal(grey.length, 1);
  assert.equal(left.length, 1);
  assert.equal(left[0].taken, true);
  assert.equal(left[0].nearest.hex, '#808080');
  assert.match(planText({ palette: [{ index: 1, hex: '#768D48', used: true }], source: 'test', merges: [], plan }), /already in T[12]/);
});

// --- Bambu Lab's own filament lines, from the colour table Bambu Studio ships (filaments_color_codes.json, commit 19843bf)
const bambu = await import('../bambu_filaments.mjs');

test('Bambu Lab presets: every line is valid, unique by name and reads back through parseSpools', () => {
  assert.equal(Object.values(bambu.LINES).flat().length, 322); // the single-colour entries of the table
  assert.ok(bambu.LINES['PLA Basic'].some(([n, hex]) => n === 'Jade White' && hex === '#FFFFFF'));
  for (const [line, colours] of Object.entries(bambu.LINES)) {
    assert.equal(new Set(colours.map(([n]) => n)).size, colours.length, `${line}: a colour name twice`);
    for (const [n, hex] of colours) assert.match(hex, /^#[0-9A-F]{6}$/, `${line} ${n}`);
    assert.ok(!`${line}${colours.map(([n]) => n).join('')}`.includes('|'), `${line}: "|" splits the page selector`);
    assert.deepEqual(parseSpools(bambu.spoolLines(line)).map((s) => s.hex), colours.map(([, hex]) => hex), line);
  }
  assert.equal(bambu.spoolLines('PLA Basic', 'Red'), 'Bambu Lab PLA Basic Red,#C12E1F');
});

test('the Santa palette on Bambu Lab PLA Basic: its red is that line\'s Red exactly, as are black and white', () => {
  const plan = assign(['#C12E1F', '#000000', '#FFFFFF', '#F0BE02'].map((hex) => ({ hex })), parseSpools(bambu.spoolLines('PLA Basic')));
  assert.deepEqual(plan.map((p) => p.spool.name.replace('Bambu Lab PLA Basic ', '')), ['Red', 'Black', 'Jade White', 'Sunflower Yellow']);
  assert.deepEqual(plan.map((p) => +p.deltaE.toFixed(2)), [0, 0, 0, 2.6]);
});

// lib3mf (so every OpenSCAD 3MF) writes ZIP64 even for a 1.5 MB model: sizes and offsets saturated at 0xffffffff in the
// central directory, the real values in the extra field id 1, and a ZIP64 end record found through its locator.
function makeZip64(files) {
  const enc = new TextEncoder(), local = [], central = [], M = 0xffffffff;
  let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = enc.encode(name), raw = enc.encode(text), z = deflateRawSync(raw), crc = crc32(raw);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 45, true); h.setUint16(8, 8, true);
    h.setUint32(14, crc, true); h.setUint32(18, z.length, true); h.setUint32(22, raw.length, true); h.setUint16(26, n.length, true);
    const c = new DataView(new ArrayBuffer(46 + 28));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 45, true); c.setUint16(6, 45, true); c.setUint16(10, 8, true);
    c.setUint32(16, crc, true); c.setUint32(20, M, true); c.setUint32(24, M, true); c.setUint16(28, n.length, true);
    c.setUint16(30, 28, true); c.setUint32(42, M, true);
    const x = new DataView(c.buffer, 46); // extra goes after the name: built here, spliced below
    x.setUint16(0, 1, true); x.setUint16(2, 24, true);
    x.setBigUint64(4, BigInt(raw.length), true); x.setBigUint64(12, BigInt(z.length), true); x.setBigUint64(20, BigInt(off), true);
    local.push(new Uint8Array(h.buffer), n, z);
    central.push(new Uint8Array(c.buffer, 0, 46), n, new Uint8Array(c.buffer, 46));
    off += 30 + n.length + z.length;
  }
  const count = local.length / 3, cdSize = central.reduce((s, p) => s + p.length, 0);
  const z64 = new DataView(new ArrayBuffer(56));
  z64.setUint32(0, 0x06064b50, true); z64.setBigUint64(4, 44n, true); z64.setUint16(12, 45, true); z64.setUint16(14, 45, true);
  z64.setBigUint64(24, BigInt(count), true); z64.setBigUint64(32, BigInt(count), true);
  z64.setBigUint64(40, BigInt(cdSize), true); z64.setBigUint64(48, BigInt(off), true);
  const loc = new DataView(new ArrayBuffer(20));
  loc.setUint32(0, 0x07064b50, true); loc.setBigUint64(8, BigInt(off + cdSize), true); loc.setUint32(16, 1, true);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, count, true); e.setUint16(10, count, true);
  e.setUint32(12, cdSize, true); e.setUint32(16, M, true);
  return Buffer.concat([...local, ...central, new Uint8Array(z64.buffer), new Uint8Array(loc.buffer), new Uint8Array(e.buffer)]);
}

// Shape of the two exports microenh attached to Snapmaker/OrcaSlicer#1322 on 2026-12-04 (OpenSCAD, "color" material type):
// ZIP64, one m:colorgroup with every colour, object pindex 0 ("Default", unused) and the real colour per triangle in p1.
test('OpenSCAD colorgroup 3MF in ZIP64: colours come from the colorgroup, p1 picks them per triangle, unused Default stays out', async () => {
  const tris = (p1s) => `<mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="10" y="0" z="0"/><vertex x="0" y="10" z="0"/></vertices><triangles>${p1s.map((p) => `<triangle v1="0" v2="1" v3="2" p1="${p}"/>`).join('')}</triangles></mesh>`;
  const model = `<model xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02"><resources><m:colorgroup id="1"><m:color color="#F9D72CFF"/><m:color color="#FFFFFFFF"/><m:color color="#00AE42FF"/></m:colorgroup>`
    + `<object id="2" type="model" pid="1" pindex="0">${tris([1, 1, 2])}</object></resources></model>`;
  for (const zip of [makeZip, makeZip64]) {
    const r = await parse3mf(zip({ '3D/3dmodel.model': model }));
    assert.equal(r.source, 'colorgroup');
    assert.deepEqual(r.palette.map((c) => c.hex), ['#F9D72C', '#FFFFFF', '#00AE42']);
    assert.deepEqual(r.palette.map((c) => c.area), [0, 100, 50]);
    assert.deepEqual(r.palette.map((c) => c.used), [false, true, true]);
  }
});

// --- writing the 4-slot 3MF (R1088): a file with more colours than slots comes back as a file the U1 can take in one job
test('remapPaint: identity keeps every painted string, a map rewrites only the leaves', () => {
  for (const h of ['8', '1C', '1C89', '0C', '4']) assert.equal(remapPaint(h, (s) => s), h);
  assert.deepEqual(paintStates(remapPaint('1C89', (s) => (s === 2 ? 1 : s))), paintStates('1C89').map((s) => (s === 2 ? 1 : s)));
  const big = remapPaint('8', () => 20); // escape twice (state >= 18) and back
  assert.deepEqual(paintStates(big), [20]);
  assert.equal(remapPaint(big, () => 2), '8');
  assert.deepEqual(paintStates(remapPaint('8', () => 7)), [7]); // single escape (3..17)
});

test('remap3mf: six colours fold to four filaments, colours become the spools, surface is kept', async () => {
  const bytes = readFileSync(`${HERE}../examples/six-colour-demo.3mf`);
  const spools = readFileSync(`${HERE}../examples/spools.txt`, 'utf8');
  const r = await fit(bytes, spools);
  const out = await parse3mf(await remap3mf(bytes, r));
  assert.equal(out.palette.length, r.plan.length);
  assert.ok(out.palette.length <= 4);
  assert.deepEqual(out.palette.map((c) => c.hex), r.plan.map((p) => (p.spool?.hex ?? p.modelHex).toUpperCase()));
  const sum = (p) => p.reduce((s, c) => s + c.area, 0);
  assert.ok(Math.abs(sum(out.palette) - sum(r.palette)) < 1e-6);
  const again = await fit(await remap3mf(bytes, r), spools);
  assert.equal(again.merges.length, 0); // it already fits
});

test('remap3mf: painted faces move to the slot of their colour', async () => {
  const bytes = readFileSync(`${HERE}../examples/painted-demo.3mf`);
  const r = await fit(bytes, readFileSync(`${HERE}../examples/spools.txt`, 'utf8'));
  const w = await remap3mf(bytes, r);
  const out = await parse3mf(w);
  assert.equal(out.palette.length, 2);
  assert.ok(Math.abs(out.palette[0].area - r.palette[1].area) < 1e-6); // filament 2 -> T1
  assert.ok(Math.abs(out.palette[1].area - r.palette[3].area) < 1e-6); // filament 4 -> T2
  assert.ok(out.palette.every((c) => c.painted));
});

test('remap3mf refuses a file it cannot rewrite instead of writing a broken one', async () => {
  await assert.rejects(remap3mf(new Uint8Array(), { source: 'basematerials', palette: [], plan: [], merges: [] }), /project_settings/);
});

// Snapmaker/OrcaSlicer#1366: white letters modelled inside a green body that comes later in the part list.
// Sliced in Snapmaker Orca 2.4.2: white 0.00 g; with the body listed first, 4.96 g.
const box = (id, [x0, y0, z0], [x1, y1, z1]) => {
  const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
  const t = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  return `<object id="${id}" type="model"><mesh><vertices>${v.map(([x, y, z]) => `<vertex x="${x}" y="${y}" z="${z}"/>`).join('')}</vertices><triangles>${t.map(([a, b, c]) => `<triangle v1="${a}" v2="${b}" v3="${c}"/>`).join('')}</triangles></mesh></object>`;
};
const inlay = (bodyFirst) => {
  const comps = [['1', 'letter'], ['2', 'body']];
  if (bodyFirst) comps.reverse();
  return makeZip({
    '3D/3dmodel.model': `<model><resources><object id="9" type="model"><components>${comps.map(([id]) => `<component p:path="/3D/Objects/o.model" objectid="${id}" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>`).join('')}</components></object></resources><build><item objectid="9"/></build></model>`,
    '3D/Objects/o.model': `<model><resources>${box(1, [-5, -5, 1.5], [5, 5, 2.3])}${box(2, [-30, -40, -2.3], [30, 40, 2.3])}</resources></model>`,
    'Metadata/model_settings.config': `<config><object id="9"><metadata key="extruder" value="0"/>${comps.map(([id]) => `<part id="${id}" subtype="normal_part"><metadata key="extruder" value="${id === '1' ? 2 : 4}"/></part>`).join('')}</object></config>`,
    'Metadata/project_settings.config': JSON.stringify({ filament_colour: ['#1A1A1A', '#FFFFFF', '#FFFF00', '#00FF00'] }),
  });
};

test('a part inside a later part of another filament is reported as buried (#1366); body listed first is not', async () => {
  const r = await fit(inlay(false), 'w,#FFFFFF\ng,#00FF00');
  assert.deepEqual(r.buried, [{ index: 2, parts: 1, of: 1, under: [4] }]);
  assert.match(planText(r), /#FFFFFF: 1 of 1 part sits inside a #00FF00 part listed after it/);
  const ok = await fit(inlay(true), 'w,#FFFFFF\ng,#00FF00');
  assert.deepEqual(ok.buried, []);
});
