import { flag, meshSlot, partsField, numeric, select, axis, type TripoConfig, type TripoField, type TripoStage } from './tripoCatalogSchema'

const oldBiped = [
  'afraid agree angry_01 angry_02 angry_03 basketball_shot bow box_01 box_02 box_03 cast_a_spell cheer chop clap climb',
  'complain_01 complain_02 cross_body_crunch crossover_dribble cry dance_01 dance_02 dance_03 dance_04 dance_05 dance_06',
  'defeat_02 defeat_03 depressed dig dive dribble fall fire flee_01 flee_02 flip fold_arms football_catch football_save football_pass',
  'freaky frightened front_kick_01 front_kick_02 frustrated_01 frustrated_02 golf greet_01 greet_02 greet_03 greet_04 heart_pose',
  'hit_to_body_01 hit_to_body_02 hit_to_head hit_to_side hit_to_stomach hug hurt idle jump_down jump jump_rope_01 jump_rope_02',
  'laugh_01 laugh_02 lift_heavy look_around make_a_call_01 make_a_call_02 pitch_baseball play_mobile_game play_video_game press-up',
  'run_upstairs run scared_01 scared_02 scratch shoot shovel sing_01 sing_02 sing_03 sing_04 sit slash sob standing_relax surf',
  'swagger swim turn victory_celebration volleyball wait walk warm_up wave_goodbye_01 wave_goodbye_02',
].join(' ').split(' ').map(clip => 'preset:biped:' + clip)
const presets = new Map<string, string[]>([
  ['biped-v1', oldBiped],
  ['biped-v3', 'idle walk run dive climb jump slash shoot hurt fall turn'.split(' ').map(clip => 'preset:' + clip)],
  ...['quadruped', 'hexapod', 'octopod', 'serpentine', 'aquatic'].map((family): [string, string[]] =>
    [family, ['preset:' + family + (family === 'serpentine' || family === 'aquatic' ? ':march' : ':walk')]]),
])
const format = () => select('out_format', 'Output format', ['glb', 'fbx'], 'glb')
const animate = () => flag('animate_in_place', 'Animate in place', false)
const clipKeys = ['animation', 'animation_2', 'animation_3', 'animation_4', 'animation_5']
function clips(config: TripoConfig) {
  const family = String(config.settings.preset_family ?? 'biped-v1')
  const choices = presets.get(family) ?? oldBiped
  const initial = family === 'biped-v1' ? 'preset:biped:idle' : choices[0]
  return { choices, initial }
}

export function describeAnimation(config: TripoConfig): TripoStage {
  const { operation, model, settings } = config
  if (operation === 'rig-check') return { slots: [meshSlot()], fields: [], note: 'Returns riggability and the recommended rig type; it does not rig the mesh.' }
  const output = settings.out_format === 'fbx' ? 'file' : 'mesh'
  if (operation === 'rig') {
    const v1 = model === 'v1.0-20240301'
    const v3 = model === 'v3.0-20260909'
    const biped = (settings.rig_type ?? 'biped') === 'biped'
    const types = v1 ? ['biped'] : ['biped', 'quadruped', 'hexapod', 'octopod', 'avian', 'serpentine', 'aquatic', ...v3 ? ['others'] : []]
    const fields = [select('rig_type', 'Rig type', types, 'biped')]
    if (biped) fields.push(select('spec', 'Skeleton convention', ['tripo', 'mixamo', 'actorcore', ...v1 ? [] : ['unity', 'unreal', 'vrm']], 'tripo'))
    return { output, slots: [meshSlot()], fields: [...fields, format()],
      note: 'Check riggability first when the skeleton type is unknown. New v2.5 biped requests run on v3.' }
  }
  const { choices, initial } = clips(config)
  const fields = [select('preset_family', 'Source skeleton', [...presets.keys()], 'biped-v1', { local: true })]
  fields.push(...clipKeys.slice(0, choices.length === 1 ? 1 : 5).map((key, index) =>
    select(key, 'Animation ' + (index + 1), choices, index === 0 ? initial : undefined, { local: true, required: index === 0 })))
  return { output, slots: [meshSlot('task', 'Rigged Tripo mesh', ['animate_rig', 'animate_retarget', 'texture_model', 'mesh_uv',
    'mesh_segmentation', 'convert_model', 'highpoly_to_lowpoly', 'mesh_completion'])],
  fields: [...fields, format(), flag('export_with_geometry', 'Include geometry', true), animate()],
  note: 'Select the preset family matching the connected skeleton. Tripo checks the skeleton at runtime. Up to five clips share one request; no avian or generic preset is documented.' }
}

export function addRetargetClips(config: TripoConfig, body: Record<string, unknown>) {
  const selected = clipKeys.map((key, i) => config.settings[key] ?? (i === 0 ? clips(config).initial : undefined)).filter(x => x !== undefined)
  if (new Set(selected).size !== selected.length) throw new Error('Choose different animation presets.')
  if (selected.length === 1) body.animation = selected[0]
  else body.animations = selected
}

export function describeExport({ settings }: TripoConfig): TripoStage {
  const chosen = settings.format ?? 'FBX'
  const fbx = chosen === 'FBX'
  const textured = chosen !== 'STL' && chosen !== '3MF'
  const fields: TripoField[] = [select('format', 'Export format', ['FBX', 'GLTF', 'USDZ', 'OBJ', 'STL', '3MF'], 'FBX', { required: true }),
    numeric('face_limit', 'Face limit', { min: 1 }), flag('flatten_bottom', 'Flatten bottom', false)]
  if (settings.flatten_bottom) fields.push(numeric('flatten_bottom_threshold', 'Flattening depth', { kind: 'number', default: 0.01, min: 0 }))
  if (fbx) {
    fields.push(flag('quad', 'Quad mesh', false),
      select('fbx_preset', 'FBX preset', ['blender', '3dsmax', 'mixamo', 'bake_scale'], 'blender'),
      select('texture_packaging', 'FBX textures', ['embedded', 'zip'], 'embedded'))
    if (settings.quad === true) fields.push(flag('force_symmetry', 'Force symmetry', false))
  }
  if (textured) fields.push(numeric('texture_size', 'Texture size (px)', { min: 1, default: 4096 }),
    select('texture_format', 'Texture format', ['JPEG', 'PNG', 'WEBP', 'BMP', 'DPX', 'HDR', 'OPEN_EXR', 'TARGA', 'TIFF'], 'JPEG'),
    flag('bake', 'Bake materials', true), flag('pack_uv', 'Pack UVs', false))
  if (chosen === 'OBJ' || chosen === 'GLTF') fields.push(flag('export_vertex_colors', 'Include vertex colors', false))
  fields.push(flag('pivot_to_center_bottom', 'Bottom-center pivot', false), numeric('scale_factor', 'Scale factor', { kind: 'number', default: 1 }),
    select('export_orientation', 'Forward axis', axis, '+x'), partsField())
  if (textured && chosen !== 'OBJ') {
    fields.push(flag('with_animation', 'Include skeleton and animation', true))
    if (settings.with_animation !== false) fields.push(animate())
  }
  return { slots: [meshSlot()], fields }
}
