import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js'

import { createEditor } from './editor.js'
import { pack, unpack } from './share.js'

const $ = id => document.getElementById(id)
const canvas = document.querySelector('canvas')
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
const EYE = 1.6, AIR = 0xb9c4c6

let renderer
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true }) }
catch (e) { document.body.classList.add('flat'); canvas.remove(); throw e }
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
renderer.shadowMap.enabled = true
renderer.toneMapping = THREE.NeutralToneMapping

const scene = new THREE.Scene()
scene.background = new THREE.Color(AIR)
// what shiny things reflect: a blurred photograph of a loft, its window on the side of the living-room windows
let loft = null, env = null
const envFor = r => { const p = new THREE.PMREMGenerator(r), t = loft ? p.fromEquirectangular(loft) : p.fromScene(new RoomEnvironment(), .04); p.dispose(); return t.texture }
const sun = new THREE.DirectionalLight(0xfff0dc, 2.6)
sun.position.set(13, 17, 12); sun.target.position.set(2, 1, 5)
sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); sun.shadow.radius = 3
Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 1, far: 50 })
sun.shadow.bias = -.0002; sun.shadow.normalBias = .015
scene.add(sun, sun.target)
const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.ShadowMaterial({ opacity: .16 }))
ground.rotation.x = -Math.PI / 2; ground.position.y = -.36; ground.receiveShadow = true; scene.add(ground)
const ring = new THREE.Mesh(new THREE.RingGeometry(.15, .18, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff }))
ring.visible = false; scene.add(ring)

const camera = new THREE.PerspectiveCamera(28, 1, .5, 300)
const orbit = new OrbitControls(camera, canvas)
orbit.enableDamping = !calm; orbit.maxPolarAngle = 1.5; orbit.minDistance = 4; orbit.maxDistance = 90
orbit.autoRotate = !calm; orbit.autoRotateSpeed = .5
orbit.addEventListener('start', () => { orbit.autoRotate = false })
orbit.addEventListener('change', wake)

const floors = {}, doors = []
let inside = false, yaw = 0, pitch = 0, home = null, tweens = [], dirty = true, last = 0
const keys = new Set()
function wake() { dirty = true }

function tween(ms, step, done) {
  const t = { at: performance.now(), ms: calm ? 1 : ms, step, done }
  tweens.push(t); wake(); return t
}
const ease = t => t < .5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2

// ---- framing
const DIR = (innerWidth < innerHeight ? new THREE.Vector3(.38, 1.05, .8) : new THREE.Vector3(.72, .95, .62)).normalize()
const probe = new THREE.PerspectiveCamera()
function frame(dir) {   // fit the visible floors into the part of the screen above the buttons
  const pts = Object.values(floors).filter(f => f.on).flatMap(f => f.pts), target = new THREE.Box3().setFromPoints(pts).getCenter(new THREE.Vector3())
  const pad = edit.insets(), L = -1 + 2 * pad.l / innerWidth + .12, R = 1 - 2 * pad.r / innerWidth - .12, LO = -1 + 2 * (176 + pad.b) / innerHeight, HI = .9, ty = Math.tan(THREE.MathUtils.degToRad(14)), v = new THREE.Vector3()
  probe.fov = 28; probe.aspect = camera.aspect; probe.updateProjectionMatrix(); let d = 30
  for (let i = 0; i < 12; i++) {
    probe.position.copy(target).addScaledVector(dir, d); probe.lookAt(target); probe.updateMatrixWorld()
    let a = 9, b = -9, c = 9, e = -9
    for (const p of pts) { v.copy(p).project(probe); a = Math.min(a, v.x); b = Math.max(b, v.x); c = Math.min(c, v.y); e = Math.max(e, v.y) }
    const r = new THREE.Vector3().setFromMatrixColumn(probe.matrixWorld, 0), u = new THREE.Vector3().setFromMatrixColumn(probe.matrixWorld, 1)
    target.addScaledVector(r, ((a + b) / 2 - (L + R) / 2) * d * ty * probe.aspect).addScaledVector(u, ((c + e) / 2 - (LO + HI) / 2) * d * ty)
    d *= Math.max((b - a) / (R - L), (e - c) / (HI - LO))
  }
  return { target, pos: target.clone().addScaledVector(dir, d) }
}
function glide(to) {
  const p = camera.position.clone(), t = orbit.target.clone()
  tween(900, k => { camera.position.lerpVectors(p, to.pos, k); orbit.target.lerpVectors(t, to.target, k) })
}

