// The whole flat in a link: every piece and which doors are open, packed into bytes → base64url after the '#'.
// Links live forever, so: only ever APPEND to these two lists, and bump VERSION if the layout of the bytes changes.
const TYPES = ['sofa', 'corner', 'armchair', 'coffee', 'media', 'tv', 'table', 'round', 'chair', 'stool', 'desk', 'shelf', 'bed', 'single', 'night', 'dresser', 'wardrobe', 'mirror', 'kbase', 'kdraw', 'ksink', 'kstove', 'kwall', 'ktall', 'fridge', 'washer', 'toilet', 'vanity', 'shower', 'bath', 'rug', 'lamp', 'plant', 'low', 'kalax']
const MATERIALS = ['matte', 'gloss', 'metal', 'chrome', 'glass', 'wood', 'grain', 'wicker', 'leather', 'concrete', 'fabric', 'knit', 'stone', 'travertine', 'terrazzo']
const VERSION = 1

export function pack(items, doors) {   // doors: array of booleans
  const out = [VERSION], uint = n => { while (n > 127) { out.push(n % 128 + 128); n = Math.floor(n / 128) } out.push(n) }, int = n => uint(n < 0 ? -2 * n - 1 : 2 * n)
  const looks = [], look = ([hex, kind]) => { const k = hex.toLowerCase() + kind; let i = looks.findIndex(l => l.k === k); if (i < 0) i = looks.push({ k, hex, kind }) - 1; return i }
  const used = items.map(it => it.c.map(look))
  uint(doors.length); for (let i = 0; i < doors.length; i += 7) uint(doors.slice(i, i + 7).reduce((a, o, j) => a + (o ? 1 << j : 0), 0))
  uint(looks.length); for (const l of looks) { const n = parseInt(l.hex.slice(1), 16); out.push(n >> 16, n >> 8 & 255, n & 255, MATERIALS.indexOf(l.kind)) }
  uint(items.length)
  items.forEach((it, i) => {   // lengths in tenths of a millimetre, angles in hundredths of a degree
    uint(TYPES.indexOf(it.t) * 2 + (it.f === 'upper' ? 1 : 0)); for (const k of ['x', 'z']) int(Math.round(it[k] * 1e4)); int(Math.round(it.r * 100))
    for (const k of ['w', 'd', 'h', 'e']) uint(Math.round(it[k] * 1e4)); used[i].forEach(uint)
  })
  return btoa(String.fromCharCode(...out)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function unpack(text) {   // null if this is not a whole, valid link
  try {
    const b = Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)); let p = 0
    const byte = () => { if (p >= b.length) throw 0; return b[p++] }, uint = () => { let n = 0, m = 1, v; do { v = byte(); n += (v & 127) * m; m *= 128; if (m > 2 ** 42) throw 0 } while (v > 127); return n }, int = () => { const n = uint(); return n % 2 ? -(n + 1) / 2 : n / 2 }
    if (byte() !== VERSION) return null
    const doors = Array(Math.min(uint(), 999)); for (let i = 0; i < doors.length; i += 7) { const v = uint(); for (let j = 0; j < 7 && i + j < doors.length; j++) doors[i + j] = !!(v >> j & 1) }
    const looks = Array.from({ length: Math.min(uint(), b.length) }, () => { const hex = '#' + [byte(), byte(), byte()].map(v => v.toString(16).padStart(2, '0')).join(''); return [hex, MATERIALS[byte()]] })
    const items = Array.from({ length: Math.min(uint(), b.length) }, () => {
      const t = uint(), it = { t: TYPES[t >> 1], f: t & 1 ? 'upper' : 'lower', x: int() / 1e4, z: int() / 1e4, r: int() / 100 }
      for (const k of ['w', 'd', 'h', 'e']) it[k] = uint() / 1e4
      it.c = [0, 1, 2].map(() => [...looks[uint()]]); return it
    })
    return p === b.length ? { doors, items } : null
  } catch { return null }
}
