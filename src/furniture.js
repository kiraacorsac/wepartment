// Parametric furniture. Every piece is built from real dimensions (metres), so resizing never stretches details.
// Local space: x = width (centred), y = up from 0, z = depth (centred), back at -z, front at +z.
// Slots: 0 primary, 1 secondary, 2 tertiary.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

// ---------------------------------------------------------------- finishes
// Scanned CC0 textures (see textures/SOURCES.md), divided by their own average colour so that the chosen colour stays the average.
// m: width of one tile in metres, a: height/width, g: gain that undoes the headroom kept for highlights, r: average roughness
const TEX = {
  wood: { maps: 'cnr', m: 1.0, a: 0.5, g: 1.762, r: 0.567 },
  grain: { maps: 'cnr', m: 0.8, a: 1.0, g: 1.903, r: 0.504 },
  wicker: { maps: 'cnr', m: 0.3, a: 1.0, g: 1.572, r: 0.612 },
  leather: { maps: 'cnr', m: 0.4, a: 1.0, g: 1.82, r: 0.48 },
  concrete: { maps: 'cnr', m: 1.1, a: 0.5, g: 1.159, r: 0.516 },
  fabric: { maps: 'cn', m: 0.3, a: 1.0, g: 1.428 },
  knit: { maps: 'cn', m: 0.3, a: 1.0, g: 1.766 },
  stone: { maps: 'c', m: 1.2, a: 1.0, g: 1.097 },
  travertine: { maps: 'cn', m: 1.2, a: 1.0, g: 1.405 },
  terrazzo: { maps: 'c', m: 0.8, a: 1.0, g: 1.418 },
  metal: { maps: 'c', m: 0.7, a: 1.0, g: 1.298 }
}
export const KINDS = ['matte', 'gloss', 'metal', 'chrome', 'glass', 'wood', 'grain', 'wicker', 'leather', 'concrete', 'fabric', 'knit', 'stone', 'travertine', 'terrazzo']
const loader = new THREE.TextureLoader(), sets = {}
export function ready(kind) {   // resolves once the scans of a material are there
  const t = TEX[kind]; if (!t) return Promise.resolve(null)
  return sets[kind] ??= Promise.all([...t.maps].map(c => loader.loadAsync(`textures/${kind}-${c}.webp`).then(x => {
    x.wrapS = x.wrapT = THREE.RepeatWrapping; x.repeat.set(1 / t.m, 1 / (t.m * t.a)); x.anisotropy = 8; if (c === 'c') x.colorSpace = THREE.SRGBColorSpace
    return [c, x]
  }))).then(l => (sets[kind].now = Object.fromEntries(l))).catch(() => { delete sets[kind]; return null })
}
export const loaded = kind => !TEX[kind] || !!sets[kind]?.now
const LOOK = { matte: { roughness: .8 }, gloss: { roughness: .25, clearcoat: 1, clearcoatRoughness: .04 }, chrome: { metalness: 1, roughness: .07, env: 1.1 }, metal: { metalness: 1, roughness: .3, env: .85 }, glass: { roughness: .04, env: 1.2 },
  wood: { rough: .5 }, grain: { rough: .62 }, wicker: { rough: .6, bump: 1.4 }, leather: { rough: .45, bump: 1.6 }, concrete: { rough: .75 }, fabric: { roughness: 1, sheen: .12 }, knit: { roughness: 1, sheen: .18, bump: 1.2 },
  stone: { roughness: .16 }, travertine: { roughness: .35 }, terrazzo: { roughness: .2 } }
export function finish([hex, kind], env, changed) {
  const k = LOOK[kind], t = TEX[kind], m = new THREE.MeshPhysicalMaterial({ color: hex, envMap: env, envMapIntensity: k.env ?? .8, metalness: k.metalness ?? 0, roughness: k.roughness ?? k.rough, clearcoat: k.clearcoat ?? 0, clearcoatRoughness: k.clearcoatRoughness ?? 0 })
  if (k.sheen) { m.sheen = k.sheen; m.sheenRoughness = .6; m.sheenColor.set(hex).lerp(new THREE.Color(0xffffff), .4) }
  if (kind === 'glass') { m.transparent = true; m.opacity = .32; m.depthWrite = false; m.side = THREE.DoubleSide }
  m.userData = { o: m.opacity, glass: kind === 'glass' }
  const dress = s => {
    if (s.c) { m.map = s.c; m.color.multiplyScalar(t.g) }
    if (s.n) { m.normalMap = s.n; m.normalScale.setScalar(k.bump ?? 1) }
    if (s.r) { m.roughnessMap = s.r; m.roughness = k.rough / t.r }
    m.needsUpdate = true
  }
  if (t) { if (loaded(kind)) dress(sets[kind].now); else { let gone = false; m.addEventListener('dispose', () => { gone = true }); ready(kind).then(s => { if (s && !gone) { dress(s); changed?.() } }) } }
  return m
}