// ---- floors
function setFloor(name, on, move = true) {
  const f = floors[name]; if (f.on === on) return
  f.on = on; $(name).setAttribute('aria-pressed', on)
  tweens = tweens.filter(t => t !== f.tw)
  const from = f.k, to = on ? 1 : 0
  f.group.visible = true
  f.tw = tween(700, k => {
    f.k = from + (to - from) * k
    f.group.position.y = (name === 'upper' ? 1 : -1) * (1 - f.k) * 1.5
    for (const m of f.mats) { const faded = f.k < 1; if (m.transparent !== (faded || m.userData.glass)) { m.transparent = faded || m.userData.glass; m.needsUpdate = true } m.opacity = m.userData.o * f.k }
    f.group.traverse(o => { if (o.isMesh) o.castShadow = o.userData.cast && f.k > .5 })
    edit.fade(name, f.k, f.group.position.y)
  }, () => { f.group.visible = on })
  if (move) glide(frame(camera.position.clone().sub(orbit.target).normalize()))
}
for (const n of ['upper', 'lower']) $(n).onclick = () => {
  orbit.autoRotate = false
  const other = n === 'upper' ? 'lower' : 'upper'
  if (floors[n].on && !floors[other].on) setFloor(other, true)
  else setFloor(n, !floors[n].on)
}

// ---- walking
function aim() { camera.rotation.set(pitch, yaw, 0, 'YXZ'); wake() }
function stepTo(p) {
  const from = camera.position.clone(), to = p.clone(); to.y += EYE
  if (!inside) {
    home = { pos: from.clone(), target: orbit.target.clone() }
    inside = true; camera.near = .05; orbit.enabled = orbit.autoRotate = false; canvas.focus({ preventScroll: true })
    setFloor('upper', true, false); setFloor('lower', true, false)
    $('upper').hidden = $('lower').hidden = true; $('out').hidden = false
    const e = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ'), p0 = e.x, y0 = e.y; let dy = open(to) - y0; dy = Math.atan2(Math.sin(dy), Math.cos(dy))
    tween(1500, k => { camera.position.lerpVectors(from, to, k); pitch = p0 * (1 - k); yaw = y0 + dy * k; camera.fov = 28 + fovIn() * k - 28 * k; camera.updateProjectionMatrix(); aim() })
  } else tween(650, k => { camera.position.lerpVectors(from, to, k) })
}
function open(p) {   // the direction with the longest view across the room
  const N = 24, d = []
  for (let i = 0; i < N; i++) {
    ray.set(p, new THREE.Vector3(0, 0, -1).applyAxisAngle(camera.up, i / N * 2 * Math.PI)); ray.far = 9
    d.push(ray.intersectObjects(Object.values(floors).map(f => f.group), true)[0]?.distance ?? 5)
  }
  const score = i => d[i] + .8 * (d[(i + 1) % N] + d[(i + N - 1) % N]) + .5 * (d[(i + 2) % N] + d[(i + N - 2) % N])
  return [...d.keys()].reduce((a, b) => score(b) > score(a) ? b : a) / N * 2 * Math.PI
}
const fovIn = () => camera.aspect < 1 ? 80 : 62
function leave() {
  if (!inside || tweens.length) return
  home = frame(home.pos.clone().sub(home.target).normalize())
  const from = camera.position.clone(), q = camera.quaternion.clone(), fov = camera.fov
  const q1 = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(home.pos, home.target, camera.up))
  $('out').hidden = true; $('upper').hidden = $('lower').hidden = false
  tween(1300, k => {
    camera.position.lerpVectors(from, home.pos, k); camera.quaternion.slerpQuaternions(q, q1, k)
    camera.fov = fov + (28 - fov) * k; camera.updateProjectionMatrix()
  }, () => { inside = false; camera.near = .5; camera.updateProjectionMatrix(); orbit.target.copy(home.target); orbit.enabled = true; orbit.update() })
}
$('out').onclick = leave

const ray = new THREE.Raycaster(), v = new THREE.Vector2()
const solid = () => Object.values(floors).filter(f => f.on).map(f => f.group)
function pick(e) {
  v.set(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2)
  ray.setFromCamera(v, camera); ray.far = Infinity
  const h = ray.intersectObjects(solid(), true).find(h => !h.object.material.userData.glass)
  if (!h) return {}
  if (edit.blocks(ray, h.distance)) return {}
  for (let o = h.object; o; o = o.parent) if (o.userData.door) return { door: o.userData.door }
  if (h.object.userData.walk && h.face.normal.y > .9) return { spot: h.point }
  return {}
}
function swing(d) {
  d.open = !d.open; const a = d.node.rotation.y, b = d.open ? d.a1 : d.a0
  tween(700, k => { d.node.rotation.y = a + (b - a) * k }); link()
}

