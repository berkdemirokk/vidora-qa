"""Run with Blender to render the synthetic FORM 07 perfume fixture."""

import argparse
import sys
from pathlib import Path

import bpy
from mathutils import Vector


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("output", type=Path)
parser.add_argument("--high-resolution", action="store_true")
args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])

bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)


def material(name, color, metallic, roughness, coat=0.0):
    surface = bpy.data.materials.new(name)
    surface.diffuse_color = (*color, 1)
    surface.use_nodes = True
    shader = surface.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Coat Weight"].default_value = coat
    return surface


def block(name, location, dimensions, surface, radius):
    bpy.ops.mesh.primitive_cube_add(size=1, location=location)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = dimensions
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(surface)
    bevel = obj.modifiers.new("Rounded edges", "BEVEL")
    bevel.width = radius
    bevel.segments = 12
    obj.modifiers.new("Surface normals", "WEIGHTED_NORMAL")
    for face in obj.data.polygons:
        face.use_smooth = True
    return obj


def cylinder(name, location, radius, length, surface):
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=128, radius=radius, depth=length, location=location
    )
    obj = bpy.context.object
    obj.name = name
    obj.data.materials.append(surface)
    bevel = obj.modifiers.new("Rounded edges", "BEVEL")
    bevel.width = min(length / 4, 0.025)
    bevel.segments = 5
    obj.modifiers.new("Surface normals", "WEIGHTED_NORMAL")
    for face in obj.data.polygons:
        face.use_smooth = True
    return obj


def lettering(name, z, size, font, surface, spacing):
    obj = bpy.data.curves.new(name, "FONT")
    obj.body = name
    obj.align_x = "CENTER"
    obj.align_y = "CENTER"
    obj.size = size
    obj.space_character = spacing
    obj.font = font
    plane = bpy.data.objects.new(name, obj)
    bpy.context.collection.objects.link(plane)
    plane.location = (0, -0.495, z)
    plane.rotation_euler.x = 1.5707963268
    obj.materials.append(surface)


def area(name, location, size, depth, power, color, target):
    data = bpy.data.lights.new(name, type="AREA")
    data.shape = "RECTANGLE"
    data.size = size
    data.size_y = depth
    data.energy = power
    data.color = color
    emitter = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(emitter)
    emitter.location = location
    emitter.rotation_euler = (Vector(target) - emitter.location).to_track_quat("-Z", "Y").to_euler()


obsidian = material("Polished obsidian", (0.023, 0.040, 0.045), 0.42, 0.22, 0.6)
heel = material("Smoked glass heel", (0.038, 0.059, 0.067), 0.58, 0.21, 0.5)
bronze = material("Satin bronze", (0.47, 0.28, 0.12), 0.73, 0.27)
cap = material("Brushed graphite", (0.075, 0.083, 0.092), 0.81, 0.32)
rim = material("Graphite grooves", (0.029, 0.032, 0.039), 0.77, 0.31)
paper = material("Warm uncoated label", (0.56, 0.48, 0.35), 0.0, 0.69)
ink = material("Carbon ink", (0.016, 0.013, 0.010), 0.0, 0.66)

block("Bottle", (0, 0, 1.36), (1.81, 0.96, 2.58), obsidian, 0.19)
block("Glass heel", (0, 0, 0.16), (1.76, 0.91, 0.22), heel, 0.085)
block("Label", (0, -0.481, 1.39), (1.34, 0.024, 0.88), paper, 0.009)
block("Label rule", (0, -0.495, 1.35), (0.95, 0.003, 0.006), ink, 0.001)
cylinder("Collar", (0, 0, 2.67), 0.30, 0.22, bronze)
cylinder("Cap", (0, 0, 2.95), 0.39, 0.49, cap)
cylinder("Cap crown", (0, 0, 3.20), 0.375, 0.06, cap)
for index in range(16):
    cylinder("Cap rib", (0, 0, 2.74 + 0.028 * index), 0.392, 0.009, rim)
cylinder("Bronze cap ring", (0, 0, 2.72), 0.391, 0.037, bronze)

serif = bpy.data.fonts.load("/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf")
sans = bpy.data.fonts.load("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf")
lettering("FORM 07", 1.55, 0.205, serif, ink, 1.08)
lettering("EXTRAIT DE PARFUM", 1.21, 0.072, sans, ink, 1.15)
lettering("50 ML", 1.08, 0.056, sans, ink, 1.12)

area("Warm softbox", (-3.9, -4.9, 6.7), 3.5, 6.0, 710, (1.0, 0.85, 0.66), (0, 0, 1.4))
area("Cool rim", (3.3, 1.2, 3.9), 1.0, 5.8, 950, (0.49, 0.76, 1.0), (0, 0, 1.5))
area("Metal strip", (0.6, -0.1, 5.5), 1.5, 3.4, 280, (0.87, 0.96, 1.0), (0, 0, 1.5))
area("Label fill", (1.8, -4.4, 2.7), 2.4, 2.4, 75, (0.99, 0.9, 0.74), (0, 0, 1.4))

bpy.ops.object.camera_add(location=(0.85, -10.6, 3.45))
camera = bpy.context.object
camera.rotation_euler = (Vector((0, 0, 1.63)) - camera.location).to_track_quat("-Z", "Y").to_euler()
camera.data.type = "ORTHO"
camera.data.ortho_scale = 3.55

scene = bpy.context.scene
scene.camera = camera
scene.render.engine = "CYCLES"
scene.cycles.samples = 8 if args.high_resolution else 96
if args.high_resolution:
    scene.cycles.max_bounces = 2
    scene.cycles.tile_size = 4096
scene.cycles.use_denoising = False
scene.render.threads_mode = "FIXED"
scene.render.threads = 3
scene.render.resolution_x = 1710 if args.high_resolution else 760
scene.render.resolution_y = 2520 if args.high_resolution else 1120
scene.render.resolution_percentage = 100
scene.render.film_transparent = True
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.world.use_nodes = True
scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.17

output = args.output.resolve()
output.parent.mkdir(parents=True, exist_ok=True)
scene.render.filepath = str(output)
bpy.ops.render.render(write_still=True)