// ---------------------------------------------------------------- geometry helpers
function metricUV(g, grain, du = 0, dv = 0) {   // planar uv in metres per face; texture runs along `grain` (the longest axis)
  g = g.index ? g.toNonIndexed() : g
  const p = g.attributes.position, uv = new Float32Array(p.count * 2), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a); b.cross(c)
    const n = [Math.abs(b.x), Math.abs(b.y), Math.abs(b.z)], k = n.indexOf(Math.max(...n)), ax = [0, 1, 2].filter(x => x !== k)
    if (ax[1] === grain) ax.reverse()
    for (let j = 0; j < 3; j++) { uv[(i + j) * 2] = p.getComponent(i + j, ax[0]) + k * .37 + du; uv[(i + j) * 2 + 1] = p.getComponent(i + j, ax[1]) + k * .21 + dv }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g
}
class Kit {
  parts = [[], [], []]
  board = 0   // > 0: every part is cut from another place of the sheet
  put(s, g, size) { this.parts[s].push(metricUV(g, size.indexOf(Math.max(...size)), this.board * .618 % 1, this.board * .377 % 1)) }
  // box: centre x, bottom y, centre z, width, height, depth, corner radius
  b(s, x, y, z, w, h, d, r = 0) {
    w = Math.max(w, .001); h = Math.max(h, .001); d = Math.max(d, .001); r = Math.min(r, w / 2.01, h / 2.01, d / 2.01)
    this.put(s, (r > .002 ? new RoundedBoxGeometry(w, h, d, 3, r) : new THREE.BoxGeometry(w, h, d)).translate(x, y + h / 2, z), [w, h, d])
  }
  // slab with corners rounded in plan (radius r) and slightly eased edges
  slab(s, x, y, z, w, h, d, r) {
    const e = Math.min(.004, h / 4), W = w / 2 - e, D = d / 2 - e; r = Math.max(.002, Math.min(r, w / 2, d / 2) - e); const p = new THREE.Shape()
    p.moveTo(-W + r, -D).absarc(W - r, -D + r, r, -Math.PI / 2, 0).absarc(W - r, D - r, r, 0, Math.PI / 2).absarc(-W + r, D - r, r, Math.PI / 2, Math.PI).absarc(-W + r, -D + r, r, Math.PI, Math.PI * 1.5)
    const g = new THREE.ExtrudeGeometry(p, { depth: h - 2 * e, bevelSize: e, bevelThickness: e, bevelSegments: 2, curveSegments: 14 }).rotateX(-Math.PI / 2).translate(x, y + e, z)
    this.put(s, toCreasedNormals(g, .6), [w, h, d])
  }
  // vertical (elliptic) cylinder: bottom/top radius, z radius factor
  c(s, x, y, z, r0, h, r1 = r0, kz = 1) { this.put(s, new THREE.CylinderGeometry(r1, r0, h, 40).scale(1, 1, kz).translate(x, y + h / 2, z), [0, h, 0]) }
  // disc facing front
  f(s, x, y, z, r, t) { this.put(s, new THREE.CylinderGeometry(r, r, t, 40).rotateX(Math.PI / 2).translate(x, y, z), [1, 0, 0]) }
  legs(s, w, d, h, t, inset = 0, round = false) {
    for (const i of [-1, 1]) for (const j of [-1, 1]) {
      const x = i * (w / 2 - t / 2 - inset), z = j * (d / 2 - t / 2 - inset)
      round ? this.c(s, x, 0, z, t / 2.6, h, t / 2) : this.b(s, x, 0, z, t, h, t)
    }
  }
  // open box: rim of thickness t around a hole, with a floor
  tub(s, x, y, z, w, h, d, t, bottom = .03, r = 0) {
    this.b(s, x - w / 2 + t / 2, y, z, t, h, d, r); this.b(s, x + w / 2 - t / 2, y, z, t, h, d, r)
    this.b(s, x, y, z - d / 2 + t / 2, w - 2 * t, h, t); this.b(s, x, y, z + d / 2 - t / 2, w - 2 * t, h, t)
    this.b(s, x, y, z, w - 2 * t, bottom, d - 2 * t)
  }
  tap(s, x, y, z, h, reach) { this.c(s, x, y, z, .014, h); this.b(s, x, y + h - .02, z + reach / 2, .022, .02, reach); this.b(s, x + .035, y, z, .016, .06, .016) }
  // grid of fronts with handles on a body whose front face is at z
  fronts(s, hs, w, y0, y1, z, cols, rows, side = false) {
    const g = .004, cw = w / cols, rh = (y1 - y0) / rows
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const x = -w / 2 + (i + .5) * cw, y = y0 + j * rh; this.board = 1 + i * rows + j
      this.b(s, x, y + g / 2, z + .009, cw - g, rh - g, .018)
      if (side) { const l = Math.min(.3, rh * .4), k = cols === 1 ? 1 : i % 2 ? -1 : 1; this.b(hs, x + k * (cw / 2 - .04), rh > 1.2 ? y + Math.min(.95, rh / 2) : y + rh / 2 - l / 2, z + .024, .012, l, .012) }
      else this.b(hs, x, y + rh - .05, z + .024, Math.min(.3, cw * .45), .012, .012)
    }
    this.board = 0
  }
}
const span = (n, step, max = 20) => Math.max(1, Math.min(max, Math.round(n / step)))

