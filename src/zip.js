// 압축하지 않고 묶기만 하는 ZIP. 한글 이름은 UTF-8로 적는다
export const enc = new TextEncoder();
const T = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();
const crc = b => {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = T[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
export function unzip(buf, ext) {
  // 여기서 묶은 것(압축 안 함)에서 하나 꺼내기. 없으면 null
  const d = new DataView(buf);
  let e = buf.byteLength - 22;
  while (e >= 0 && d.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) return null;
  let p = d.getUint32(e + 16, true);
  for (let n = d.getUint16(e + 10, true); n-- && p + 46 <= buf.byteLength && d.getUint32(p, true) === 0x02014b50;) {
    const nl = d.getUint16(p + 28, true),
      name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nl)),
      size = d.getUint32(p + 24, true),
      at = d.getUint32(p + 42, true);
    if (name.toLowerCase().endsWith(ext) && !d.getUint16(p + 10, true)) {
      const o = at + 30 + d.getUint16(at + 26, true) + d.getUint16(at + 28, true);
      return { name, data: buf.slice(o, o + size) };
    }
    p += 46 + nl + d.getUint16(p + 30, true) + d.getUint16(p + 32, true);
  }
  return null;
}
export async function zip(files) {
  const out = [],
    cd = [];
  let at = 0;
  const now = new Date(),
    tm = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1),
    dt = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const f of files) {
    const b = new Uint8Array(await f.blob.arrayBuffer()),
      n = enc.encode(f.name),
      c = crc(b),
      h = new DataView(new ArrayBuffer(30)),
      e = new DataView(new ArrayBuffer(46));
    const put = (d, o) => {
      d.setUint16(o, 20, true);
      d.setUint16(o + 2, 0x800, true);
      d.setUint16(o + 4, 0, true);
      d.setUint16(o + 6, tm, true);
      d.setUint16(o + 8, dt, true);
      d.setUint32(o + 10, c, true);
      d.setUint32(o + 14, b.length, true);
      d.setUint32(o + 18, b.length, true);
      d.setUint16(o + 22, n.length, true);
    };
    h.setUint32(0, 0x04034b50, true);
    put(h, 4);
    e.setUint32(0, 0x02014b50, true);
    e.setUint16(4, 20, true);
    put(e, 6);
    e.setUint32(42, at, true);
    out.push(h.buffer, n, b);
    cd.push(e.buffer, n);
    at += 30 + n.length + b.length;
  }
  const size = cd.reduce((s, x) => s + x.byteLength, 0),
    z = new DataView(new ArrayBuffer(22));
  z.setUint32(0, 0x06054b50, true);
  z.setUint16(8, files.length, true);
  z.setUint16(10, files.length, true);
  z.setUint32(12, size, true);
  z.setUint32(16, at, true);
  return new Blob([...out, ...cd, z.buffer], { type: 'application/zip' });
}
