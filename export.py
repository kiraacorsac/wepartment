# Blender -b model.blend -P export.py -- out.glb   (never saves the .blend)
import bpy, sys, numpy as np
out = sys.argv[sys.argv.index('--') + 1]
for m in bpy.data.materials:          # plain PBR, single sided
    if not m.node_tree: continue
    nt = m.node_tree
    p = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    o = next((n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'), None)
    if p and o: nt.links.new(p.outputs[0], o.inputs[0])
    m.use_backface_culling = True
S = bpy.context.scene
root = {}
for k in ('lower', 'upper'):
    root[k] = bpy.data.objects.new(k, None); S.collection.objects.link(root[k])
bpy.context.view_layer.update()
n = 0
for c in list(bpy.data.collections):
    if c.hide_viewport: continue
    k = 'upper' if c.name.startswith(('Upper', 'Terrace')) else 'lower'
    for o in list(c.objects):
        if o.type not in ('MESH', 'CURVE') or not o.visible_get(): continue
        old = o.name.lower(); o['walk'] = old.startswith('floor') or any(w in old for w in ('threshold', 'treads', 'terrace slab', 'loggia slab', 'sill'))
        if o.parent is None: o.parent = root[k]
        n += 1; o.name = f'm{n}'; o.data.name = f'm{n}'; o.select_set(True)
# ---- bake sky light + bounces, one atlas per floor, each floor on its own; doors move, so they are left out
import os
S.render.engine = 'CYCLES'; S.cycles.samples = 1200
try:
    pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'METAL'; pr.get_devices()
    for d in pr.devices: d.use = True
    S.cycles.device = 'GPU'
except Exception as e: print(e)
w = bpy.data.worlds.new('sky'); S.world = w
if not w.node_tree: w.use_nodes = True
b = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND'); b.inputs[0].default_value = (1, 1, 1, 1); b.inputs[1].default_value = 1
bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, -.36)); ground = bpy.context.object
def top(o):
    while o.parent: o = o.parent
    return o.name
for o in S.objects:
    if o.type == 'FONT': o.hide_render = True
meshes = [o for o in S.objects if o.type == 'MESH' and o is not ground]
for k in ('lower', 'upper'):
    px = 2048; img = bpy.data.images.new(k, px, px, float_buffer=True)
    for o in meshes: o.hide_render = top(o) != k or 'closed_deg' in o or (o.parent and 'closed_deg' in o.parent)
    todo = [o for o in meshes if not o.hide_render and o.data.materials[0].name not in ('Metal', 'Glass', 'Window frame')]
    for o in meshes:
        if 'Glass' in [m.name for m in o.data.materials]: o.hide_render = True
    bpy.ops.object.select_all(action='DESELECT')
    for o in todo:
        o.select_set(True); o['baked'] = True
        while o.data.uv_layers: o.data.uv_layers.remove(o.data.uv_layers[0])
        o.data.uv_layers.new(name='light')
        for m in o.data.materials:
            n = m.node_tree.nodes.get('bake') or m.node_tree.nodes.new('ShaderNodeTexImage'); n.name = 'bake'; n.image = img; m.node_tree.nodes.active = n
    bpy.context.view_layer.objects.active = todo[0]
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=.005); bpy.ops.object.mode_set(mode='OBJECT')
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, margin=4, use_clear=True)
    a = np.array(img.pixels[:], dtype=np.float32).reshape(px, px, 4)       # edge-preserving smoothing
    c = np.clip(a[..., :3], 0, 1)
    nb = [(0, 1), (0, -1), (1, 0), (-1, 0)]
    hole = c.mean(2) < .02                                                 # faces buried in other walls
    for _ in range(1): hole = hole | np.any([np.roll(hole, d, (0, 1)) for d in nb], 0)
    for _ in range(8):                                                     # grow lit edges outwards over them
        num = sum(np.roll(c * ~hole[..., None], d, (0, 1)) for d in nb); den = sum(np.roll(~hole, d, (0, 1)).astype(np.float32) for d in nb)
        fill = hole & (den > 0); c[fill] = num[fill] / den[fill][:, None]; hole = hole & ~fill
    for step in (1, 2, 3, 1):
        g = c.mean(2); num = np.zeros_like(c); den = np.zeros_like(g)
        for dy in range(-2, 3):
            for dx in range(-2, 3):
                q = np.roll(c, (dy*step, dx*step), (0, 1)); wt = np.exp(-((q.mean(2) - g) / .045) ** 2)
                num += q * wt[..., None]; den += wt
        c = num / den[..., None]
    a[..., :3] = c; img.pixels.foreach_set(a.ravel()); img.update()
    S.render.image_settings.file_format = 'JPEG'; S.render.image_settings.quality = 95; S.view_settings.view_transform = 'Standard'
    img.save_render(os.path.join(os.path.dirname(out), k + '.jpg'), scene=S)
    print('baked', k, len(todo))
for m in bpy.data.materials:
    if m.node_tree and m.node_tree.nodes.get('bake'): m.node_tree.nodes.remove(m.node_tree.nodes['bake'])
bpy.ops.object.select_all(action='DESELECT')
for o in meshes + list(root.values()): o.select_set(True)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_extras=True, export_apply=True, export_animations=False, export_texcoords=True)
print('exported', n)