// ---------------------------------------------------------------- pieces
const table = (k, w, d, h) => { k.b(0, 0, h - .035, 0, w, .035, d, .006); k.legs(1, w, d, h - .035, .06, .03); k.b(1, 0, h - .095, 0, w - .2, .06, d - .2) }
const drawers = (legs, step) => (k, w, d, h) => {
  const y = legs ? Math.min(.14, h * .3) : .05
  k.b(0, 0, y, -.015, w, h - y, d - .03); k.fronts(1, 2, w - .03, y + .015, h - .02, d / 2 - .03, span(w, .9), span(h - y, step))
  if (legs) k.legs(2, w, d - .03, y, .035, .03, true); else k.b(2, 0, 0, -.03, w - .04, y, d - .1)
}
const base = (k, w, d, h) => { k.b(2, 0, 0, -.04, w, .1, d - .12); k.b(0, 0, .1, -.02, w, h - .14, d - .04) }
const top = (k, w, d, h) => k.b(1, 0, h - .04, 0, w, .04, d)
const sofa = (k, w, d, h) => {
  const a = Math.min(.18, w * .2), bk = Math.min(.24, d * .3), s = h * .53, n = span(w - 2 * a, .75), cw = (w - 2 * a) / n
  k.b(0, 0, .09, 0, w, s * .5, d, .03); k.b(0, 0, .09, -d / 2 + bk / 2, w, h - .09, bk, .05)
  for (const i of [-1, 1]) k.b(0, i * (w / 2 - a / 2), .09, 0, a, h * .72 - .09, d, .05)
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + a + (i + .5) * cw
    k.b(1, x, .09 + s * .5, bk / 2, cw - .01, s * .5 - .05, d - bk - .01, .05); k.b(1, x, s + .03, -d / 2 + bk + .07, cw - .03, Math.max(.05, h - s - .05), .16, .06)
  }
  k.legs(2, w, d, .1, .045, .05, true)
}
const corner = (k, w, d, h) => {
  const D = Math.min(.95, d * .7), L = Math.min(1, w * .42), a = .18, bk = .22, s = h * .53, z = -d / 2 + D / 2, n = span(w - L - a, .75), cw = (w - L - a) / n
  k.b(0, 0, .09, z, w, s * .5, D, .03); k.b(0, w / 2 - L / 2, .09, 0, L, s * .5, d, .03)
  k.b(0, 0, .09, -d / 2 + bk / 2, w, h - .09, bk, .05); k.b(0, -w / 2 + a / 2, .09, z, a, h * .72 - .09, D, .05); k.b(0, w / 2 - a / 2, .09, z, a, h * .72 - .09, D, .05)
  for (let i = 0; i < n; i++) { const x = -w / 2 + a + (i + .5) * cw; k.b(1, x, .09 + s * .5, z + bk / 2, cw - .01, s * .5 - .05, D - bk - .01, .05); k.b(1, x, s + .03, -d / 2 + bk + .07, cw - .03, h - s - .05, .16, .06) }
  k.b(1, w / 2 - L / 2 - a / 2, .09 + s * .5, bk / 2, L - a - .01, s * .5 - .05, d - bk - .01, .05); k.b(1, w / 2 - L / 2 - a / 2, s + .03, -d / 2 + bk + .07, L - a - .03, h - s - .05, .16, .06)
  for (const [x, y] of [[-w / 2 + .07, -d / 2 + .07], [w / 2 - .07, -d / 2 + .07], [-w / 2 + .07, -d / 2 + D - .07], [w / 2 - L + .07, d / 2 - .07], [w / 2 - .07, d / 2 - .07]]) k.c(2, x, 0, y, .017, .1, .022)
}
const bed = (k, w, d, h) => {
  const s = Math.min(.52, h * .8), f = s * .55, l = d - .08, z = .04, n = w > 1.25 ? 2 : 1
  k.b(0, 0, .06, -d / 2 + .035, w, h - .06, .07, .015); k.b(0, 0, .08, z, w, f - .08, l, .01); k.legs(0, w, d, .1, .06, .06)
  k.b(1, 0, f, z, w - .06, s - f, l - .05, .05); k.b(2, 0, s * .68, z + l * .16, w - .02, s * .32 + .025, l * .68, .045)
  for (let i = 0; i < n; i++) k.b(1, n === 1 ? 0 : (i - .5) * (w / 2), s - .01, -d / 2 + .36, Math.min(.72, w / n - .1), .12, .42, .055)
}
const wardrobe = (k, w, d, h) => { k.b(2, 0, 0, -.03, w - .02, .06, d - .1); k.b(0, 0, .06, -.015, w, h - .06, d - .03); k.fronts(1, 2, w - .02, .07, h - .015, d / 2 - .03, span(w, .5), 1, true) }
const ellipsoid = (k, s, x, y, z, a, b, c, rx, ry) => k.put(s, new THREE.SphereGeometry(1, 14, 10).scale(a, b, c).translate(0, b, 0).rotateX(rx).rotateY(ry).translate(x, y, z), [0, 1, 0])

