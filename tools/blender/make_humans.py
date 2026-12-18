"""Genera i corpi di tori e uke con MPFB2 (asset MakeHuman, licenza CC0) ed esporta glTF.

Uso (Blender headless, con l'estensione MPFB installata):
    ~/.local/blender/blender -b --python tools/blender/make_humans.py -- OUT_DIR

Ogni corpo: mesh base MakeHuman senza helper, rig "game_engine" (53 ossa, 15 per mano),
pesi di skinning MPFB, un solo materiale piatto (il colore lo decide il viewer).
"""
import sys
import os
import bpy

out_dir = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else "/tmp"
os.makedirs(out_dir, exist_ok=True)

import addon_utils
addon_utils.enable("bl_ext.user_default.mpfb", default_set=True)

from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService
from bl_ext.user_default.mpfb.services.exportservice import ExportService

# Due fisici leggermente diversi per distinguere tori e uke anche a bassa risoluzione.
BODIES = {
    "tori": {"gender": 1.0, "age": 0.5, "muscle": 0.6, "weight": 0.5, "height": 0.5, "proportions": 0.6},
    "uke": {"gender": 1.0, "age": 0.45, "muscle": 0.55, "weight": 0.6, "height": 0.55, "proportions": 0.55},
}

for name, macro in BODIES.items():
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    info = TargetService.get_default_macro_info_dict()
    info.update(macro)
    basemesh = HumanService.create_human(mask_helpers=True, detailed_helpers=True, extra_vertex_groups=True,
                                         feet_on_ground=True, scale=0.1, macro_detail_dict=info)
    # I parametri fisici sono shape key: vanno "cotti" nella mesh, altrimenti l'export glTF
    # (senza morph) esporta la mesh base e il rig non combacia.
    TargetService.bake_targets(basemesh)
    HumanService.add_builtin_rig(basemesh, "game_engine", import_weights=True)
    ExportService.bake_modifiers_remove_helpers(basemesh, bake_masks=True, bake_subdiv=False, remove_helpers=True)

    # Materiale unico, piatto.
    mat = bpy.data.materials.new(f"{name}_body")
    basemesh.data.materials.clear()
    basemesh.data.materials.append(mat)
    basemesh.name = f"{name}_body"
    rig = basemesh.parent
    rig.name = f"{name}_rig"

    bpy.ops.object.select_all(action="DESELECT")
    basemesh.select_set(True)
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    path = os.path.join(out_dir, f"{name}.glb")
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=False,
                              export_skins=True, export_animations=False, export_morph=False,
                              export_yup=True, export_texcoords=False, export_normals=True)
    pel = rig.matrix_world @ rig.data.bones["pelvis"].head_local
    zs = [(basemesh.matrix_world @ v.co).z for v in basemesh.data.vertices]
    print("CONTROLLO", name, "pelvis z", round(pel.z, 3), "mesh z", round(min(zs), 3), round(max(zs), 3))
    print("ESPORTATO", path, "vertici", len(basemesh.data.vertices), "ossa", len(rig.data.bones))
