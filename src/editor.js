// Furnishing mode: tray of pieces, drag and drop with wall/neighbour snapping, exact sizes, finishes, undo, autosave.
import * as THREE from 'three'
import { CATALOG, GROUPS, FINISHES, KINDS, finish, ready, loaded, geometry, picture, swatch, setStudioEnv } from './furniture.js'

const $ = id => document.getElementById(id)
const KEY = 'wepartment.furniture.v1', LEVEL = { lower: 0, upper: 2.99 }, SKEW = { lower: 4, upper: 12 }   // facade angles
const COLORS = ['#f3f2ee', '#cfcdc6', '#8c9092', '#4a5054', '#1d2022', '#bb956a', '#a06f45', '#5d3c28', '#d8b24a', '#c8663f', '#99333a', '#d9a7a0', '#7f9a7b', '#2f5a4c', '#6f95ad', '#27405f']
const MIN = .02, MAX = 6, rad = Math.PI / 180, mod = (a, n) => ((a % n) + n) % n

export function createEditor(app) {
  const { scene, camera, canvas, floors, wake, tween } = app
  setStudioEnv(app.envFor)
  const rooms = {}, items = [], recent = {}, ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), DOWN = new THREE.Vector3(0, -1, 0)
  for (const f of ['lower', 'upper']) { rooms[f] = new THREE.Group(); scene.add(rooms[f]) }
  let swiped = false, on = false, sel = null, slot = 0, drag = null, walk = {}, wall = {}, past = [], at = -1
  const narrow = () => innerWidth < 760

  // ---- soft contact shadow, shared
  const blob = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')
    g.filter = 'blur(9px)'; g.fillStyle = '#000'; g.fillRect(22, 22, 84, 84)
    return new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, opacity: .38, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  })()
  const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), cube = new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0), edges = new THREE.EdgesGeometry(cube)

  // ---- selection frame and turning knob
  const mark = new THREE.Group(); mark.visible = false; scene.add(mark)
  const ink = new THREE.LineBasicMaterial({ color: 0x1f2a30, depthTest: false, transparent: true, opacity: .8 })
  const frameBox = new THREE.LineSegments(edges, ink); frameBox.renderOrder = 9
  const knob = new THREE.Group(), flat = (c, o) => new THREE.MeshBasicMaterial({ color: c, depthTest: false, transparent: true, opacity: 1, side: THREE.DoubleSide, toneMapped: false })
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2), flat(0xffffff)), arc = new THREE.Mesh(new THREE.RingGeometry(.42, .58, 32, 1, .6, 4.6).rotateX(-Math.PI / 2), flat(0x1f2a30))
  const tip = new THREE.Mesh(new THREE.CircleGeometry(.3, 3).rotateX(-Math.PI / 2), flat(0x1f2a30)); tip.position.set(.41, 0, -.28); tip.rotation.y = .1
  disc.renderOrder = 10; arc.renderOrder = tip.renderOrder = 11; knob.add(disc, arc, tip); mark.add(frameBox, knob)
  // ---- arrows that pull one face: axis 0 width, 1 depth, 2 height; s is the side
  const cone = new THREE.ConeGeometry(.55, 1, 24), rim = new THREE.ConeGeometry(.92, 1.62, 24), DIM = ['w', 'd', 'h']
  const arrows = [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1]].map(([a, s]) => {
    const g = new THREE.Group(), dir = new THREE.Vector3(a === 0 ? s : 0, a === 2 ? 1 : 0, a === 1 ? s : 0), out = new THREE.Mesh(rim, flat(0xffffff)), inn = new THREE.Mesh(cone, flat(0x1f2a30))
    g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir); out.renderOrder = 12; inn.renderOrder = 13; g.add(out, inn); mark.add(g); return { g, a, s, dir }
  })

  // ---- pieces
  function make(s) {
    const it = { ...s, c: s.c.map(c => [...c]), node: new THREE.Group(), mesh: [], mats: [] }
    it.proxy = new THREE.Mesh(cube); it.proxy.visible = false; it.shade = new THREE.Mesh(plane, blob); it.node.add(it.proxy, it.shade)
    for (let i = 0; i < 3; i++) { it.mesh[i] = new THREE.Mesh(); it.node.add(it.mesh[i]) }
    paint(it); shape(it); items.push(it); pose(it); return it
  }
  function paint(it, only) {
    for (let i = 0; i < 3; i++) if (only === undefined || only === i) {
      it.mats[i]?.dispose(); const m = it.mats[i] = it.mesh[i].material = finish(it.c[i], app.env, wake)
      it.mesh[i].castShadow = !m.userData.glass; it.mesh[i].receiveShadow = true
    }
    wake()
  }
  function shape(it) {
    geometry(it.t, it.w, it.d, it.h).forEach((g, i) => { it.mesh[i].geometry.dispose(); it.mesh[i].visible = !!g; if (g) it.mesh[i].geometry = g })
    it.proxy.scale.set(it.w, Math.max(it.h, .03), it.d); it.shade.scale.set(it.w * 1.5, 1, it.d * 1.5); wake()
  }
  function pose(it) {
    if (it.node.parent !== rooms[it.f]) rooms[it.f].add(it.node)
    const y = ground(it.f, it.x, it.z) ?? LEVEL[it.f]
    it.node.position.set(it.x, y + it.e + (CATALOG[it.t].flat ? .002 : 0), it.z); it.node.rotation.y = it.r * rad
    it.shade.visible = it.e < .3 && !CATALOG[it.t].flat; it.shade.position.y = .004 - it.e; it.node.updateMatrixWorld(true)
    if (it === sel) outline(); wake()
  }
  function drop(it) {
    items.splice(items.indexOf(it), 1); it.node.removeFromParent(); it.mesh.forEach(m => m.geometry.dispose()); it.mats.forEach(m => m.dispose())
    if (sel === it) select(null); wake()
  }
  const plain = it => ({ t: it.t, f: it.f, x: +it.x.toFixed(4), z: +it.z.toFixed(4), r: +it.r.toFixed(2), w: it.w, d: it.d, h: it.h, e: it.e, c: it.c.map(c => [...c]) })
  const num = (v, a, b) => typeof v === 'number' && v >= a && v <= b
  const sane = s => s && Object.hasOwn(CATALOG, s.t) && Object.hasOwn(LEVEL, s.f) && num(s.x, -50, 50) && num(s.z, -50, 50) && num(s.r, -999, 999) && num(s.w, .005, MAX) && num(s.d, .005, MAX) && num(s.h, .005, MAX) && num(s.e, 0, MAX)
    && Array.isArray(s.c) && s.c.length === 3 && s.c.every(c => Array.isArray(c) && /^#[0-9a-f]{6}$/i.test(c[0]) && KINDS.includes(c[1]))

  // ---- history and storage
  function commit() {
    const s = JSON.stringify(items.map(plain)); if (s === past[at]) return
    past = past.slice(Math.max(0, at - 99), at + 1); past.push(s); at = past.length - 1; store()
  }
  function store() { try { localStorage.setItem(KEY, past[at]) } catch {} app.changed(); $('undo').disabled = at < 1; $('redo').disabled = at >= past.length - 1 }
  function travel(d) {
    if (drag || !past[at + d]) return
    const keep = sel && items.indexOf(sel); at += d; select(null); [...items].forEach(drop); JSON.parse(past[at]).forEach(make); store()
    if (keep !== null && items[keep]) select(items[keep])
  }

  // ---- geometry queries (static shell of the flat)
  function ground(f, x, z) {
    if (!walk[f]) return null
    ray.set(new THREE.Vector3(x, LEVEL[f] + .25, z), DOWN); ray.far = .5
    const h = ray.intersectObjects(walk[f], false)[0]; return h && Math.abs(h.point.y - LEVEL[f]) < .05 ? h.point.y : null
  }
  function reach(f, o, d, far) { ray.set(o, d); ray.far = far; return ray.intersectObjects(wall[f], false)[0] }
  // nearest wall distance from the piece's centre line along local axis `a` (0 x, 1 z), sign s
  function gap(it, x, y, z, a, s) {
    const c = Math.cos(it.r * rad), n = Math.sin(it.r * rad), X = new THREE.Vector3(c, 0, -n), Z = new THREE.Vector3(n, 0, c)
    const d = (a ? Z : X).clone().multiplyScalar(s), side = a ? X : Z, half = (a ? it.w : it.d) / 2 * .96, lo = y + it.e + .06
    let best = Infinity
    for (const h of [lo, Math.max(lo, y + Math.min(it.e + it.h, 2.6) - .04)]) for (const t of [-1, 0, 1]) {
      const o = new THREE.Vector3(x, h, z)
      if (t) { const u = side.clone().multiplyScalar(t), b = reach(it.f, o, u, half); o.addScaledVector(u, b ? Math.max(0, b.distance - .01) : half) }
      best = Math.min(best, reach(it.f, o, d, 4)?.distance ?? Infinity)
    }
    return best
  }
  const snapDist = .09
  function settle(it, x, z, snap) {   // returns a legal position near (x, z), or null when that is off the floor
    const c = Math.cos(it.r * rad), n = Math.sin(it.r * rad), half = [it.w / 2, it.d / 2]
    const go = (a, v) => { if (a) { x += n * v; z += c * v } else { x += c * v; z -= n * v } }
    let y = ground(it.f, x, z); if (y === null) return null
    if (snap && !CATALOG[it.t].flat) for (const a of [0, 1]) {
      let best = null
      for (const o of items) {
        const turn = mod(o.r - it.r + 45, 90) - 45
        if (o === it || o.f !== it.f || CATALOG[o.t].flat || Math.abs(turn) > .6) continue
        const q = Math.round(mod(o.r - it.r, 360) / 90) % 2, oh = q ? [o.d / 2, o.w / 2] : [o.w / 2, o.d / 2], dx = o.x - x, dz = o.z - z, p = [c * dx - n * dz, n * dx + c * dz]
        if (Math.abs(p[1 - a]) > half[1 - a] + oh[1 - a] + .12) continue
        for (const v of [p[a] - oh[a] - half[a], p[a] + oh[a] + half[a], p[a] - oh[a] + half[a], p[a] + oh[a] - half[a]]) if (Math.abs(v) < snapDist && (best === null || Math.abs(v) < Math.abs(best))) best = v
      }
      if (best !== null) go(a, best)
    }
    for (let i = 0; i < 2; i++) for (const a of [1, 0]) {
      const p = gap(it, x, y, z, a, 1) - half[a], m = gap(it, x, y, z, a, -1) - half[a], E = 1e-4
      if (p + m < 0) go(a, (p - m) / 2)
      else if (p < E) go(a, p - E); else if (m < E) go(a, E - m)
      else if (snap === 'new' && a && m < .4) go(a, E - m)                 // fresh pieces reach for the wall behind them
      else if (snap && !CATALOG[it.t].flat && Math.min(p, m) < snapDist) go(a, p < m ? p - E : E - m)
    }
    return ground(it.f, x, z) === null ? null : [x, z]
  }
  function moveTo(it, x, z, snap = true) {
    for (const [a, b] of [[x, z], [x, it.z], [it.x, z]]) { const p = settle(it, a, b, snap); if (p) { [it.x, it.z] = p; pose(it); return true } }
    return false
  }
  function backToWall(it, x, z) {   // turn a fresh piece so that its back faces the closest wall
    const y = LEVEL[it.f] + 1.2; let best = null
    for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2, h = reach(it.f, new THREE.Vector3(x, y, z), new THREE.Vector3(Math.sin(a), 0, Math.cos(a)), 5); if (h && (!best || h.distance < best.distance)) best = h }
    if (best) { const n = best.face.normal.clone().transformDirection(best.object.matrixWorld); if (Math.abs(n.y) < .1) it.r = mod(Math.round(Math.atan2(n.x, n.z) / rad * 10) / 10, 360) }
  }

  // ---- pointer
  function cast(e) { ndc.set(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2); ray.setFromCamera(ndc, camera); ray.far = Infinity }
  const shown = () => items.filter(i => floors[i.f].on)
  function level(e, y) { cast(e); const t = (y - ray.ray.origin.y) / ray.ray.direction.y; return t > 0 && t < 200 ? ray.ray.at(t, new THREE.Vector3()) : null }
  function hit(e) {   // what is under the pointer: the knob, a piece, or nothing
    cast(e)
    if (mark.visible) {
      const near = e.pointerType === 'mouse' ? 13 : 24, q = new THREE.Vector3(); let best = null
      for (const c of [{ g: knob, r: 5 }, ...arrows]) {
        if (!c.g.visible) continue
        c.g.getWorldPosition(q).project(camera); const d = Math.hypot((q.x + 1) / 2 * innerWidth - e.clientX, (1 - q.y) / 2 * innerHeight - e.clientY) - (c.r ?? 0)
        if (q.z < 1 && d < near && (!best || d < best.d)) best = { d, c }
      }
      if (best) return best.c.g === knob ? { knob: true } : { arrow: best.c }
    }
    const w = ray.intersectObjects(Object.values(floors).filter(f => f.on).map(f => f.group), true).find(h => !h.object.material.userData.glass), far = (w?.distance ?? 1e9) + .02
    const list = shown(); let best = null
    for (const loose of [false, true]) {
      for (const it of list) { const h = ray.intersectObjects(loose ? [it.proxy] : it.mesh.filter(m => m.visible), false)[0]; if (h && h.distance < far && (!best || h.distance < best.d)) best = { it, d: h.distance, p: h.point } }
      if (best) return best
    }
    return null
  }
  // ---- pulling a face
  const least = (it, k) => k === 'h' && CATALOG[it.t].flat ? .005 : Math.max(MIN, CATALOG[it.t][k] * .25)
  function along(e, o, a) {   // where the pointer is on the line o + t·a
    cast(e); const w = o.clone().sub(ray.ray.origin), d = ray.ray.direction, b = a.dot(d), den = 1 - b * b
    return den < .004 ? null : (b * d.dot(w) - a.dot(w)) / den
  }
  function pullFrom(e, { a, s, dir, g }) {
    const it = sel, k = DIM[a], n0 = it[k], axis = dir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), it.r * rad), o = g.getWorldPosition(new THREE.Vector3()), c = Math.cos(it.r * rad), n = Math.sin(it.r * rad)
    let hi = MAX; const marks = []
    if (a === 2) hi = Math.max(n0, 2.65 - it.e)
    else {
      hi = Math.min(MAX, n0 + Math.max(0, gap(it, it.x, ground(it.f, it.x, it.z) ?? LEVEL[it.f], it.z, a, s) - n0 / 2 - 1e-4)); marks.push(hi)
      for (const q of items) {   // faces of pieces standing next to it
        const turn = mod(q.r - it.r + 45, 90) - 45; if (q === it || q.f !== it.f || CATALOG[q.t].flat || Math.abs(turn) > .6) continue
        const swap = Math.round(mod(q.r - it.r, 360) / 90) % 2, h = swap ? [q.d / 2, q.w / 2] : [q.w / 2, q.d / 2], dx = q.x - it.x, dz = q.z - it.z, p = [c * dx - n * dz, n * dx + c * dz]
        if (Math.abs(p[1 - a]) < [it.w, it.d][1 - a] / 2 + h[1 - a] + .12) marks.push(n0 / 2 + s * p[a] - h[a], n0 / 2 + s * p[a] + h[a])
      }
    }
    return { a, s, k, n0, axis, o, hi, marks, x: it.x, z: it.z, t0: along(e, o, axis), arrow: g }
  }
  function pull(e, it, p) {
    const t = along(e, p.o, p.axis); if (t === null || p.t0 === null) return
    const lo = least(it, p.k); let n = p.n0 + t - p.t0, m = p.marks.filter(v => v >= lo && v <= p.hi + 1e-6 && Math.abs(v - n) < .04).sort((a, b) => Math.abs(a - n) - Math.abs(b - n))[0]
    n = m === undefined ? Math.round(n * 100) / 100 : Math.floor(m * 1000 + .2) / 1000
    n = Math.min(Math.floor(p.hi * 1000 + .2) / 1000, Math.max(lo, n)); if (n === it[p.k]) return hot(p.k, p.arrow)
    const s = p.a === 2 ? 0 : (n - p.n0) / 2, x = p.x + p.axis.x * s, z = p.z + p.axis.z * s; if (ground(it.f, x, z) === null) return
    it[p.k] = n; it.x = x; it.z = z; shape(it); pose(it); numbers(); hot(p.k, p.arrow)
  }
  const bubble = $('size')
  function hot(k, g) {   // light up the matching number, and show it next to the arrow while pulling
    for (const i in dims) dims[i].parentNode.classList.toggle('hot', i === k)
    bubble.hidden = !g; if (!g) return
    frame(); const q = g.getWorldPosition(new THREE.Vector3()).project(camera); bubble.textContent = Math.round(sel[k] * 1000)
    bubble.style.transform = `translate(${(q.x + 1) / 2 * innerWidth}px,${(1 - q.y) / 2 * innerHeight - 24}px) translate(-50%,-100%)`
  }
  const grabAt = (it, p) => { drag = { it, y: p.y, dx: it.x - p.x, dz: it.z - p.z, px: null, live: false } }
  canvas.addEventListener('pointerdown', e => {
    if (drag) { e.stopImmediatePropagation(); return }
    if (!on || e.button || app.busy()) return
    const h = hit(e); if (!h) return
    if (h.it && e.pointerType !== 'mouse' && h.it !== sel) return      // touch: tap selects first, then drag
    e.stopImmediatePropagation(); e.preventDefault(); canvas.focus({ preventScroll: true }); document.activeElement !== canvas && document.activeElement?.blur()
    if (h.knob) { const p = level(e, sel.node.position.y - sel.e); drag = { it: sel, turn: true, off: p ? sel.r - Math.atan2(p.x - sel.x, p.z - sel.z) / rad : 0 } }
    else if (h.arrow) drag = { it: sel, pull: pullFrom(e, h.arrow) }
    else { select(h.it); grabAt(h.it, h.p) }
    drag.id = e.pointerId; drag.px = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); canvas.style.cursor = 'grabbing'
  }, true)
  addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return
    if (drag.fresh) return carry(e)
    if (!drag.live && Math.hypot(e.clientX - drag.px[0], e.clientY - drag.px[1]) < 4) return
    drag.live = true; const it = drag.it
    if (drag.pull) return pull(e, it, drag.pull)
    if (drag.turn) {
      const p = level(e, it.node.position.y - it.e); if (!p) return
      let a = mod(Math.atan2(p.x - it.x, p.z - it.z) / rad + drag.off, 360), best = null
      for (const s of [0, SKEW[it.f]]) for (let k = 0; k < 360; k += s ? 90 : 15) { const d = mod(a - k - s + 180, 360) - 180; if (Math.abs(d) < 4 && (best === null || Math.abs(d) < Math.abs(best))) best = d }
      it.r = mod(best === null ? Math.round(a) : Math.round((a - best) * 10) / 10, 360); moveTo(it, it.x, it.z, false) || pose(it); numbers()
      return
    }
    const p = level(e, drag.y); if (!p) return
    if (moveTo(it, p.x + drag.dx, p.z + drag.dz)) return
    const other = it.f === 'lower' ? 'upper' : 'lower', dy = LEVEL[other] - LEVEL[it.f]; if (!floors[other].on) return
    const q = level(e, drag.y + dy); if (!q || ground(other, q.x + drag.dx, q.z + drag.dz) === null) return
    const was = it.f; it.f = other; if (moveTo(it, q.x + drag.dx, q.z + drag.dz)) drag.y += dy; else it.f = was
  })
  function finishDrag(e) {
    if (!drag || e.pointerId !== drag.id) return
    const d = drag; drag = null; canvas.style.cursor = ''; ghost.hidden = true; hot(null)
    if (d.fresh) { swiped = d.live; if (d.it) { select(d.it); commit() } }
    else if (d.live) commit()
    wake()
  }
  addEventListener('pointerup', finishDrag); addEventListener('pointercancel', finishDrag)

  // ---- new pieces
  const fresh = (t, f, x, z, r = 0) => { const k = CATALOG[t]; return { t, f, x, z, r, w: k.w, d: k.d, h: k.h, e: k.e, c: (recent[k.fam] ?? FINISHES[k.fam]).map(c => [...c]) } }
  function aimed(e, k) {   // a wall seen from inside a room, else the floor, else a near miss
    cast(e); let best = null
    for (const f of ['upper', 'lower']) if (floors[f].on) { const h = ray.intersectObjects(wall[f], false).find(h => !h.object.material.userData.glass); if (h && (!best || h.distance < best.h.distance)) best = { f, h } }
    if (best) {
      const n = best.h.face.normal.clone().transformDirection(best.h.object.matrixWorld), p = best.h.point.clone().addScaledVector(n, k.d / 2 + .03)
      if (Math.abs(n.y) < .1 && ground(best.f, p.x, p.z) !== null) return { f: best.f, p }
    }
    for (const slack of [0, .7]) for (const f of ['upper', 'lower']) { const p = floors[f].on && level(e, LEVEL[f]); if (p && closest(f, p, slack)) return { f, p } }
    return null
  }
  function closest(f, p, slack) {   // moves p onto the floor if it is within `slack` metres of it
    if (ground(f, p.x, p.z) !== null) return true
    for (let d = .1; d <= slack; d += .1) for (let i = 0; i < 16; i++) { const x = p.x + d * Math.cos(i * Math.PI / 8), z = p.z + d * Math.sin(i * Math.PI / 8); if (ground(f, x, z) !== null) { p.x = x; p.z = z; return true } }
    return false
  }
  function carry(e) {
    if (!drag.live && Math.hypot(e.clientX - drag.px[0], e.clientY - drag.px[1]) < 6) return
    drag.live = true
    const over = document.elementFromPoint(e.clientX, e.clientY) === canvas; let done = false
    const spot = over && aimed(e, CATALOG[drag.t])
    if (spot) {
      const { f, p } = spot
      const it = drag.it ?? make(fresh(drag.t, f, p.x, p.z)); drag.it = it; it.f = f
      if (CATALOG[it.t].wall) backToWall(it, p.x, p.z)
      const q = settle(it, p.x, p.z, CATALOG[it.t].wall ? 'new' : true); if (q) [it.x, it.z] = q; else { it.x = p.x; it.z = p.z }
      pose(it); done = true
    }
    if (!done && drag.it) { const it = drag.it; drag.it = null; drop(it) }
    ghost.hidden = done; ghost.style.transform = `translate(${e.clientX - 36}px,${e.clientY - 36}px)`
  }
  function auto(t) {   // tapped instead of dragged: first free spot near the middle of the view
    const c = narrow() || app.inside() ? { clientX: innerWidth / 2, clientY: innerHeight * .45 } : { clientX: innerWidth / 2, clientY: innerHeight / 2 }
    let f = null, p = null
    for (const n of ['upper', 'lower']) { const q = floors[n].on && level(c, LEVEL[n]); if (q && ground(n, q.x, q.z) !== null) { f = n; p = q; break } }
    if (!p) { f = floors.lower.on ? 'lower' : 'upper'; p = f === 'lower' ? new THREE.Vector3(2.4, 0, .2) : new THREE.Vector3(2.2, 0, 11.3) }
    const it = make(fresh(t, f, p.x, p.z)), R = Math.hypot(it.w, it.d) / 2, x0 = p.x, z0 = p.z
    const clash = (x, z) => items.some(o => o !== it && o.f === f && !CATALOG[o.t].flat && !CATALOG[t].flat && Math.hypot(o.x - x, o.z - z) < (R + Math.hypot(o.w, o.d) / 2) * .8)
    for (let i = 0; i < 160; i++) {
      const a = i * 2.4, r = .28 * Math.sqrt(i), q = settle(it, x0 + r * Math.cos(a), z0 + r * Math.sin(a), true)
      if (q && (!clash(...q) || i === 159)) { [it.x, it.z] = q; break }
    }
    pose(it); return it
  }

  // ---- interface
  const tray = $('tray'), card = $('card'), ghost = $('ghost'), dims = Object.fromEntries(['w', 'd', 'h', 'e', 'r'].map(k => [k, $('dim-' + k)]))
  function fillTray() {
    if (tray.childElementCount) return
    const todo = []
    for (const g of GROUPS) {
      const box = document.createElement('div'); tray.append(box)
      for (const t of g) {
        const b = document.createElement('button'), im = new Image(); b.setAttribute('aria-label', t); im.alt = ''; im.draggable = false; todo.push([im, t]); b.append(im); box.append(b)
        b.addEventListener('pointerdown', e => { if (e.button || drag) return; swiped = false; drag = { fresh: true, t, id: e.pointerId, px: [e.clientX, e.clientY], live: false }; ghost.src = im.src; if (e.pointerType === 'mouse') e.preventDefault(); b.hasPointerCapture(e.pointerId) && b.releasePointerCapture(e.pointerId) })
        b.addEventListener('click', () => { if (swiped) { swiped = false; return } select(auto(t)); commit() })   // tap or keyboard
      }
    }
    draw(todo); KINDS.forEach(ready)
  }
  const draw = async list => { for (const [im, id] of list) { im.src = await picture(id); await new Promise(requestAnimationFrame) } }
  const colors = COLORS.map(hex => {
    const b = document.createElement('button'); b.style.background = hex; b.setAttribute('aria-label', hex); b.onclick = () => dye(hex, null, true); $('colors').insertBefore(b, $('custom').parentNode); return b
  })
  const kinds = KINDS.map(k => { const b = document.createElement('button'), im = new Image(); im.alt = ''; b.append(im); b.setAttribute('aria-label', k); b.onclick = () => dye(null, k, true); $('kinds').append(b); return b })
  const slots = [0, 1, 2].map(i => { const b = $('slot-' + i); b.onclick = () => { slot = i; finishes(); pulse() }; return b })
  function dye(hex, kind, done) {
    if (!sel) return
    const c = sel.c[slot]; if (hex) c[0] = hex; if (kind) c[1] = kind
    recent[CATALOG[sel.t].fam] = sel.c.map(x => [...x]); paint(sel, slot); later(); if (done) commit()
  }
  $('custom').oninput = e => dye(e.target.value, null, false); $('custom').onchange = () => commit()
  function pulse() {   // show which part the slot controls
    const m = sel?.mats[slot]; if (!m) return
    m.emissive.set(0xffffff); tween(700, k => { m.emissiveIntensity = .55 * Math.sin(Math.PI * k); wake() }, () => m.emissive.set(0))
  }
  const cached = new Map(), chip = (c, k) => {
    if (!loaded(k)) { ready(k).then(s => s && sel && later()); return swatch([c, 'matte']) }
    const id = c + k; if (!cached.has(id)) { if (cached.size > 400) cached.clear(); cached.set(id, swatch([c, k])) } return cached.get(id) }
  let queued = false; const later = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; if (sel) finishes() }) } }
  function finishes() {
    const used = CATALOG[sel.t].used; if (!used.includes(slot)) slot = used[0]
    slots.forEach((b, i) => { b.hidden = !used.includes(i); b.setAttribute('aria-pressed', i === slot); b.firstElementChild.src = chip(...sel.c[i]) })
    const [hex, kind] = sel.c[slot]
    kinds.forEach((b, i) => { b.setAttribute('aria-pressed', KINDS[i] === kind); b.firstElementChild.src = chip(hex, KINDS[i]) })
    colors.forEach((b, i) => b.setAttribute('aria-pressed', COLORS[i] === hex)); $('custom').value = hex; $('custom').parentNode.classList.toggle('on', !COLORS.includes(hex))
  }
  function numbers(skip) { if (sel) for (const k in dims) if (dims[k] !== skip) dims[k].value = k === 'r' ? +sel.r.toFixed(1) : Math.round(sel[k] * 1000) }
  for (const k in dims) {
    const el = dims[k]
    el.oninput = () => {
      const v = parseFloat(el.value.replace(',', '.')); if (!sel || !isFinite(v)) return
      if (k === 'r') sel.r = mod(v, 360)
      else {
        const n = v / 1000, lo = k === 'e' ? 0 : least(sel, k); if (n < lo || n > (k === 'e' ? 2.6 : MAX)) return
        if (k === 'd') { const s = (n - sel.d) / 2; sel.x += Math.sin(sel.r * rad) * s; sel.z += Math.cos(sel.r * rad) * s }   // grow away from the back
        sel[k] = n; if (k !== 'e') shape(sel)
      }
      moveTo(sel, sel.x, sel.z, false) || pose(sel)
    }
    el.onchange = () => { numbers(); commit() }
    el.onfocus = () => el.select()
    el.onkeydown = e => {
      if (e.key === 'Enter' || e.key === 'Escape') { el.blur(); canvas.focus({ preventScroll: true }); e.stopPropagation() }
      const s = { ArrowUp: 1, ArrowDown: -1 }[e.key]; if (!s) return
      e.preventDefault(); el.value = +(parseFloat(el.value) + s * (k === 'r' ? 1 : e.shiftKey ? 1 : 10)).toFixed(1); el.oninput()
    }
  }
  function outline() {
    mark.visible = on && !!sel && floors[sel.f].on; if (!mark.visible) return
    mark.position.copy(sel.node.position); mark.rotation.y = sel.r * rad; frameBox.scale.set(sel.w, sel.h, sel.d); frame()
  }
  function frame() {   // keep knob and arrows the same size on screen; runs before every render
    if (!mark.visible || !sel) return
    const w = sel.w / 2, d = sel.d / 2, q = new THREE.Vector3(), px = narrow() ? 1.25 : 1
    const size = (g, n) => { mark.updateMatrixWorld(); const k = camera.position.distanceTo(g.getWorldPosition(q)) * Math.tan(camera.fov * rad / 2) * 2 / innerHeight * n; g.scale.setScalar(k); return k }
    knob.position.set(w, .01 - sel.e, d); const k = size(knob, 13 * px), o = Math.max(.08, k * 1.15); knob.position.set(w + o, .01 - sel.e, d + o)
    for (const c of arrows) {
      c.g.visible = !(c.a === 2 && CATALOG[sel.t].flat); const y = c.a === 2 ? sel.h : sel.h / 2
      c.g.position.set(c.dir.x * w, y, c.dir.z * d); const s = size(c.g, 8.5 * px); c.g.position.addScaledVector(c.dir, s * 1.9)
    }
    mark.updateMatrixWorld()
  }
  function select(it) {
    if (sel !== it) { sel = it; if (it) { if (!CATALOG[it.t].used.includes(slot)) slot = CATALOG[it.t].used[0]; numbers(); finishes() } }
    panels(); outline(); hot(null); wake()
  }
  function panels() { document.body.classList.toggle('editing', on); tray.hidden = !on || (narrow() && !!sel); card.hidden = !on || !sel; $('undo').hidden = $('redo').hidden = !on; $('furnish').setAttribute('aria-pressed', on) }
  function toggle(v = !on) { if (!floors.lower) return; on = v; if (on) fillTray(); select(null); app.toggled(on) }
  const turn = () => { if (!sel) return; sel.r = mod(sel.r + 90, 360); moveTo(sel, sel.x, sel.z, false) || pose(sel); numbers(); commit() }
  const remove = () => { if (sel) { drop(sel); commit() } }
  function copy() {
    if (!sel) return
    const s = plain(sel), c = Math.cos(s.r * rad), n = Math.sin(s.r * rad)
    for (const k of [1, -1]) for (const a of [0, 1]) {   // right, in front, left, behind
      const m = (a ? s.d : s.w) * k + .0002 * k, x = s.x + (a ? n : c) * m, z = s.z + (a ? c : -n) * m; if (ground(s.f, x, z) === null) continue
      const it = make({ ...s, x, z }), q = settle(it, x, z, false)
      if (q && Math.hypot(q[0] - x, q[1] - z) < .05) { [it.x, it.z] = q; pose(it); select(it); commit(); return }
      drop(it)
    }
    const it = make({ ...s, x: s.x + .1, z: s.z + .1 }); moveTo(it, it.x, it.z, false); select(it); commit()
  }
  $('furnish').onclick = () => toggle(); $('undo').onclick = () => travel(-1); $('redo').onclick = () => travel(1)
  $('turn').onclick = turn; $('copy').onclick = copy; $('remove').onclick = remove; $('done').onclick = () => select(null)
  addEventListener('resize', panels)

  let nudging = 0
  addEventListener('keydown', e => {
    if (!on || drag || e.target.matches?.('input')) return
    const k = e.key.toLowerCase(), cmd = e.metaKey || e.ctrlKey, eat = () => { e.preventDefault(); e.stopImmediatePropagation() }
    if (cmd && k === 'z') { eat(); travel(e.shiftKey ? 1 : -1) } else if (cmd && k === 'y') { eat(); travel(1) }
    else if (cmd && k === 'd' && sel) { eat(); copy() }
    else if (k === 'escape') { eat(); sel ? select(null) : toggle(false) }
    else if (cmd || !sel) return
    else if (k === 'delete' || k === 'backspace') { eat(); remove() }
    else if (k === 'r') { eat(); turn() }
    else if (/^arrow/.test(k)) {
      eat(); const f = camera.getWorldDirection(new THREE.Vector3()), up = Math.abs(f.y) > .999 ? new THREE.Vector3(0, 0, -1) : f.setY(0), a = Math.round(Math.atan2(up.x, up.z) / rad / 90) * 90 * rad
      const F = [Math.round(Math.sin(a)), Math.round(Math.cos(a))], s = e.shiftKey ? .001 : .01, [i, j] = { arrowup: [1, 0], arrowdown: [-1, 0], arrowright: [0, 1], arrowleft: [0, -1] }[k]
      moveTo(sel, sel.x + (F[0] * i - F[1] * j) * s, sel.z + (F[1] * i + F[0] * j) * s, false); clearTimeout(nudging); nudging = setTimeout(commit, 400)
    }
  }, true)

  return {
    frame,
    get on() { return on }, get selected() { return !!sel },
    insets: () => !on ? { l: 0, r: 0, b: 0 } : narrow() ? { l: 0, r: 0, b: 236 } : { l: 250, r: 250, b: 0 },
    hover(e) { if (!on) return null; if (drag) return 'grabbing'; const h = hit(e); hot(h?.arrow ? DIM[h.arrow.a] : null)
      if (h?.arrow) { const p = h.arrow.g.getWorldPosition(new THREE.Vector3()), q = p.clone().addScaledVector(h.arrow.dir.clone().applyQuaternion(mark.quaternion), .1).project(camera); p.project(camera)
        return ['ew-resize', 'nesw-resize', 'ns-resize', 'nwse-resize'][Math.round(mod(Math.atan2((q.y - p.y) * innerHeight, (q.x - p.x) * innerWidth) / Math.PI, 1) * 4) % 4] }
      return h ? 'move' : null },
    click(e) { if (!on) return false; const h = hit(e); if (h?.it) { select(h.it); return true } if (sel) { select(null); return true } return false },
    blocks(r, far) { const was = [r.near, r.far]; r.far = far - .01; const h = r.intersectObjects(shown().filter(i => !CATALOG[i.t].flat).flatMap(i => i.mesh.filter(m => m.visible)), false).length; [r.near, r.far] = was; return h > 0 },
    fade(f, k, y) {
      rooms[f].position.y = y; rooms[f].visible = k > 0
      for (const it of items) if (it.f === f) { for (const m of it.mats) { const t = k < 1 || m.userData.glass; if (m.transparent !== t) { m.transparent = t; m.needsUpdate = true } m.opacity = m.userData.o * k } it.mesh.forEach((m, i) => { m.castShadow = k > .5 && !it.mats[i].userData.glass }); it.shade.visible = k === 1 && it.e < .3 && !CATALOG[it.t].flat }
      if (sel?.f === f && k < 1) { if (!floors[f].on) select(null); mark.visible = false } else if (sel?.f === f) outline()
    },
    get items() { return items.map(plain) },
    load(shared) {   // shared: pieces from a link, shown instead of one's own
      for (const f in rooms) { walk[f] = []; wall[f] = []; floors[f].group.updateMatrixWorld(true); floors[f].group.traverse(o => { if (o.isMesh) (o.userData.walk ? walk : app.isStatic(o) ? wall : { [f]: [] })[f].push(o) }) }
      let saved = []; try { saved = JSON.parse(localStorage.getItem(KEY)) ?? [] } catch {}
      saved = Array.isArray(saved) ? saved.filter(sane) : []
      ;(shared ? shared.filter(sane) : saved).forEach(s => { make(s); if (s.t !== 'rug') recent[CATALOG[s.t].fam] = s.c.map(c => [...c]) })   // a new rug starts as tatami
      // own layout stays in storage until something is changed here, and one undo away after that
      const own = JSON.stringify(saved), now = JSON.stringify(items.map(plain)); past = shared && saved.length && own !== now ? [own, now] : [now]; at = past.length - 1; $('undo').disabled = !at; $('redo').disabled = true; $('furnish').hidden = false
    }
  }
}
