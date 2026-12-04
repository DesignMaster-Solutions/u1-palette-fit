// Minimal ZIP reader: central directory listing plus inflate (deflate-raw) or stored entries. No dependencies.
// ZIP64 records are read (lib3mf, hence OpenSCAD, writes every 3MF as ZIP64 even when tiny). shortcut: no CRC check.
const u64 = (b, o) => u32(b, o) + u32(b, o + 4) * 0x100000000;
const MAX32 = 0xffffffff;
const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) + b[o + 3] * 0x1000000;

async function inflateRaw(bytes) {
  if (typeof DecompressionStream === 'function') {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  const { inflateRawSync } = await import('node:zlib');
  return new Uint8Array(inflateRawSync(bytes));
}

/** Returns Map<name, {name, method, read()}>; read() resolves to the entry bytes. */
export function listZip(bytes) {
  let eocd = bytes.length - 22;
  while (eocd >= 0 && u32(bytes, eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error('not a ZIP file');
  let count = u16(bytes, eocd + 10);
  let p = u32(bytes, eocd + 16);
  if (p === MAX32 || count === 0xffff) { // ZIP64: the locator sits right before the EOCD and points at the ZIP64 EOCD
    const loc = eocd - 20;
    if (loc < 0 || u32(bytes, loc) !== 0x07064b50) throw new Error('bad ZIP64 locator');
    const z = u64(bytes, loc + 8);
    if (u32(bytes, z) !== 0x06064b50) throw new Error('bad ZIP64 end of central directory');
    count = u64(bytes, z + 32); p = u64(bytes, z + 48);
  }
  const dec = new TextDecoder();
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    if (u32(bytes, p) !== 0x02014b50) throw new Error('bad ZIP central directory');
    const method = u16(bytes, p + 10), nameLen = u16(bytes, p + 28), extraLen = u16(bytes, p + 30);
    let csize = u32(bytes, p + 20), local = u32(bytes, p + 42);
    // ZIP64 extra field (id 1): only the values saturated at 0xffffffff are there, in order size, csize, offset
    for (let e = p + 46 + nameLen, end = e + extraLen; e + 4 <= end; e += 4 + u16(bytes, e + 2)) {
      if (u16(bytes, e) !== 1) continue;
      let q = e + 4;
      if (u32(bytes, p + 24) === MAX32) q += 8;
      if (csize === MAX32) { csize = u64(bytes, q); q += 8; }
      if (local === MAX32) local = u64(bytes, q);
    }
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    entries.set(name, {
      name, method,
      async read() {
        const start = local + 30 + u16(bytes, local + 26) + u16(bytes, local + 28);
        const raw = bytes.subarray(start, start + csize);
        if (method === 0) return raw;
        if (method === 8) return inflateRaw(raw);
        throw new Error(`unsupported compression method ${method} in ${name}`);
      },
    });
    p += 46 + nameLen + u16(bytes, p + 30) + u16(bytes, p + 32);
  }
  return entries;
}
