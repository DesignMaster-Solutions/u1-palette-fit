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

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b) => { let c = ~0; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return ~c >>> 0; };

/** [[name, Uint8Array]] -> ZIP bytes. shortcut: entries are stored (no compression, no ZIP64), so the file is bigger than the input; deflate it if someone hits the 4 GB limit or asks for size. */
export function writeZip(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  let off = 0;
  for (const [name, data] of files) {
    const n = enc.encode(name), crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true);
    h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, n.length, true);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true);
    c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, n.length, true);
    c.setUint32(42, off, true);
    parts.push(new Uint8Array(h.buffer), n, data); central.push(new Uint8Array(c.buffer), n);
    off += 30 + n.length + data.length;
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
  const out = new Uint8Array(off + cdSize + 22);
  let p = 0;
  for (const x of [...parts, ...central, new Uint8Array(e.buffer)]) { out.set(x, p); p += x.length; }
  return out;
}
