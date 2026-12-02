# Tripo v3 Controls

Reference for the board's Tripo operation picker. Checked against Tripo's published v3 endpoint pages on 2026-11-22. These are public API capabilities, not Studio entitlements. This matrix and fixture tests are not evidence of a paid end-to-end generation.

The **Studio MCP** image, modeling, processing and account tools have a separate [controls and billing guide](tripo.md#use-studio-credits-instead-of-api-credits); the API parameter tables below do not apply to them.

## Images and views

| Step | Inputs | Controls and result |
| --- | --- | --- |
| [Text to image](https://developers.tripo3d.ai/en/docs/generation-text-to-image) | Prompt, no references | Model, size, format, optional template and model-specific controls below. One image per request. |
| [Edit or fuse images](https://developers.tripo3d.ai/en/docs/generation-image-to-image) | Ordered references, plus an edit prompt unless using a template | One input uses `input`; multiple use `inputs`. Up to 4 Seedream, 10 Banana or 16 Chat references. One image per request, regardless of reference count. |
| [Generate turnaround](https://developers.tripo3d.ai/en/docs/generation-image-to-multiview) | One original image | One task returns the available front, left, back and right images. No arbitrary model, angle or text parameter. |
| [Edit turnaround views](https://developers.tripo3d.ai/en/docs/generation-edit-multiview) | Original successful turnaround task from this API account | One to four distinct named prompts, each up to 1,024 characters, only for views that exist. A normal PNG by itself is not the source task. |
| [Image to Gaussian splat](https://developers.tripo3d.ai/en/docs/generation-image-to-splat) | One uploaded image | Optional seed; the result is a splat file, not a GLB mesh. |

For text/image editing, **1 to 4 outputs** means **1 to 4 separate requests**. Count is a local submission choice, never an invented batch field. Templates, supported models and controls differ between generation and editing:

- Seedream v4 (text default; no edit support) and v5 (edit default): resolution tiers or explicit pixels, with model-specific pixel limits. Watermark control is documented on the text endpoint only.
- Banana, Banana Pro and Banana2: ratio presets; Banana has a fixed set of explicit sizes, Pro accepts tiers or explicit pixels, and Banana2 accepts tiers only. Its 0.5K tier and four extreme ratios are exclusive to Banana2.
- Chat Image 1.5: fixed sizes, no adjustable quality. Tripo lists retirement on 2026-12-01. Chat Image 1's published retirement date has already passed and it is not offered.
- Chat Image 2 and 2.5 Flare/Sunburst: size presets or validated custom dimensions, and model-specific quality. The 2.5 models also allow background control; transparent output requires PNG. Higher quality can increase charges.
- For image editing, Tripo recommends PNG/JPEG. Some routes reject WebP. Each reference is documented at up to 20 MB and 36 megapixels, at least 14 pixels per dimension and between 1:3 and 3:1. These service limits are separate from the displayed dimensions of a board image.

## Mesh generation

The three endpoints accept [text](https://developers.tripo3d.ai/en/docs/generation-text-to-model/standard), [one image](https://developers.tripo3d.ai/en/docs/generation-image-to-model/standard), or [multiple named views](https://developers.tripo3d.ai/en/docs/generation-multiview-to-model/standard). Text has a 1,024-character limit, an optional negative prompt of up to 255 characters, and a separate seed for the intermediate image. One image can optionally be enhanced. Named views need front plus at least one other view; alternatively, use the single ID of an entire generated or edited turnaround. The request never mixes these forms.

| Geometry family | Model-dependent controls |
| --- | --- |
| H v3.1 / v3.0 | Standard or Ultra geometry, optional smart low-poly, quad, segmentation at generation, compression, real-world size and UVs. Standard triangle ceilings: v3.1 1.5M, v3.0 1M; Ultra 2M; quad 150K. Smart low-poly triangles: 500-20K; quads: 500-10K. H-series quad output is FBX. |
| H v2.5 | Up to 500K faces. No modern H geometry-quality, texture-quality, quad, smart-low-poly, generated parts, auto-size or compression switches. |
| [P1 / P2](https://developers.tripo3d.ai/en/docs/generation-image-to-model/p) | P1: 50-20K faces, triangle output. P2: 48-50K triangle faces or 48-25K quads. Both support texture, auto-size and UV controls; no H-only geometry quality, parts or smart-low-poly toggles. |

Texture enablement, PBR, seeds and forward axis remain separate choices. Turning texture off also sends PBR off. Generated parts require untextured triangles. The texture model can be selected independently; fast texture quality requires the current v3.5 pipeline. Lighting removal depends on the effective texture model. Where possible, defer explicit forward-axis changes until export; Tripo warns they can affect later processing.

## Processing and export

| Step | Source | Controls / output |
| --- | --- | --- |
| [Import model](https://developers.tripo3d.ai/en/docs/models-import) | Uploaded model, not a task ID | Creates a reusable model with a preview when supplied. Mura's existing mesh cards provide self-contained GLB originals; their posters are not model inputs. |
| [Texture](https://developers.tripo3d.ai/en/docs/models-texture) | Model | Texture version/quality, PBR, seed, alignment, selected parts, compression, bake and version-dependent lighting removal. Guidance: existing, text with optional style image, one image, or front plus another named view. |
| [Segment](https://developers.tripo3d.ai/en/docs/mesh-segment) | Model | Geometry v1 or semantic v2. v2 has granularity and connectivity, **or** a reference mask: Tripo ignores those two controls when a mask is used. |
| [Smart segment](https://developers.tripo3d.ai/en/docs/mesh-smartsegment) | Image or GLB, selected as separate steps | Coarse/medium/fine granularity and a hint. GLB input requires a column-major 4x4 transform; identity uses the model's own coordinates. The image pipeline includes modeling. |
| [Complete parts](https://developers.tripo3d.ai/en/docs/mesh-complete) | Segmentation **task**, not a model upload | AI completion or quick cap. Specify segmentation part names or leave empty for all. |
| [Retopology](https://developers.tripo3d.ai/en/docs/mesh-decimate) | Model | v1: required face limit, no bake or part filter. v2 (default) and v3: optional adaptive reduction, 500-20K triangles or 500-10K quads, baking and selected parts. Only v3 accepts same-task Smart UV, without an atlas preview. |
| [Smart UV](https://developers.tripo3d.ai/en/docs/mesh-uv) | Model, no more than 80K equivalent triangles | Bake, optional axis and geometry compression. Returns an unwrapped mesh and UV render when available. |
| [Rig check](https://developers.tripo3d.ai/en/docs/animations-rig-check) | Model | Returns riggability and recommended skeleton type rather than a rigged mesh. Does not run another step. |
| [Auto rig](https://developers.tripo3d.ai/en/docs/animations-rig) | Model | Rig version, matching skeleton type, biped skeleton convention, GLB/FBX output. v1 is biped only; new v2.5 biped requests use the v3 skeleton. The [official SDK matrix](https://github.com/Tripo-Developer/tripo-python-sdk/blob/master/docs/API.md#rig--rig_model) allows Tripo, Mixamo and ActorCore across rig versions; Unity, Unreal and VRM require v2.5/v3. |
| [Retarget](https://developers.tripo3d.ai/en/docs/animations-retarget) | Task for a **rigged** model | Choose the matching family and up to five supported clips. One uses `animation`, several use `animations`. GLB/FBX, include geometry and in-place motion. The service verifies the skeleton; there are no documented generic/avian presets. |
| [Convert and export](https://developers.tripo3d.ai/en/docs/models-convert) | Model | GLTF, FBX, USDZ, OBJ, STL or 3MF. Face limit, flattening, pivot/scale, axis, and applicable texture, UV, animation and part controls. Quads require FBX; only FBX has compatibility and packaging choices. Vertex colors require OBJ or GLTF. |

Tripo [task queries](https://developers.tripo3d.ai/en/docs/task-query) report status, result references and, when supplied, actual credits consumed. They do not document included Studio retries or an editable Studio asset URL. Restarting a paid generation, resuming an already submitted task, and using a Studio creative retry are different actions.
