# SPDX-License-Identifier: GPL-3.0-only
# Copyright (c) 2026 Danijel Markov (Paget96). Paget96 Garage. See NOTICE.
"""Render the car of Datalog's Drift scene: from a chase camera, every 2.5 degrees, its wheels on their own.

    blender -b -P tools/car/render_drift.py -- <car.fbx> <out dir> [--test] [--wheels]

--wheels: only the wheels (pack_drift.py takes the rest from the pack there is).

The model is not in this repo (its licence allows pictures of it, not passing the model on). tools/car/pack_drift.py
packs what this writes into renderer/prebuilt/garage_drift.bin, read by apps/p96_datalog/driftcar.js.

The car stands at the world's origin (the ground is z = 0, its middle over the origin) and turns; the camera and the
lights stay, and the lights are the same on both sides, so 0 to 180 degrees is enough: the other half is the mirror
image. Yaw 0 is seen from behind, a larger yaw turns the nose to the left. Per yaw:

    b_YYYY.png     the car without its front wheels, with its shadow on the ground (YYYY: tenths of a degree)
    r_YYYY.png     only the rear wheels, where the body leaves them in sight
    m_YYYY.png     where the paint is (white)
    t_YYYY.png     only the light of the tail lamps      k_YYYY.png     only the light of the brake lamps
    w_YYYY_SS.png  only the front wheels, turned by STEERS[SS] degrees (+ left), where the body leaves them in sight

The wheels are taken turning, blurred over one whole spoke: no spoke shows, only the light on them. rim.png is the wheel
from its side; driftcar.js puts its spokes into the blurred pictures, at any turn of the wheel and as blurred as its speed asks.
"""
import json
import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

W, H = 840, 560                          # px; pack_drift.py cuts each frame to what it holds
ELEV, DIST, TARGET_Z = 27.0, 9.0, 0.62   # the camera: degrees up, metres from the target, the target's height
PXM = 112.0                              # px per metre at the target
STEP, STEERS = 2.5, list(range(-36, 37, 9))
PIVOT_Y = 0.13                           # the model's own y of its middle
RIM, SIDE = 0.262, 0.72                  # m: the rim's radius, the width of rim.png
WORLD = 0.10                             # how much light comes from all round
LIFT = 0.44                              # the model's tyres stand at z = -0.44