const OAK = ['#bb956a', 'wood'], WALNUT = ['#7a5238', 'grain'], WHITE = ['#eeece6', 'matte'], LAQ = ['#f3f2ee', 'gloss'], INK = ['#24282b', 'matte'], STEEL = ['#c3c7ca', 'chrome'], BLACK = ['#15181a', 'gloss']
// id: [family, build, width, depth, height, {elevation, back to wall, used slots, flat}], grouped as shown in the tray
const S = (...u) => ({ used: u }), def = {}
const add = (id, fam, build, w, d, h, o = {}) => { def[id] = { id, fam, build, w, d, h, e: 0, wall: false, flat: false, used: [0, 1, 2], ...o } }
add('table', 'table', table, 1.6, .9, .75, S(0, 1))
add('round', 'table', (k, w, d, h) => { const z = d / w; k.c(0, 0, h - .03, 0, w / 2, .03, w / 2, z); k.c(1, 0, .03, 0, .05, h - .06, .035); k.c(1, 0, 0, 0, w * .28, .03, w * .26, z) }, 1, 1, .75, S(0, 1))
add('coffee', 'table', (k, w, d, h) => { k.b(0, 0, h - .03, 0, w, .03, d, .006); k.legs(1, w, d, h - .03, .035, .01); k.b(2, 0, h * .32, 0, w - .09, .02, d - .09) }, .9, .55, .4)
add('low', 'low', (k, w, d, h) => {
  const t = Math.min(.03, h * .2), r = Math.min(.12, w * .2, d * .2), i = r * .3 + .035; k.slab(0, 0, h - t, 0, w, t, d, r)
  for (const x of [-1, 1]) for (const z of [-1, 1]) k.c(1, x * (w / 2 - i - .02), 0, z * (d / 2 - i - .02), .014, h - t, .023)
}, 1, .6, .35, S(0, 1))
add('desk', 'table', (k, w, d, h) => { const c = Math.min(.42, w * .4); k.b(0, 0, h - .03, 0, w, .03, d, .005); k.b(1, -w / 2 + .02, 0, 0, .03, h - .03, d - .06); k.b(1, w / 2 - c / 2 - .01, .05, -.02, c, h - .08, d - .08); for (let i = 0; i < 3; i++) k.b(2, w / 2 - c / 2 - .01, .06 + i * (h - .1) / 3, d / 2 - .055, c - .01, (h - .1) / 3 - .008, .018); k.b(1, -c / 2, h * .5, -d / 2 + .05, w - c - .04, h * .4, .018) }, 1.4, .7, .74, { wall: true })
add('chair', 'chair', (k, w, d, h) => { const s = Math.min(.46, h * .58); k.b(0, 0, s - .05, .01, w, .05, d - .03, .02); k.b(0, 0, s + (h - s) * .35, -d / 2 + .02, w - .02, (h - s) * .65, .035, .015); k.legs(1, w, d, s - .05, .035, .01, true); for (const i of [-1, 1]) k.b(1, i * (w / 2 - .05), s - .04, -d / 2 + .02, .025, (h - s) * .6, .022) }, .46, .52, .82, S(0, 1))
add('stool', 'chair', (k, w, d, h) => { k.c(0, 0, h - .05, 0, w / 2 - .01, .05, w / 2, d / w); k.legs(1, w * .92, d * .92, h - .05, .03, .02, true); k.b(1, 0, h * .3, -d * .4, w * .76, .018, .018); k.b(1, 0, h * .3, d * .4, w * .76, .018, .018) }, .4, .4, .65, S(0, 1))
add('sofa', 'soft', sofa, 2, .9, .8, { wall: true })
add('corner', 'soft', corner, 2.5, 1.6, .8, { wall: true })
add('armchair', 'soft', sofa, .85, .85, .8)
add('bed', 'bed', bed, 1.68, 2.08, .95, { wall: true })
add('single', 'bed', bed, .98, 2.08, .9, { wall: true })
add('night', 'store', drawers(true, .2), .45, .4, .5, { wall: true })
add('dresser', 'store', drawers(true, .24), 1.2, .45, .85, { wall: true })
add('wardrobe', 'store', wardrobe, 1.5, .6, 2.2, { wall: true })
add('shelf', 'store', (k, w, d, h) => { const n = span(h, .36); for (const i of [-1, 1]) k.b(0, i * (w / 2 - .011), 0, 0, .022, h, d); for (let i = 0; i <= n; i++) k.b(0, 0, i ? i * (h - .022) / n : .0, 0, w - .044, .022, d - .002); k.b(1, 0, .01, -d / 2 + .006, w - .044, h - .02, .008) }, .8, .3, 1.9, { wall: true, used: [0, 1] })
// cube shelf: 33.5 cm compartments, thick frame, thin dividers; resizing adds or removes compartments
add('kalax', 'cubes', (k, w, d, h) => {
  const T = .041, t = .016, n = span(w - 2 * T + t, .351), m = span(h - 2 * T + t, .351), cw = (w - 2 * T + t) / n, ch = (h - 2 * T + t) / m
  for (const i of [-1, 1]) { k.b(0, i * (w / 2 - T / 2), 0, 0, T, h, d); k.b(0, 0, i < 0 ? 0 : h - T, 0, w - 2 * T, T, d) }
  for (let i = 1; i < n; i++) k.b(1, -w / 2 + T - t / 2 + i * cw, T, 0, t, h - 2 * T, d - .004)
  for (let i = 0; i < n; i++) for (let j = 1; j < m; j++) k.b(1, -w / 2 + T - t / 2 + (i + .5) * cw, T - t + j * ch, 0, cw - t, t, d - .004)
}, .77, .39, 1.47, { wall: true, used: [0, 1] })
add('media', 'store', drawers(true, .5), 1.6, .4, .45, { wall: true })
add('tv', 'tv', (k, w, d, h) => { k.b(0, 0, 0, -.004, w, h, Math.max(.01, d - .008), .006); k.b(1, 0, .01, d / 2 - .004, w - .02, h - .02, .004) }, 1.23, .06, .71, { e: .95, wall: true, used: [0, 1] })
add('kbase', 'kitchen', (k, w, d, h) => { base(k, w, d, h); k.fronts(0, 2, w, .1, h - .045, d / 2 - .04, span(w, .5), 1, true); top(k, w, d, h) }, .6, .6, .9, { wall: true })
add('kdraw', 'kitchen', (k, w, d, h) => { base(k, w, d, h); k.fronts(0, 2, w, .1, h - .045, d / 2 - .04, 1, 3); top(k, w, d, h) }, .6, .6, .9, { wall: true })
add('ksink', 'kitchen', (k, w, d, h) => {
  const sw = Math.min(.52, w - .1), sd = Math.min(.4, d - .18), z = .02
  k.b(2, 0, 0, -.04, w, .1, d - .12); k.b(0, 0, .1, -.02, w, h - .34, d - .04)
  k.b(0, 0, h - .24, d / 2 - .05, w, .2, .018); k.b(0, 0, h - .24, -d / 2 + .01, w, .2, .018); for (const i of [-1, 1]) k.b(0, i * (w / 2 - .009), h - .24, -.02, .018, .2, d - .06)
  k.fronts(0, 2, w, .1, h - .045, d / 2 - .04, span(w, .5), 1, true)
  const e = (w - sw) / 2, f = d / 2 + z - sd / 2, g = d / 2 - z - sd / 2
  for (const i of [-1, 1]) k.b(1, i * (w / 2 - e / 2), h - .04, 0, e, .04, d)
  k.b(1, 0, h - .04, -d / 2 + f / 2, sw, .04, f); k.b(1, 0, h - .04, d / 2 - g / 2, sw, .04, g)
  k.tub(2, 0, h - .2, z, sw, .203, sd, .012, .01); k.tap(2, 0, h, -d / 2 + .08, .3, .2)
}, .8, .6, .9, { wall: true })
add('kstove', 'kitchen', (k, w, d, h) => {
  base(k, w, d, h); top(k, w, d, h); k.b(0, 0, .1, d / 2 - .031, w - .004, h - .75, .018); k.b(2, 0, h - .64, d / 2 - .031, w - .006, .59, .018); k.b(0, 0, h - .16, d / 2 - .024, w * .5, .05, .006); k.b(1, 0, h - .22, d / 2 - .012, w * .75, .016, .016)
  k.b(2, 0, h, 0, Math.min(w - .04, .76), .006, d - .09, .002); const q = Math.min(w, .8) / 4
  for (const [x, z, r] of [[-1, -1, .07], [1, -1, .09], [-1, 1, .09], [1, 1, .07]]) { k.c(1, x * q, h + .006, z * d * .2, r, .0012); k.c(2, x * q, h + .0066, z * d * .2, r - .006, .0012) }
}, .6, .6, .9, { wall: true })
add('kwall', 'kitchen', (k, w, d, h) => { k.b(0, 0, 0, -.015, w, h, d - .03); k.fronts(0, 2, w, 0, h, d / 2 - .03, span(w, .5), 1, true) }, .6, .35, .7, { e: 1.45, wall: true, used: [0, 2] })
add('ktall', 'kitchen', (k, w, d, h) => { k.b(2, 0, 0, -.04, w, .1, d - .12); k.b(0, 0, .1, -.015, w, h - .1, d - .03); k.fronts(0, 2, w, .1, h, d / 2 - .03, span(w, .6), 2, true) }, .6, .6, 2.15, { wall: true, used: [0, 2] })
add('fridge', 'appliance', (k, w, d, h) => { const s = h * .36; k.b(0, 0, .02, -.04, w, h - .02, d - .08); k.b(1, 0, .03, d / 2 - .077, w - .012, h - .04, .01); k.b(0, 0, .03, d / 2 - .05, w, s - .035, .05, .01); k.b(0, 0, s, d / 2 - .05, w, h - s, .05, .01); k.b(2, -w / 2 + .05, s + .1, d / 2 - .013, .018, .5, .024); k.b(2, -w / 2 + .05, s - .38, d / 2 - .013, .018, .3, .024); k.legs(1, w, d, .03, .04, .05) }, .6, .65, 1.9, { wall: true })
add('washer', 'appliance', (k, w, d, h) => { k.b(0, 0, .015, -.02, w, h - .015, d - .04, .008); k.legs(2, w, d, .02, .04, .05); const r = Math.min(w, h) * .29; k.f(2, 0, h * .45, d / 2 - .03, r, .03); k.f(1, 0, h * .45, d / 2 - .015, r * .78, .028); k.b(1, w * .2, h - .1, d / 2 - .0395, w * .4, .055, .004); k.f(2, -w * .3, h - .073, d / 2 - .035, .025, .03) }, .6, .6, .85, { wall: true })
add('toilet', 'bath', (k, w, d, h) => { const r = w / 2, l = d - r; k.b(0, 0, 0, -d / 2 + l / 2, w * .7, h * .9, l, .03); k.c(0, 0, 0, d / 2 - r, r * .6, h - .05, r * .98); k.b(0, 0, h - .16, -d / 2 + l / 2, w * .96, .11, l, .02); k.b(1, 0, h - .05, -d / 2 + l / 2 + .05, w, .05, l - .1, .02); k.c(1, 0, h - .05, d / 2 - r, r, .05) }, .37, .56, .43, { wall: true, used: [0, 1] })
add('vanity', 'bathunit', (k, w, d, h) => { k.b(0, 0, h * .36, -.015, w - .01, h * .64 - .15, d - .04); k.fronts(0, 2, w - .01, h * .36, h - .14, d / 2 - .04, span(w, .7), h > .7 ? 2 : 1); k.tub(1, 0, h - .14, 0, w, .14, d, .03, .04, .008); k.tap(2, 0, h - .01, -d / 2 + .05, .17, .14) }, .6, .46, .85, { wall: true })
add('shower', 'shower', (k, w, d, h) => { k.tub(0, 0, 0, 0, w, .045, d, .03, .03); k.b(1, 0, .045, d / 2 - .015, w, h - .045, .008); k.b(1, w / 2 - .015, .045, 0, .008, h - .045, d - .04); k.b(2, 0, h - .012, d / 2 - .015, w, .012, .02); k.b(2, w / 2 - .015, h - .012, 0, .02, .012, d); k.c(2, 0, 1, -d / 2 + .05, .011, Math.max(.1, h - 1.05)); k.b(2, 0, h - .07, -d / 2 + .2, .02, .015, .3); k.c(2, 0, h - .08, -d / 2 + .34, .11, .012); k.c(2, 0, .03, 0, .05, .003) }, .9, .9, 2, { wall: true })
add('bath', 'bath', (k, w, d, h) => { k.tub(0, 0, 0, 0, w, h, d, .07, Math.max(.08, h - .42), .02); k.tap(1, -w / 2 + .035, h, -d * .1, .12, .14) }, 1.7, .75, .57, { wall: true, used: [0, 1] })
add('mirror', 'mirror', (k, w, d, h) => { k.b(0, 0, 0, -.002, w, h, Math.max(.008, d - .004), .004); k.b(1, 0, .015, d / 2 - .002, w - .03, h - .03, .003) }, .6, .03, .9, { e: 1.05, wall: true, used: [0, 1] })
add('lamp', 'lamp', (k, w, d, h) => { const s = Math.min(.3, h * .3), z = d / w; k.c(0, 0, h - s, 0, w / 2, s, w * .36, z); k.c(1, 0, .02, 0, .011, h - s * .6); k.c(1, 0, 0, 0, w * .36, .022, w * .35, z) }, .42, .42, 1.6, S(0, 1))
add('plant', 'plant', (k, w, d, h) => {
  const p = Math.min(.36, h * .32), r = w * .27, z = d / w; k.c(1, 0, 0, 0, r * .78, p, r, z); k.c(2, 0, p, 0, r * .9, .004, r * .9, z)
  for (let i = 0; i < 17; i++) { const a = i * 2.4, t = i / 16, lean = .95 - .85 * t, L = (h - p) * (.62 + .38 * t) / 2, out = Math.sin(lean) * 2 * L, m = Math.min(1, (w * .49) / Math.max(.01, out)); ellipsoid(k, 0, 0, p - .01, 0, Math.min(.06, w * .1), L * (lean > .5 ? .9 * m + .1 : 1), .006, Math.asin(Math.min(1, Math.sin(lean) * m)), a) }
}, .6, .6, 1.2)
add('rug', 'rug', (k, w, d, h) => { const b = Math.min(.09, w / 5, d / 5); for (const s of [-1, 1]) { k.b(1, 0, 0, s * (d - b) / 2, w, h, b); k.b(1, s * (w - b) / 2, 0, 0, b, h, d - 2 * b) } k.b(0, 0, 0, 0, w - 2 * b, h, d - 2 * b) }, 2.2, 1.5, .012, { flat: true, used: [0, 1] })
export const CATALOG = def
export const GROUPS = [['sofa', 'corner', 'armchair', 'coffee', 'low', 'tv', 'media', 'shelf', 'kalax'], ['table', 'round', 'chair', 'stool', 'desk'], ['bed', 'single', 'night', 'dresser', 'wardrobe', 'mirror'], ['kbase', 'kdraw', 'ksink', 'kstove', 'kwall', 'ktall', 'fridge', 'washer'], ['toilet', 'vanity', 'shower', 'bath'], ['rug', 'lamp', 'plant']]
export const FINISHES = {
  table: [OAK, INK, OAK], chair: [WALNUT, INK, INK], soft: [['#6f8287', 'fabric'], ['#849599', 'fabric'], WALNUT], bed: [OAK, ['#f1efea', 'fabric'], ['#8b9a86', 'fabric']],
  store: [OAK, WHITE, INK], tv: [INK, BLACK, INK], kitchen: [['#dfe1dc', 'matte'], ['#d9d7d2', 'stone'], ['#3a3f42', 'metal']], appliance: [['#e9ebec', 'gloss'], INK, STEEL],
  bath: [LAQ, LAQ, STEEL], bathunit: [OAK, LAQ, STEEL], shower: [LAQ, ['#cfe0e2', 'glass'], STEEL], mirror: [OAK, ['#f4f7f8', 'chrome'], INK],
  lamp: [['#efe6d2', 'fabric'], INK, INK], plant: [['#4f7350', 'leather'], ['#b8664a', 'matte'], ['#3b2d24', 'matte']], rug: [['#bdb27c', 'wicker'], ['#2f3b33', 'fabric'], INK], low: [OAK, OAK, INK], cubes: [WHITE, WHITE, INK]
}

