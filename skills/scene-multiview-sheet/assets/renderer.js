import * as THREE from './three/three.module.min.js';

const DEFAULT_BACKGROUND = 0xf4f1e9;

function asVector3(value, fallback = [0, 0, 0]) {
  const source = Array.isArray(value) ? value : fallback;
  return new THREE.Vector3(source[0], source[1], source[2]);
}

function makeGeometry(object) {
  switch (object.type) {
    case 'box':
      return new THREE.BoxGeometry(...object.size);
    case 'cylinder':
      return new THREE.CylinderGeometry(
        object.radius,
        object.radius,
        object.height,
        object.radialSegments ?? 16,
      );
    case 'plane': {
      const geometry = new THREE.PlaneGeometry(object.size[0], object.size[1]);
      geometry.rotateX(-Math.PI / 2);
      return geometry;
    }
    case 'extrude': {
      const shape = new THREE.Shape();
      object.shape.forEach(([x, z], index) => {
        if (index === 0) shape.moveTo(x, z);
        else shape.lineTo(x, z);
      });
      shape.closePath();
      const geometry = new THREE.ExtrudeGeometry(shape, {
        depth: object.height,
        bevelEnabled: false,
        curveSegments: 1,
        steps: 1,
      });
      geometry.rotateX(-Math.PI / 2);
      return geometry;
    }
    case 'tube': {
      const curve = new THREE.CatmullRomCurve3(
        object.points.map((point) => asVector3(point)),
        false,
        'centripetal',
      );
      return new THREE.TubeGeometry(
        curve,
        object.tubularSegments ?? 32,
        object.radius,
        object.radialSegments ?? 8,
        false,
      );
    }
    default:
      throw new Error(`Unsupported geometry type: ${object.type}`);
  }
}

function makeMaterial(material = {}) {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(material.color ?? '#bdb9af'),
    roughness: material.roughness ?? 0.85,
    metalness: material.metalness ?? 0,
    side: THREE.DoubleSide,
  });
}

function addObject(scene, object, materials) {
  const geometry = makeGeometry(object);
  const material = makeMaterial(materials[object.material]);
  const count = object.repeat?.count ?? 1;
  const offset = asVector3(object.repeat?.offset);
  const basePosition = asVector3(object.position);
  const rotation = object.rotation ?? [0, 0, 0];
  const scale = object.scale ?? [1, 1, 1];

  for (let index = 0; index < count; index += 1) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = count === 1 ? object.id : `${object.id}:${index + 1}`;
    mesh.userData.sourceObjectId = object.id;
    mesh.position.copy(basePosition).addScaledVector(offset, index);
    mesh.rotation.set(rotation[0], rotation[1], rotation[2], 'XYZ');
    mesh.scale.set(scale[0], scale[1], scale[2]);
    mesh.castShadow = object.castShadow ?? true;
    mesh.receiveShadow = object.receiveShadow ?? true;
    scene.add(mesh);
  }
}

function resolveView(spec, viewKey) {
  if (viewKey === 'overall') return spec.views.overall;
  if (viewKey === 'top') return spec.views.top;
  const match = /^detail-(\d)$/.exec(viewKey);
  if (!match) throw new Error(`Unknown view: ${viewKey}`);
  return spec.views.details[Number(match[1]) - 1];
}

export function renderScene(spec, viewKey, options = {}) {
  const width = Number(options.width);
  const height = Number(options.height);
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
    throw new Error('renderScene requires explicit positive width and height');
  }
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(spec.renderStyle?.background ?? DEFAULT_BACKGROUND);

  for (const object of spec.objects) addObject(scene, object, spec.materials);

  const hemisphere = new THREE.HemisphereLight(0xffffff, 0x78736b, 1.6);
  scene.add(hemisphere);
  const key = new THREE.DirectionalLight(0xffffff, 3.2);
  key.position.set(8, 14, -10);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.near = 0.1;
  key.shadow.camera.far = 80;
  key.shadow.camera.left = -25;
  key.shadow.camera.right = 25;
  key.shadow.camera.top = 25;
  key.shadow.camera.bottom = -25;
  scene.add(key);

  const view = resolveView(spec, viewKey);
  const aspect = width / height;
  const halfHeight = view.orthoSize / 2;
  const camera = new THREE.OrthographicCamera(
    -halfHeight * aspect,
    halfHeight * aspect,
    halfHeight,
    -halfHeight,
    0.05,
    500,
  );
  camera.position.copy(asVector3(view.position));
  camera.up.copy(asVector3(view.up, [0, 1, 0]));
  camera.lookAt(asVector3(view.target));
  camera.updateProjectionMatrix();

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.domElement.style.width = `${width}px`;
  renderer.domElement.style.height = `${height}px`;
  renderer.domElement.style.maxWidth = 'none';
  renderer.domElement.style.maxHeight = 'none';
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  document.body.replaceChildren(renderer.domElement);
  renderer.render(scene, camera);
  window.__SCENE_READY__ = true;
  document.documentElement.dataset.sceneReady = 'true';
  document.documentElement.dataset.renderWidth = String(width);
  document.documentElement.dataset.renderHeight = String(height);
  document.documentElement.dataset.renderAspect = String(width / height);
  document.title = `READY:${viewKey}`;
  return { renderer, scene, camera };
}