// ---- the link that carries everything
let built = ''   // the doors as they are in the model
const ajar = () => doors.map(d => d.open)
function link() {
  const items = edit.items, plain = !items.length && ajar().join() === built, url = location.origin + location.pathname + (plain ? '' : '#' + pack(items, ajar()))
  try { history.replaceState(null, '', url) } catch {}   // Safari limits how often
  $('url').value = url; $('link').classList.remove('copied')
}
$('link').onclick = async () => {
  const u = $('url'); u.focus({ preventScroll: true }); u.setSelectionRange(0, u.value.length)
  let ok = true; try { await navigator.clipboard.writeText(u.value) } catch { ok = document.execCommand('copy') }
  if (ok) { $('link').classList.add('copied'); clearTimeout(link.t); link.t = setTimeout(() => $('link').classList.remove('copied'), 1600) }
}
addEventListener('hashchange', () => location.reload())   // another link pasted into an open page

const edit = createEditor({
  scene, camera, canvas, renderer, get env() { return env }, envFor, floors, wake, tween,
  changed: link, inside: () => inside, busy: () => tweens.length > 0,
  isStatic: o => { for (let p = o; p; p = p.parent) if (p.userData.door) return false; return !o.userData.walk },
  toggled(on) {
    orbit.autoRotate = false
    if (inside) return
    const dir = camera.position.clone().sub(orbit.target).normalize()
    if (on) { const a = Math.atan2(dir.x, dir.z), t = Math.min(Math.acos(dir.y), .5); dir.set(Math.sin(t) * Math.sin(a), Math.cos(t), Math.sin(t) * Math.cos(a)) }
    glide(frame(dir))
  }
})
const ptr = new Map(); let moved = 0
canvas.addEventListener('pointerdown', e => {
  ptr.set(e.pointerId, [e.clientX, e.clientY]); moved = ptr.size > 1 ? 99 : 0
  if (inside) canvas.setPointerCapture(e.pointerId)
})
canvas.addEventListener('pointermove', e => {
  const p = ptr.get(e.pointerId)
  if (p) {
    const dx = e.clientX - p[0], dy = e.clientY - p[1]; moved += Math.abs(dx) + Math.abs(dy); p[0] = e.clientX; p[1] = e.clientY
    if (inside && !tweens.length && ptr.size === 1) { const s = THREE.MathUtils.degToRad(camera.fov) / innerHeight; yaw += dx * s; pitch = THREE.MathUtils.clamp(pitch + dy * s, -1.4, 1.4); aim() }
    if (moved > 6 && ring.visible) { ring.visible = false; wake() }
  } else if (e.pointerType === 'mouse' && floors.lower && !tweens.length) {
    const grab = edit.hover(e), h = grab ? {} : pick(e), was = ring.visible
    if (edit.on && !(inside && !edit.selected)) h.spot = null
    canvas.style.cursor = grab || (h.door || h.spot ? 'pointer' : 'grab')
    ring.visible = !!h.spot
    if (h.spot) { ring.position.copy(h.spot); ring.position.y += .012 }
    if (was || ring.visible) wake()
  }
})
addEventListener('pointerup', e => {
  if (!ptr.delete(e.pointerId) || moved > 6 || e.target !== canvas || tweens.length || !floors.lower) return
  ring.visible = false
  if (edit.click(e)) return
  const h = pick(e)
  if (edit.on && !inside) h.spot = null
  if (h.door) swing(h.door); else if (h.spot) stepTo(h.spot)
})
addEventListener('pointercancel', e => ptr.delete(e.pointerId))
canvas.addEventListener('pointerleave', () => { if (ring.visible) { ring.visible = false; wake() } })

addEventListener('keydown', e => {
  if (e.target.matches?.('input')) return
  if (e.key === 'Escape') leave()
  if (inside && !e.metaKey && !e.ctrlKey && /^(Arrow|Key[WASD])/.test(e.code)) { keys.add(e.code); e.preventDefault(); wake() }
})
addEventListener('keyup', e => keys.delete(e.code))
addEventListener('blur', () => keys.clear())
const has = (...k) => k.some(c => keys.has(c)) ? 1 : 0
function walk(dt) {
  if (!inside || !keys.size || tweens.length) return
  yaw += (has('ArrowLeft') - has('ArrowRight')) * 1.6 * dt
  const f = has('ArrowUp', 'KeyW') - has('ArrowDown', 'KeyS'), s = has('KeyD') - has('KeyA')
  if (f || s) {
    const dir = new THREE.Vector3(s, 0, -f).normalize().applyAxisAngle(camera.up, yaw)
    // slide along walls: try each axis on its own; waist-height ray stops at walls, downward ray finds the floor
    for (const ax of ['x', 'z']) {
      const d = new THREE.Vector3(); d[ax] = dir[ax]; const L = d.length(); if (L < .01) continue; d.normalize()
      const o = camera.position.clone(); o.y -= .5; ray.set(o, d); ray.far = .25 + L * 2 * dt
      if (ray.intersectObjects(solid(), true).some(h => !h.object.userData.walk)) continue
      const n = camera.position.clone().addScaledVector(d, L * 2 * dt)
      ray.set(n.clone().setY(n.y - .9), new THREE.Vector3(0, -1, 0)); ray.far = 1.3
      const g = ray.intersectObjects(solid(), true)[0]
      if (g && g.object.userData.walk) { camera.position.x = n.x; camera.position.z = n.z; camera.position.y += (g.point.y + EYE - n.y) * Math.min(1, dt * 12) }
    }
  }
  aim()
}

