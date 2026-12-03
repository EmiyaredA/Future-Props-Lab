# Scene spec contract

`scene-spec.json` is the editable source of truth for phase one. Keep it concise and use only the geometry needed to lock topology, placement, and cameras.

## Coordinates and units

- `units` must be `"m"`.
- Use a right-handed coordinate system: +X points right/east, +Y points up, and +Z points north/deeper into the plan.
- Object rotations are Euler radians in XYZ order.
- `bounds.min` and `bounds.max` describe the intended scene envelope. Every object origin and every camera target must be inside it. Cameras may sit outside it.

## Top-level shape

```json
{
  "schemaVersion": 1,
  "metadata": {
    "slug": "roof-terrace",
    "locale": "zh-CN",
    "title": "屋顶空间结构概览",
    "subtitle": "空间与材质参考｜结构灰模",
    "topRightTitle": "统一三维场景・多视图对照",
    "topRightSubtitle": "同一物件 / 同一坐标 / 同一几何尺寸",
    "overallNote": "整体轴测・所有局部均取自此模型",
    "footerLeft": "结构确认稿",
    "footerRight": "按参考比例重建・非实测尺寸"
  },
  "units": "m",
  "bounds": { "min": [-8, 0, -6], "max": [8, 8, 6] },
  "assumptions": ["未提供实测尺寸，当前仅锁定相对比例"],
  "materials": {
    "structure": { "color": "#c9c6bd", "roughness": 0.9, "metalness": 0 },
    "metal": { "color": "#535a5c", "roughness": 0.65, "metalness": 0.35 }
  },
  "objects": [],
  "views": {
    "overall": {},
    "top": {},
    "details": [{}, {}, {}]
  },
  "finalStyle": {
    "style": "写实建筑可视化",
    "materials": "仅使用用户已说明的材质",
    "lighting": "中性展示光",
    "palette": "保持灰模所表达的明暗层级"
  }
}
```

All metadata text is optional except `slug` and `title`. Omit unsupported claims rather than inventing them.

## Objects

Every object needs a stable unique `id`, a supported `type`, `position`, and `material`. `rotation` defaults to `[0,0,0]`. `repeat` duplicates an object without creating unrelated geometry.

### Box

```json
{
  "id": "floor-slab",
  "type": "box",
  "size": [12, 0.35, 9],
  "position": [0, 0.175, 0],
  "material": "structure",
  "receiveShadow": true
}
```

### Cylinder

```json
{
  "id": "post",
  "type": "cylinder",
  "radius": 0.05,
  "height": 1.2,
  "radialSegments": 12,
  "position": [-4, 0.95, 3],
  "material": "metal",
  "repeat": { "count": 7, "offset": [1.3, 0, 0] }
}
```

### Horizontal plane

Use this for a surface with no modeled thickness. Prefer a thin box when its edge matters.

```json
{
  "id": "ground-plane",
  "type": "plane",
  "size": [14, 11],
  "position": [0, 0, 0],
  "material": "structure"
}
```

### Extruded polygon

`shape` is an array of local `[x,z]` plan points. `height` extrudes upward from the object's local origin.

```json
{
  "id": "l-shaped-wall",
  "type": "extrude",
  "shape": [[0,0],[4,0],[4,0.3],[0.3,0.3],[0.3,3],[0,3]],
  "height": 2.8,
  "position": [-2, 0, -1.5],
  "material": "structure"
}
```

### Tube / polyline

Use a tube for rails, pipes, cables, or other continuous members. Points are local `[x,y,z]` coordinates.

```json
{
  "id": "handrail-top",
  "type": "tube",
  "points": [[0,0,0],[4,0,0],[4,0,3]],
  "radius": 0.035,
  "tubularSegments": 32,
  "radialSegments": 8,
  "position": [-2, 1.2, -1.5],
  "material": "metal"
}
```

Valid shared fields are `rotation`, `scale`, `castShadow`, `receiveShadow`, and:

```json
"repeat": { "count": 4, "offset": [1, 0, 0] }
```

Use repetitions for regular posts, tiles, beams, steps, or seats. Keep each semantic element identifiable; do not collapse doors, walls, and furniture into one anonymous mesh.

## Views

All five views render the same object graph. `kind` must be `"orthographic"`. `orthoSize` is the visible vertical span in scene units.

The renderer derives the horizontal span from the fixed output slot aspect ratio, not from the browser viewport. Do not change camera position or `orthoSize` to compensate for a stretched, squeezed, narrow-strip, or letterboxed PNG. First verify that the raw render has the required pixel dimensions and that circles and squares retain their proportions; treat a shared distortion across same-sized slots as a rendering failure.

```json
{
  "label": "整体斜俯视",
  "kind": "orthographic",
  "position": [12, 11, -12],
  "target": [0, 0.8, 0],
  "up": [0, 1, 0],
  "orthoSize": 15
}
```

The top view must be strictly vertical: camera X/Z equals target X/Z, camera Y is above the target, and `up` is `[0,0,1]` so north appears at the top.

```json
{
  "label": "俯视布局",
  "kind": "orthographic",
  "position": [0, 18, 0],
  "target": [0, 0, 0],
  "up": [0, 0, 1],
  "orthoSize": 14
}
```

Each detail view must reference at least one existing object:

```json
{
  "label": "楼梯间与入口",
  "kind": "orthographic",
  "position": [8, 6, -7],
  "target": [3, 1.2, -2],
  "up": [0, 1, 0],
  "orthoSize": 5,
  "focusObjectIds": ["stair-room", "entry-door"]
}
```

There must be exactly three detail views. Use different subjects unless the user explicitly asks for repeated coverage.

## Validation checklist

- Stable, unique object IDs; every referenced material and focus object exists.
- Positive sizes, radii, heights, segment counts, scales, and orthographic sizes.
- Object origins and camera targets lie within bounds.
- Top camera is strictly vertical and north-up.
- Overall and detail cameras are orthographic and do not cross through their targets.
- Raw renders preserve geometry proportions at their fixed slot sizes: overall `944×532`, top `472×532`, and each detail `472×232`.
- `assumptions` contains every meaningful inferred structural fact.
- `finalStyle` adds no unrequested object, material claim, or environmental fact.