argv = sys.argv[sys.argv.index('--') + 1:]
fbx, out, test, only = argv[0], argv[1], '--test' in argv, '--wheels' in argv
os.makedirs(out, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
try:
    bpy.ops.import_scene.fbx(filepath=fbx)
except Exception:
    bpy.ops.wm.fbx_import(filepath=fbx)
sc = bpy.context.scene
col = sc.collection

# ---------- the car under one turning point ----------
root = bpy.data.objects.new('root', None)
col.objects.link(root)
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
for o in meshes:
    mw = o.matrix_world.copy()
    for md in list(o.modifiers):
        o.modifiers.remove(md)
    o.parent = None
    o.matrix_world = Matrix.Translation((0, -PIVOT_Y, LIFT)) @ mw
bpy.context.view_layer.update()


def bounds(o):
    pts = [o.matrix_world @ Vector(c) for c in o.bound_box]
    return [min(p[i] for p in pts) for i in range(3)], [max(p[i] for p in pts) for i in range(3)]


# each wheel on its own axle, which turns it; the front ones on a knuckle that steers
front, rear = {}, {}
for o in meshes:
    if o.name.startswith('wheel_'):
        lo, hi = bounds(o)
        c = [(lo[i] + hi[i]) / 2 for i in range(3)]
        (front if c[1] > 0 else rear)['l' if c[0] < 0 else 'r'] = (o, Vector(c))
wheels, backs = [front['l'][0], front['r'][0]], [rear['l'][0], rear['r'][0]]


def empty(name, at, parent):
    e = bpy.data.objects.new(name, None)
    col.objects.link(e)
    e.parent = parent
    e.location = at
    return e


def carry(o, parent):
    mw = o.matrix_world.copy()
    o.parent = parent
    o.matrix_parent_inverse = parent.matrix_world.inverted()
    o.matrix_world = mw


knuckle, axle = {}, {}
for s in front:
    knuckle[s] = empty('knuckle_' + s, front[s][1], root)
    axle['f' + s] = (empty('axle_f' + s, (0, 0, 0), knuckle[s]), front[s][0])
    axle['r' + s] = (empty('axle_r' + s, rear[s][1], root), rear[s][0])
bpy.context.view_layer.update()
for o in meshes:
    carry(o, next((a for a, w in axle.values() if w is o), root))
# one spoke's way (a fifth of a turn) while the shutter is open
SPOKES = 5
for a, w in axle.values():
    for f, d in ((0.5, 0), (1.5, 360 / SPOKES)):
        a.rotation_euler = (-math.radians(d), 0, 0)
        a.keyframe_insert('rotation_euler', frame=f)
    act = a.animation_data.action
    curves = act.fcurves if hasattr(act, 'fcurves') else [c for l in act.layers for st in l.strips for b in st.channelbags for c in b.fcurves]
    for c in curves:
        for k in c.keyframe_points:
            k.interpolation = 'LINEAR'
    w.cycles.use_motion_blur, w.cycles.motion_steps = True, 6
sc.frame_set(1)
# behind the spokes it is dark: a plate in each wheel, or the body would show through a wheel that is drawn on its own
dark = bpy.data.materials.new('dark')
calipers = [o for o in meshes if o.name.startswith('hub_')]      # they do not steer with the wheel, so they would cut into it
plates = {}


def disc(k, radius, deep):
    """A dark disc in wheel k, deep metres out from the wheel's middle."""
    off = Vector(((-1 if k[1] == 'l' else 1) * deep, 0, 0))
    bpy.ops.mesh.primitive_cylinder_add(radius=radius, depth=0.004, vertices=96)
    d = bpy.context.object
    d.rotation_euler = (0, math.pi / 2, 0)
    d.parent = knuckle[k[1]] if k[0] == 'f' else root
    d.location = off if k[0] == 'f' else rear[k[1]][1] + off
    d.data.materials.append(dark)
    d.hide_render = True
    return d


for k in axle:
    # the plate, and a cap over the maker's mark
    plates[k] = [disc(k, 0.25, 0.055), disc(k, 0.036, 0.069)]
sc.render.motion_blur_shutter, sc.render.motion_blur_position = 1.0, 'CENTER'


# ---------- materials ----------
def principled(m):
    m.use_nodes = True
    t = m.node_tree
    b = next((n for n in t.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if b is None:
        t.nodes.clear()
        b = t.nodes.new('ShaderNodeBsdfPrincipled')
        o = t.nodes.new('ShaderNodeOutputMaterial')
        t.links.new(b.outputs[0], o.inputs[0])
    return t, b


def plain(m, rgb, metal=0.0, rough=0.4, alpha=1.0, coat=0.0):
    t, b = principled(m)
    for l in list(t.links):
        if l.to_node == b:
            t.links.remove(l)
    b.inputs['Base Color'].default_value = (*rgb, 1)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    b.inputs['Alpha'].default_value = alpha
    b.inputs['Coat Weight'].default_value = coat
    b.inputs['Coat Roughness'].default_value = 0.04


for m in bpy.data.materials:
    n = m.name
    if n == 'paint' or 'PRIMARY' in n:
        plain(m, (0.17, 0.17, 0.17), 0.7, 0.30, 1.0, 1.0)
    elif n.startswith('glass'):
        plain(m, (0.010, 0.012, 0.016), 0.0, 0.16, 0.9, 0.0)
        principled(m)[1].inputs['Specular IOR Level'].default_value = 0.22
    elif n.startswith('t_logo') or n == 't_bmlogo':
        plain(m, (0.03, 0.03, 0.035), 0.3, 0.3)          # no maker's mark
    elif n.startswith('tune_chrm'):
        plain(m, (0.05, 0.05, 0.055), 0.8, 0.2)
    elif m is dark:
        plain(m, (0.006, 0.006, 0.007), 0.0, 0.9)
    elif n.startswith('black'):
        plain(m, (0.012, 0.012, 0.014), 0.0, 0.35)
    else:
        t, b = principled(m)
        for k in ('Alpha',):
            for l in list(t.links):
                if l.to_node == b and l.to_socket.name == k and n.startswith('t_whs'):
                    t.links.remove(l)
                    b.inputs[k].default_value = 1
# the lamps' covers are glass one sees through, the windows are dark
clear = bpy.data.materials.new('cover')
plain(clear, (0.5, 0.06, 0.06), 0.0, 0.05, 0.25)
lens = bpy.data.materials.new('lens')
plain(lens, (0.5, 0.55, 0.6), 0.0, 0.05, 0.18)
paint = bpy.data.materials['paint']
for o in meshes:
    if o.name.startswith(('taillight', 'headlight')):
        for i, s in enumerate(o.material_slots):
            if s.material and s.material.name.startswith('glass'):
                s.link = 'OBJECT'
                s.material = clear if o.name.startswith('tail') else lens
    if o.name == 'boot':
        # the type's letters in the body's colour: half of the pictures are mirrored, letters would read backwards
        for s in o.material_slots:
            if s.material and s.material.name.startswith(('tune_chrm', 'black')):
                s.link = 'OBJECT'
                s.material = paint

# ---------- the ground that only takes the shadow ----------
bpy.ops.mesh.primitive_plane_add(size=30)
floor = bpy.context.object
floor.is_shadow_catcher = True
floor.data.materials.append(dark)        # a light floor would show in the doors

# ---------- camera ----------
e = math.radians(ELEV)
cam = bpy.data.cameras.new('cam')
co = bpy.data.objects.new('cam', cam)
col.objects.link(co)
co.location = (0, -DIST * math.cos(e), TARGET_Z + DIST * math.sin(e))
co.rotation_euler = (math.pi / 2 - e, 0, 0)
cam.sensor_fit = 'HORIZONTAL'
cam.sensor_width = 36
cam.lens = 36 * PXM * DIST / W
sc.camera = co


# ---------- light: the same on both sides ----------
def area(loc, at, sx, sy, power, rgb=(1, 1, 1)):
    l = bpy.data.lights.new('a', 'AREA')
    l.shape = 'RECTANGLE'
    l.size, l.size_y, l.energy, l.color = sx, sy, power, rgb
    o = bpy.data.objects.new('a', l)
    col.objects.link(o)
    o.location = loc
    o.rotation_euler = (Vector(at) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    o.visible_camera = False
    return o


# narrow and bright: each edge of the body draws a line of light, the planes between them stay dark
lights = [area((0, -8, 3.4), (0, 0, 0.6), 7, 0.8, 60), area((0, 7.5, 3.4), (0, 0, 0.8), 6, 0.6, 170, (0.86, 0.93, 1))]
for s in (-1, 1):
    lights.append(area((s * 1.9, 0, 5.2), (0, 0, 0.4), 0.5, 8.0, 95))
    lights.append(area((s * 6.5, -1.0, 2.0), (0, 0, 0.6), 8, 0.5, 80, (0.86, 0.93, 1)))
    lights.append(area((s * 4.5, 6.5, 2.2), (0, 0, 0.7), 3, 0.7, 210, (0.8, 0.9, 1)))
world = bpy.data.worlds.new('w')
sc.world = world
world.use_nodes = True
bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
bg.inputs[0].default_value = (0.55, 0.68, 0.9, 1)
bg.inputs[1].default_value = WORLD

# ---------- render settings ----------
sc.render.engine = 'CYCLES'
pr = bpy.context.preferences.addons['cycles'].preferences
for kind in ('OPTIX', 'CUDA'):
    try:
        pr.compute_device_type = kind
        pr.get_devices()
        if any(d.type == kind for d in pr.devices):
            for d in pr.devices:
                d.use = d.type == kind
            sc.cycles.device = 'GPU'
            print('GPU', kind)
            break
    except Exception as x:
        print('no', kind, x)
sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = W, H, 100
sc.render.film_transparent = True
sc.render.use_persistent_data = True
sc.render.image_settings.file_format = 'PNG'
sc.render.image_settings.color_mode = 'RGBA'
sc.cycles.use_denoising = True
sc.cycles.max_bounces = 6
sc.cycles.sample_clamp_indirect = 4
sc.view_settings.view_transform = 'Standard'
if test:
    sc.render.image_settings.compression = 15


def shoot(name, samples):
    sc.cycles.samples = samples
    sc.render.filepath = os.path.join(out, name)
    bpy.ops.render.render(write_still=True)


white, black = bpy.data.materials.new('white'), bpy.data.materials.new('blk')
lampred = bpy.data.materials.new('lampred')
for m, rgb, k in ((white, (1, 1, 1), 1), (black, (0, 0, 0), 0), (lampred, (1, 1, 1), 14)):
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    em = t.nodes.new('ShaderNodeEmission')
    em.inputs[0].default_value, em.inputs[1].default_value = (*rgb, 1), k
    ou = t.nodes.new('ShaderNodeOutputMaterial')
    t.links.new(em.outputs[0], ou.inputs[0])
slots = [(s, s.material) for o in meshes for s in o.material_slots]
lamp_slots = {
    't': [(s, s.material) for o in meshes if o.name.startswith('taillight') for s in o.material_slots if s.material and s.material.name.startswith('t_light')],
    'k': [(s, s.material) for o in meshes if o.name.startswith('brakelight') for s in o.material_slots],
}


def turn(yaw, steer=0):
    root.rotation_euler = (0, 0, math.radians(yaw))
    for s in knuckle:
        knuckle[s].rotation_euler = (0, 0, math.radians(steer))


def points():
    from bpy_extras.object_utils import world_to_camera_view as w2c
    bpy.context.view_layer.update()
    r = {}
    for n in ('l', 'r'):
        p = w2c(sc, co, knuckle[n].matrix_world.translation)
        r['hub_' + n] = [p[0] * W, (1 - p[1]) * H]
        p = w2c(sc, co, axle['r' + n][0].matrix_world.translation)
        r['rear_' + n] = [p[0] * W, (1 - p[1]) * H]
    return r


def border(a, b):
    xs, ys = [a[0], b[0]], [a[1], b[1]]
    sc.render.use_border, sc.render.use_crop_to_border = True, False
    sc.render.border_min_x, sc.render.border_max_x = max(0, (min(xs) - 70) / W), min(1, (max(xs) + 70) / W)
    sc.render.border_min_y, sc.render.border_max_y = max(0, 1 - (max(ys) + 70) / H), min(1, 1 - (min(ys) - 70) / H)


yaws = [0, 35, 80, 140] if test else [i * STEP for i in range(int(180 / STEP) + 1)]
steers = [len(STEERS) - 2] if test else range(len(STEERS))
meta = {'w': W, 'h': H, 'elev': ELEV, 'dist': DIST, 'target': TARGET_Z, 'pxm': PXM, 'step': STEP, 'steers': STEERS,
        'axles': [round(front['l'][1].y, 3), round(rear['l'][1].y, 3)], 'hub': round(front['l'][1].z, 3), 'spokes': SPOKES,
        'track': round(abs(front['l'][1].x), 3), 'yaws': yaws, 'pts': {}}
for yaw in yaws:
    n = '%04d' % round(yaw * 10)
    turn(yaw)
    meta['pts'][n] = points()
    if os.path.isfile(os.path.join(out, 'w_%s_%02d.png' % (n, steers[-1]))):
        continue
    if not only:
        for w in wheels:
            w.visible_camera = False
        shoot('b_' + n, 96)
        # the paint's mask
        floor.hide_render = True
        for s, m in slots:
            s.material = white if m and (m.name == 'paint' or 'PRIMARY' in m.name) else black
        sc.cycles.use_denoising = False
        shoot('m_' + n, 24)
        for s, m in slots:
            s.material = m
        sc.cycles.use_denoising = True
        # the lamps' light alone, on the car as it is
        for l in lights:
            l.hide_render = True
        bg.inputs[1].default_value = 0
        for k in ('t', 'k'):
            for s, m in lamp_slots[k]:
                s.material = lampred
            shoot(k + '_' + n, 48)
            for s, m in lamp_slots[k]:
                s.material = m
        for l in lights:
            l.hide_render = False
        bg.inputs[1].default_value = WORLD
    # the wheels alone, what the body hides cut out of them
    floor.hide_render = True
    for w in wheels:
        w.visible_camera = True
    sc.render.use_motion_blur = True
    for d in sum(plates.values(), []):
        d.hide_render = False
    for o in calipers:
        o.hide_render = True
    p = meta['pts'][n]
    for o in meshes:
        o.is_holdout = o not in backs
    for k in plates:
        for d in plates[k]:
            d.is_holdout = k[0] == 'f'
    border(p['rear_l'], p['rear_r'])
    shoot('r_' + n, 64)
    for o in meshes:
        o.is_holdout = o not in wheels
    for k in plates:
        for d in plates[k]:
            d.is_holdout = k[0] == 'r'
    border(p['hub_l'], p['hub_r'])
    for i in steers:
        turn(yaw, STEERS[i])
        shoot('w_%s_%02d' % (n, i), 64)
    sc.render.use_border = sc.render.use_motion_blur = False
    for d in sum(plates.values(), []):
        d.hide_render = True
    for o in calipers:
        o.hide_render = False
    for o in meshes:
        o.is_holdout = False
    floor.hide_render = False
    print('yaw', yaw, flush=True)

# ---------- the left front wheel from its side, and how deep its face lies at each radius ----------
turn(0)
o, c = front['l']
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
ev, inv = o.evaluated_get(dg), o.evaluated_get(dg).matrix_world.inverted()
depth = []
for k in range(17):
    rr, hits = RIM * k / 16, []
    for a in range(0, 360, 3):
        at = Vector((c.x - 1, c.y + rr * math.cos(math.radians(a)), c.z + rr * math.sin(math.radians(a))))
        ok, loc, nrm, fi = ev.ray_cast(inv @ at, inv.to_3x3() @ Vector((1, 0, 0)))
        if ok:
            hits.append(c.x - (ev.matrix_world @ loc).x)
    hits.sort()
    depth.append(round(sum(hits[-len(hits) // 3:]) / max(1, len(hits[-len(hits) // 3:])), 4))    # the spokes' faces, not what lies behind
meta['rim'], meta['depth'], meta['side'] = RIM, depth, SIDE
for q in meshes:
    q.hide_render = q is not o
floor.hide_render = True
for l in lights:
    l.hide_render = True
bg.inputs[0].default_value, bg.inputs[1].default_value = (1, 1, 1, 1), 1
cam.type, cam.ortho_scale = 'ORTHO', SIDE
co.location, co.rotation_euler = (c.x - 3, c.y, c.z), (math.pi / 2, 0, -math.pi / 2)
sc.render.resolution_x = sc.render.resolution_y = 512
shoot('rim', 128)
json.dump(meta, open(os.path.join(out, 'meta.json'), 'w'))