function size() {
  renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight
  if (inside) camera.fov = fovIn()
  camera.updateProjectionMatrix()
  if (floors.lower) {
    const f = frame(camera.position.clone().sub(orbit.target).normalize())
    if (!inside) { camera.position.copy(f.pos); orbit.target.copy(f.target) }
  }
  wake()
}
addEventListener('resize', size)

const tex = n => new THREE.TextureLoader().loadAsync(n + '.jpg').then(t => {
  t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; return t
})
const photo = new HDRLoader().loadAsync('textures/env.hdr').then(t => { t.mapping = THREE.EquirectangularReflectionMapping; loft = t }).catch(() => {})
Promise.all([new GLTFLoader().loadAsync('model.glb'), tex('lower'), tex('upper'), photo]).then(([g, lower, upper]) => {
  env = envFor(renderer)
  const light = { lower, upper }
  for (const name of ['lower', 'upper']) {
    const group = g.scene.getObjectByName(name), mats = new Map(), pts = []
    group.updateWorldMatrix(true, true)
    group.traverse(o => {
      const u = o.userData
      if (u.closed_deg !== undefined) {
        const r = Math.PI / 180, d = { node: o, a0: u.closed_deg * r, a1: (u.open_deg === u.closed_deg ? u.closed_deg + 90 : u.open_deg) * r }
        // keep the pose saved in the model
        const now = new THREE.Euler().setFromQuaternion(o.quaternion, 'YXZ').y
        const gap = a => Math.abs(Math.atan2(Math.sin(a - now), Math.cos(a - now)))
        d.open = gap(d.a1) < gap(d.a0); o.rotation.set(0, d.open ? d.a1 : d.a0, 0); u.door = d; doors.push(d)
      }
      if (!o.isMesh) return
      const b = new THREE.Box3().setFromObject(o)
      for (let i = 0; i < 8; i++) pts.push(new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z))
      const key = o.material.uuid + !!u.baked
      if (!mats.has(key)) {
        const m = o.material.clone(), glass = m.opacity < 1
        m.userData = { o: m.opacity, glass }; if (glass) m.depthWrite = false
        if (u.baked) { m.lightMap = light[name]; m.lightMapIntensity = Math.PI * .62 } else { m.envMap = env; m.envMapIntensity = .85 }
        mats.set(key, m)
      }
      o.material = mats.get(key); const glass = o.material.userData.glass
      o.castShadow = o.userData.cast = !glass; o.receiveShadow = !glass
    })
    floors[name] = { group, mats: [...mats.values()], on: true, k: 1, pts }
  }
  scene.add(g.scene); built = ajar().join()
  const shared = location.hash.length > 1 ? unpack(location.hash.slice(1)) : null
  if (shared?.doors.length === doors.length) doors.forEach((d, i) => { d.open = shared.doors[i]; d.node.rotation.y = d.open ? d.a1 : d.a0 })
  edit.load(shared?.items); link(); size()
  const f = frame(DIR); camera.position.copy(f.pos); orbit.target.copy(f.target); orbit.update()
  document.body.classList.add('ready'); wake()
}).catch(e => { document.body.classList.add('flat'); console.error(e) })

renderer.setAnimationLoop(now => {
  const dt = Math.min(.05, (now - last) / 1000); last = now
  for (const t of [...tweens]) {
    const k = Math.min(1, Math.max(0, (performance.now() - t.at) / t.ms)); t.step(ease(k)); dirty = true
    if (k === 1) { tweens = tweens.filter(x => x !== t); t.done?.() }
  }
  walk(dt)
  if (!inside) orbit.update(dt)
  if (dirty) { dirty = false; edit.frame(); renderer.render(scene, camera) }
  if (keys.size) dirty = true
})
size()