// three merged geometries, one per slot (null when unused)
export function geometry(type, w, d, h) {
  const k = new Kit(); def[type].build(k, w, d, h)
  return k.parts.map(p => {
    if (!p.length) return null
    const g = mergeGeometries(p.map(x => { for (const a of Object.keys(x.attributes)) if (!['position', 'normal', 'uv'].includes(a)) x.deleteAttribute(a); return x }))
    p.forEach(x => x.dispose()); return g
  })
}

// ---------------------------------------------------------------- pictures for the UI
let studio
function open() {
  if (!studio) {
    const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true }); r.toneMapping = THREE.NeutralToneMapping
    const scene = new THREE.Scene(), sun = new THREE.DirectionalLight(0xfff4e6, 1.9); sun.position.set(3, 5, 4); scene.add(sun, new THREE.HemisphereLight(0xffffff, 0x8d8a86, .12))
    studio = { r, scene, cam: new THREE.OrthographicCamera(), env: studio_env(r) }
  }
  return studio
}
function shoot(obj, size, dir, pad = 1.06) {
  const { r, scene, cam } = open(), box = new THREE.Box3().setFromObject(obj), c = box.getCenter(new THREE.Vector3())
  r.setSize(size, size, false); cam.position.copy(c).addScaledVector(dir, 10); cam.lookAt(c); cam.updateMatrixWorld(); const inv = cam.matrixWorld.clone().invert(); let m = 0, v = new THREE.Vector3()
  for (let i = 0; i < 8; i++) { v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(inv); m = Math.max(m, Math.abs(v.x), Math.abs(v.y)) }
  cam.left = cam.bottom = -m * pad; cam.right = cam.top = m * pad; cam.near = .1; cam.far = 30; cam.updateProjectionMatrix()
  scene.add(obj); r.render(scene, cam); scene.remove(obj); return r.domElement.toDataURL()
}
const lit = m => { m.envMapRotation.y = 2.4; return m }   // in the pictures the window is behind the camera
let studio_env = () => null
export const setStudioEnv = f => { studio_env = f }
const FRONT = new THREE.Vector3(.62, .55, 1).normalize()
export async function picture(type) {
  await Promise.all(FINISHES[def[type].fam].map(f => ready(f[1])))
  const t = def[type], g = new THREE.Group(), fin = FINISHES[t.fam]
  geometry(type, t.w, t.d, t.h).forEach((x, i) => x && g.add(new THREE.Mesh(x, lit(finish(fin[i], open().env)))))
  const url = shoot(g, 144, FRONT); g.children.forEach(m => { m.geometry.dispose(); m.material.dispose() }); return url
}
const ball = new THREE.SphereGeometry(.17, 48, 32)
const balls = {}, ZOOM = { fabric: .3, knit: .28, wicker: .5, leather: .35, metal: .4, stone: .5, terrazzo: .4, travertine: .6, wood: .6, grain: .5 }
export function swatch(fin) {
  const t = TEX[fin[1]], id = t ? fin[1] : 'plain'; let ballUV = balls[id]
  if (!ballUV) { ballUV = balls[id] = metricUV(ball.clone(), 0); const u = ballUV.attributes.uv; if (t) for (let i = 0; i < u.array.length; i++) u.array[i] *= t.m * (ZOOM[fin[1]] ?? .45) / .34 }
  const mt = lit(finish(fin, open().env)), m = new THREE.Mesh(ballUV, mt); mt.normalScale.multiplyScalar(1.6); const url = shoot(m, 104, FRONT, .7); m.material.dispose(); return url
}
