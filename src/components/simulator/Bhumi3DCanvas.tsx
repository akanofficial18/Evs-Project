import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CROP_BY_ID, INDIAN_CROPS } from '../../data/crops';
import { SOIL_BY_ID } from '../../data/soils';
import {
  CropMorphology,
  FieldPrepPreset,
  SimulatorState,
  SoilCropFieldResponse,
  SoilHorizon,
  SoilId,
  UserSoilChoice,
} from '../../types/bhumi';
import {
  computeSoilCropFieldResponse,
  evaluateCropVisualResponse,
} from '../../utils/soilComparisonEngine';
import { buildAllCropMorphologies, BuiltCropGeometry } from './cropModels';
import {
  applyBotanicalStressShader,
  createCropStressUniforms,
  CropStressUniforms,
} from './cropStressShader';

export type CameraPresetId = 'overview' | 'profile' | 'roots' | 'canopy' | 'topdown';

export interface SimDiagnostics {
  plantHealthPct: number;
  waterStatus: 'Dry Stress' | 'Optimal' | 'Waterlogged';
  stressReason: string;
  rootDepthCm: number;
  standSurvivalPct: number;
  soilGrowthLabel: string;
  verdictTier: 'perfect' | 'can-grow' | 'not-good';
  verdictText: string;
  colourText: string;
  sizeText: string;
  textureText: string;
}

interface Bhumi3DCanvasProps {
  simState: SimulatorState;
  cameraPreset: CameraPresetId;
  cameraPresetTrigger: number;
  onSelectLayer: (layerId: SoilHorizon['id'] | null) => void;
  onDiagnosticsChange?: (diag: SimDiagnostics) => void;
}

const CAMERA_PRESETS: Record<
  CameraPresetId,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  overview: { pos: [11.2, 7.6, 11.4], target: [0, -0.4, 0] },
  profile: { pos: [0.2, 0.8, 12.6], target: [0, -1.65, 0] },
  roots: { pos: [4.2, -0.5, 8.2], target: [0, -1.1, 1.4] },
  canopy: { pos: [6.8, 3.1, 6.8], target: [0, 0.65, 0] },
  topdown: { pos: [0.01, 15.2, 0.01], target: [0, 0, 0] },
};

// Reusable math objects outside animation loop (zero GC)
const _vec3 = new THREE.Vector3();
const _targetVec = new THREE.Vector3();
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _whiteTint = new THREE.Color(0xffffff);

interface PlantSlot {
  x: number;
  z: number;
  baseY: number;
  seedRot: number;
  scaleVar: number;
  zoneIndex: number;
  isZoneAnchor: boolean;
}

function getEffectiveSoilColor(
  baseHex: string,
  secondaryHex: string,
  soilChoice: UserSoilChoice,
  horizonId: SoilHorizon['id']
): { base: THREE.Color; sec: THREE.Color } {
  const base = new THREE.Color(baseHex);
  const sec = new THREE.Color(secondaryHex);

  if (horizonId === 'topsoil') {
    if (soilChoice === 'clay') {
      base.set('#3F362E');
      sec.set('#2B241E');
    } else if (soilChoice === 'loamy') {
      base.set('#5C4733');
      sec.set('#473524');
    } else if (soilChoice === 'sandy') {
      base.set('#D9BA7E');
      sec.set('#C1A062');
    }
  } else if (horizonId === 'subsoil') {
    if (soilChoice === 'clay') {
      base.set('#4C423A');
      sec.set('#3A322B');
    } else if (soilChoice === 'loamy') {
      base.set('#7D6142');
      sec.set('#664D32');
    }
  }
  return { base, sec };
}

function createSoilLayerTexture(
  baseHex: string,
  secondaryHex: string,
  horizonId: SoilHorizon['id'],
  moisture: number,
  soilChoice: UserSoilChoice,
  isTopSurface = false
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const { base, sec } = getEffectiveSoilColor(baseHex, secondaryHex, soilChoice, horizonId);

  const moistureFactor =
    horizonId === 'topsoil'
      ? THREE.MathUtils.lerp(1.24, 0.58, moisture / 100)
      : horizonId === 'subsoil'
      ? THREE.MathUtils.lerp(1.08, 0.76, moisture / 100)
      : 1.0;

  base.multiplyScalar(moistureFactor);
  sec.multiplyScalar(moistureFactor);

  ctx.fillStyle = `#${base.getHexString()}`;
  ctx.fillRect(0, 0, 512, 512);

  if (isTopSurface) {
    const stripeW = 512 / 8;
    for (let i = 0; i < 8; i++) {
      const grad = ctx.createLinearGradient(i * stripeW, 0, (i + 1) * stripeW, 0);
      grad.addColorStop(0, 'rgba(0,0,0,0.18)');
      grad.addColorStop(0.5, 'rgba(255,255,255,0.08)');
      grad.addColorStop(1, 'rgba(0,0,0,0.18)');
      ctx.fillStyle = grad;
      ctx.fillRect(i * stripeW, 0, stripeW, 512);
    }
  } else {
    for (let y = 0; y < 512; y += 18) {
      ctx.fillStyle = y % 36 === 0 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.05)';
      ctx.fillRect(0, y, 512, 9);
    }
  }

  let seed = (base.getHex() % 9973) + (isTopSurface ? 71 : 13);
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const count =
    horizonId === 'bedrock'
      ? 240
      : horizonId === 'weathered'
      ? 420
      : soilChoice === 'sandy'
      ? 1800
      : 1200;

  for (let i = 0; i < count; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const r =
      horizonId === 'weathered'
        ? 3 + rand() * 10
        : horizonId === 'bedrock'
        ? 8 + rand() * 20
        : soilChoice === 'sandy'
        ? 0.8 + rand() * 1.8
        : 1 + rand() * 3.5;

    ctx.fillStyle =
      rand() > 0.5
        ? `rgba(255,255,255,${soilChoice === 'sandy' ? 0.14 : horizonId === 'weathered' ? 0.16 : 0.08})`
        : `#${sec.getHexString()}`;
    ctx.beginPath();
    if (horizonId === 'bedrock') {
      ctx.rect(x, y, r * 1.6, r * 0.7);
    } else {
      ctx.ellipse(x, y, r, r * (0.6 + rand() * 0.5), rand() * Math.PI, 0, Math.PI * 2);
    }
    ctx.fill();
  }

  // Realistic clay/black Vertisol surface shrinkage cracks when dry
  const crackThreshold = soilChoice === 'clay' ? 40 : soilChoice === 'black' ? 35 : 24;
  if (isTopSurface && soilChoice !== 'sandy' && moisture < crackThreshold) {
    const crackAlpha = THREE.MathUtils.clamp((crackThreshold - moisture) / 26, 0.18, 0.9);
    ctx.strokeStyle = `rgba(18, 13, 9, ${crackAlpha})`;
    ctx.lineWidth = soilChoice === 'clay' || soilChoice === 'black' ? 2.8 : 1.6;
    const crackCount = soilChoice === 'clay' || soilChoice === 'black' ? 44 : 22;
    for (let c = 0; c < crackCount; c++) {
      let cx = rand() * 512;
      let cy = rand() * 512;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      for (let s = 0; s < 5; s++) {
        cx += (rand() - 0.5) * 48;
        cy += (rand() - 0.5) * 48;
        ctx.lineTo(cx, cy);
      }
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function isTreeMorphology(morphology: CropMorphology): boolean {
  return (
    morphology === 'tree_mango' ||
    morphology === 'tree_coconut' ||
    morphology === 'tree_neem' ||
    morphology === 'tree_moringa'
  );
}

function computeZoneIndex(x: number, z: number): number {
  const col = Math.min(3, Math.max(0, Math.floor(((x + 4.0) / 8.0) * 4)));
  const row = Math.min(3, Math.max(0, Math.floor(((z + 4.0) / 8.0) * 4)));
  return row * 4 + col;
}

export const Bhumi3DCanvas: React.FC<Bhumi3DCanvasProps> = ({
  simState,
  cameraPreset,
  cameraPresetTrigger,
  onSelectLayer,
  onDiagnosticsChange,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const simRef = useRef<SimulatorState>(simState);
  const onSelectLayerRef = useRef(onSelectLayer);
  const onDiagRef = useRef(onDiagnosticsChange);
  const [webglLost, setWebglLost] = useState(false);

  simRef.current = simState;
  onSelectLayerRef.current = onSelectLayer;
  onDiagRef.current = onDiagnosticsChange;

  const cameraGoalRef = useRef<{
    active: boolean;
    pos: THREE.Vector3;
    target: THREE.Vector3;
  }>({
    active: false,
    pos: new THREE.Vector3(...CAMERA_PRESETS.overview.pos),
    target: new THREE.Vector3(...CAMERA_PRESETS.overview.target),
  });

  const lastSoilMoistureTextureKey = useRef('');

  useEffect(() => {
    const preset = CAMERA_PRESETS[cameraPreset];
    cameraGoalRef.current.pos.set(...preset.pos);
    cameraGoalRef.current.target.set(...preset.target);
    cameraGoalRef.current.active = true;
  }, [cameraPreset, cameraPresetTrigger]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      try {
        const gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const width = container.clientWidth || 960;
    const height = container.clientHeight || 580;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#DCE7DE');
    scene.fog = new THREE.FogExp2('#DCE7DE', 0.014);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 180);
    camera.position.set(...CAMERA_PRESETS.overview.pos);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.appendChild(renderer.domElement);

    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglLost(true);
    };
    const handleContextRestored = () => {
      setWebglLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    const hemiLight = new THREE.HemisphereLight(0xd9ecff, 0x6b563e, 0.85);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff1d6, 2.0);
    sunLight.position.set(14, 20, 11);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.set(1024, 1024);
    sunLight.shadow.camera.left = -10;
    sunLight.shadow.camera.right = 10;
    sunLight.shadow.camera.top = 10;
    sunLight.shadow.camera.bottom = -10;
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = 48;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.02;
    scene.add(sunLight);

    const rimLight = new THREE.DirectionalLight(0xb8d9c8, 0.65);
    rimLight.position.set(-12, 8, -10);
    scene.add(rimLight);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...CAMERA_PRESETS.overview.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 5.5;
    controls.maxDistance = 26;
    controls.maxPolarAngle = Math.PI * 0.68;
    controls.minPolarAngle = 0.14;
    controls.addEventListener('start', () => {
      cameraGoalRef.current.active = false;
    });

    // Extended landscape surroundings
    const surroundGroup = new THREE.Group();
    const surroundGeo = new THREE.RingGeometry(7.2, 85, 48);
    const surroundMat = new THREE.MeshStandardMaterial({
      color: 0xc5d2be,
      roughness: 0.96,
      metalness: 0.0,
    });
    const surroundPlane = new THREE.Mesh(surroundGeo, surroundMat);
    surroundPlane.rotation.x = -Math.PI / 2;
    surroundPlane.position.y = -3.82;
    surroundPlane.receiveShadow = true;
    surroundGroup.add(surroundPlane);

    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = 256;
    shadowCanvas.height = 256;
    const sctx = shadowCanvas.getContext('2d')!;
    const grad = sctx.createRadialGradient(128, 128, 22, 128, 128, 120);
    grad.addColorStop(0, 'rgba(18, 28, 20, 0.42)');
    grad.addColorStop(0.68, 'rgba(18, 28, 20, 0.18)');
    grad.addColorStop(1, 'rgba(18, 28, 20, 0.0)');
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 256, 256);
    const contactTex = new THREE.CanvasTexture(shadowCanvas);
    const contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(13.5, 13.5),
      new THREE.MeshBasicMaterial({
        map: contactTex,
        transparent: true,
        depthWrite: false,
      })
    );
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = -3.79;
    surroundGroup.add(contactShadow);

    const hillMat = new THREE.MeshStandardMaterial({
      color: 0xaabca8,
      roughness: 0.95,
      metalness: 0,
    });
    for (let i = 0; i < 14; i++) {
      const angle = (i / 14) * Math.PI * 2;
      const dist = 36 + (i % 3) * 9;
      const hill = new THREE.Mesh(
        new THREE.ConeGeometry(10 + (i % 4) * 3.5, 4.5 + (i % 3) * 2.2, 7),
        hillMat
      );
      hill.position.set(Math.cos(angle) * dist, -2.1, Math.sin(angle) * dist);
      hill.scale.set(1.5, 0.65, 1.1);
      surroundGroup.add(hill);
    }
    scene.add(surroundGroup);

    // Hero Agricultural Plot Cutaway (8.4m x 8.4m, 4 clickable underground horizons)
    const PLOT_SIZE = 8.4;
    const plotRoot = new THREE.Group();
    scene.add(plotRoot);

    const layerIds: SoilHorizon['id'][] = ['topsoil', 'subsoil', 'weathered', 'bedrock'];
    const layerThicknesses = [0.82, 1.08, 0.88, 0.82];
    const layerBaseY: number[] = [];
    {
      let curTop = 0;
      for (let i = 0; i < 4; i++) {
        layerBaseY.push(curTop - layerThicknesses[i] / 2);
        curTop -= layerThicknesses[i];
      }
    }

    const layerMeshes: Record<SoilHorizon['id'], THREE.Mesh> = {} as Record<SoilHorizon['id'], THREE.Mesh>;
    const layerMaterials: Record<
      SoilHorizon['id'],
      { side: THREE.MeshStandardMaterial; top: THREE.MeshStandardMaterial }
    > = {} as Record<SoilHorizon['id'], { side: THREE.MeshStandardMaterial; top: THREE.MeshStandardMaterial }>;
    const clickableLayers: THREE.Object3D[] = [];

    layerIds.forEach((id, idx) => {
      const geo = new THREE.BoxGeometry(PLOT_SIZE, layerThicknesses[idx], PLOT_SIZE);
      const sideMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: id === 'bedrock' ? 0.88 : 0.92,
        metalness: id === 'bedrock' ? 0.08 : 0.02,
      });
      const topMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: id === 'topsoil' ? 0.88 : 0.92,
        metalness: 0.02,
      });
      const mesh = new THREE.Mesh(geo, [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]);
      mesh.position.y = layerBaseY[idx];
      mesh.receiveShadow = true;
      mesh.castShadow = idx === 0;
      mesh.userData.layerId = id;
      mesh.layers.enable(1);
      plotRoot.add(mesh);
      layerMeshes[id] = mesh;
      layerMaterials[id] = { side: sideMat, top: topMat };
      clickableLayers.push(mesh);
    });

    // Dynamic soil surface material shared by plowed ridges/mounds/bunds (automatically re-tinted per soil)
    const soilFeatureMat = new THREE.MeshStandardMaterial({
      color: 0x5c4632,
      roughness: 0.92,
      metalness: 0.0,
    });
    const mulchStripMat = new THREE.MeshStandardMaterial({
      color: 0x262926,
      roughness: 0.55,
      metalness: 0.05,
    });
    const strawMulchMat = new THREE.MeshStandardMaterial({
      color: 0xc2a35b,
      roughness: 0.88,
      metalness: 0.0,
    });
    const trellisWoodMat = new THREE.MeshStandardMaterial({
      color: 0x7c5a3c,
      roughness: 0.88,
      metalness: 0.02,
    });
    const trellisWireMat = new THREE.MeshStandardMaterial({
      color: 0xc4ccd1,
      roughness: 0.35,
      metalness: 0.82,
    });

    // Dynamic Field Bed Architecture Group (rebuilt per crop FieldPrepPreset!)
    const fieldPrepGroup = new THREE.Group();
    plotRoot.add(fieldPrepGroup);
    const fieldPrepGeometries: THREE.BufferGeometry[] = [];

    // Field border corner posts & Solar Sensor Mast
    const propsGroup = new THREE.Group();
    const postMat = new THREE.MeshStandardMaterial({ color: 0x6f5138, roughness: 0.88, metalness: 0.04 });
    const postCapMat = new THREE.MeshStandardMaterial({ color: 0x4b3624, roughness: 0.65, metalness: 0.1 });
    const corners: [number, number][] = [
      [-4.02, -4.02],
      [4.02, -4.02],
      [-4.02, 4.02],
      [4.02, 4.02],
    ];
    corners.forEach(([cx, cz]) => {
      const postGroup = new THREE.Group();
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.068, 0.72, 8), postMat);
      post.position.y = 0.36;
      post.castShadow = true;
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.062, 0.07, 8), postCapMat);
      cap.position.y = 0.74;
      postGroup.add(post, cap);
      postGroup.position.set(cx, 0, cz);
      propsGroup.add(postGroup);
    });

    const backBund = new THREE.Mesh(new THREE.BoxGeometry(PLOT_SIZE, 0.16, 0.24), soilFeatureMat);
    backBund.position.set(0, 0.08, -PLOT_SIZE / 2 + 0.12);
    backBund.receiveShadow = true;
    const leftBund = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, PLOT_SIZE), soilFeatureMat);
    leftBund.position.set(-PLOT_SIZE / 2 + 0.12, 0.08, 0);
    leftBund.receiveShadow = true;
    propsGroup.add(backBund, leftBund);

    const sensorMast = new THREE.Group();
    const metalMat = new THREE.MeshStandardMaterial({ color: 0xd8dee2, roughness: 0.32, metalness: 0.78 });
    const darkMetalMat = new THREE.MeshStandardMaterial({ color: 0x263238, roughness: 0.45, metalness: 0.6 });
    const solarPanelMat = new THREE.MeshStandardMaterial({ color: 0x163859, roughness: 0.18, metalness: 0.45 });
    const sensorBase = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.12, 12), darkMetalMat);
    sensorBase.position.y = 0.06;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.045, 2.35, 10), metalMat);
    pole.position.y = 1.22;
    pole.castShadow = true;
    const sensorBox = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.3, 0.18), metalMat);
    sensorBox.position.set(0, 1.35, 0.1);
    const solarArm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.26), darkMetalMat);
    solarArm.position.set(0, 1.85, 0.08);
    const solarPlate = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.035, 0.38), solarPanelMat);
    solarPlate.position.set(0, 1.94, 0.15);
    solarPlate.rotation.x = 0.48;
    const anemometerHub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.14, 10), darkMetalMat);
    anemometerHub.position.y = 2.42;
    const windSpinner = new THREE.Group();
    windSpinner.position.y = 2.48;
    for (let a = 0; a < 3; a++) {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.22, 6), metalMat);
      arm.rotation.z = Math.PI / 2;
      arm.rotation.y = (a * Math.PI * 2) / 3;
      const cup = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 6), metalMat);
      cup.position.set(Math.cos((a * Math.PI * 2) / 3) * 0.16, 0, Math.sin((a * Math.PI * 2) / 3) * 0.16);
      windSpinner.add(arm, cup);
    }
    sensorMast.add(sensorBase, pole, sensorBox, solarArm, solarPlate, anemometerHub, windSpinner);
    sensorMast.position.set(3.65, 0, -3.65);
    propsGroup.add(sensorMast);
    plotRoot.add(propsGroup);

    // Botanical Species Library (22 distinct sculpted geometries)
    const morphLibrary: Record<CropMorphology, BuiltCropGeometry> = buildAllCropMorphologies();
    const plantBatchGroup = new THREE.Group();
    plotRoot.add(plantBatchGroup);

    interface MorphBatch {
      built: BuiltCropGeometry;
      stemInst: THREE.InstancedMesh;
      leafInst: THREE.InstancedMesh;
      fruitInst: THREE.InstancedMesh;
      rootInst: THREE.InstancedMesh;
      stemMat: THREE.MeshStandardMaterial;
      leafMat: THREE.MeshStandardMaterial;
      fruitMat: THREE.MeshStandardMaterial;
      rootMat: THREE.MeshStandardMaterial;
      stemUniforms: CropStressUniforms;
      leafUniforms: CropStressUniforms;
      fruitUniforms: CropStressUniforms;
      slotIndices: number[];
    }

    let activeMorphBatches = new Map<CropMorphology, MorphBatch>();
    let activeBatchSignature = '';
    let activeFieldPrep: FieldPrepPreset | null = null;
    let plantLayout: PlantSlot[] = [];
    let activeRowXs: number[] = [];

    // Dynamic Front Cutaway Roots & Drip Lines
    const cutawayRootGroup = new THREE.Group();
    const cutawayRootMat = new THREE.MeshStandardMaterial({
      color: 0xefe6cf,
      roughness: 0.8,
      metalness: 0.0,
    });
    let cutawayRootMeshes: THREE.Mesh[] = [];
    const cutawayRootGeos: THREE.BufferGeometry[] = [];
    plotRoot.add(cutawayRootGroup);

    const dripGroup = new THREE.Group();
    const dripPipeMat = new THREE.MeshStandardMaterial({ color: 0x1e2421, roughness: 0.48, metalness: 0.2 });
    const dripEmitterMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.45,
      roughness: 0.2,
    });
    const dripGeos: THREE.BufferGeometry[] = [];
    plotRoot.add(dripGroup);

    function clearFieldPrepAndLayout() {
      while (fieldPrepGroup.children.length > 0) {
        fieldPrepGroup.remove(fieldPrepGroup.children[0]);
      }
      while (fieldPrepGeometries.length > 0) {
        fieldPrepGeometries.pop()?.dispose();
      }
      while (cutawayRootGroup.children.length > 0) {
        cutawayRootGroup.remove(cutawayRootGroup.children[0]);
      }
      while (cutawayRootGeos.length > 0) {
        cutawayRootGeos.pop()?.dispose();
      }
      cutawayRootMeshes = [];

      while (dripGroup.children.length > 0) {
        dripGroup.remove(dripGroup.children[0]);
      }
      while (dripGeos.length > 0) {
        dripGeos.pop()?.dispose();
      }
    }

    function rebuildFieldArchitecture(prep: FieldPrepPreset) {
      clearFieldPrepAndLayout();
      activeFieldPrep = prep;
      plantLayout = [];
      activeRowXs = [];
      const seenZoneAnchor = new Set<number>();

      const pushSlot = (x: number, z: number, baseY: number, idx: number, scaleBias = 1.0) => {
        const zoneIndex = computeZoneIndex(x, z);
        const isZoneAnchor = !seenZoneAnchor.has(zoneIndex);
        if (isZoneAnchor) seenZoneAnchor.add(zoneIndex);
        plantLayout.push({
          x,
          z,
          baseY,
          seedRot: (idx * 1.618) % (Math.PI * 2),
          scaleVar: scaleBias * (0.9 + ((idx * 37) % 21) / 100),
          zoneIndex,
          isZoneAnchor,
        });
      };

      if (prep === 'paddy_basin') {
        // Sunken rice paddy bays with inner water-retaining earthen bunds + 9x9 hill spacing
        const frontBundGeo = new THREE.BoxGeometry(PLOT_SIZE - 0.1, 0.18, 0.22);
        const rightBundGeo = new THREE.BoxGeometry(0.22, 0.18, PLOT_SIZE - 0.1);
        const dividerGeo = new THREE.BoxGeometry(PLOT_SIZE - 0.3, 0.14, 0.16);
        fieldPrepGeometries.push(frontBundGeo, rightBundGeo, dividerGeo);

        const fb = new THREE.Mesh(frontBundGeo, soilFeatureMat);
        fb.position.set(0, 0.08, PLOT_SIZE / 2 - 0.15);
        const rb = new THREE.Mesh(rightBundGeo, soilFeatureMat);
        rb.position.set(PLOT_SIZE / 2 - 0.15, 0.08, 0);
        const div = new THREE.Mesh(dividerGeo, soilFeatureMat);
        div.position.set(0, 0.06, 0);
        fb.receiveShadow = rb.receiveShadow = div.receiveShadow = true;
        fieldPrepGroup.add(fb, rb, div);

        const cols = 9;
        const rows = 9;
        for (let r = 0; r < cols; r++) {
          const rx = -3.2 + r * 0.8;
          activeRowXs.push(rx);
          for (let p = 0; p < rows; p++) {
            const z = -3.2 + p * 0.8 + Math.sin(r * 2 + p) * 0.04;
            if (Math.abs(z) < 0.16) continue; // avoid center divider bund
            pushSlot(rx + Math.cos(p * 3) * 0.04, z, 0.01, r * rows + p, 0.96);
          }
        }
      } else if (prep === 'dense_drilled') {
        // Finely seed-drilled grain / pulse / mustard beds (10 x 9 dense rows!)
        const drillGeo = new THREE.BoxGeometry(0.22, 0.04, PLOT_SIZE - 0.5);
        fieldPrepGeometries.push(drillGeo);
        const cols = 10;
        const rows = 9;
        for (let r = 0; r < cols; r++) {
          const rx = -3.3 + r * 0.73;
          activeRowXs.push(rx);
          const drill = new THREE.Mesh(drillGeo, soilFeatureMat);
          drill.position.set(rx, 0.015, 0);
          drill.receiveShadow = true;
          fieldPrepGroup.add(drill);

          for (let p = 0; p < rows; p++) {
            const z = -3.25 + p * 0.81 + Math.sin(r + p * 2.1) * 0.04;
            pushSlot(rx + Math.cos(r * 3 + p) * 0.04, z, 0.03, r * rows + p, 0.92);
          }
        }
      } else if (prep === 'wide_furrows') {
        // 5 deep tall-row ridges for Maize, Sugarcane, Cotton, Bajra, Sorghum, Tur
        const ridgeGeo = new THREE.CylinderGeometry(0.24, 0.44, PLOT_SIZE - 0.5, 6);
        ridgeGeo.rotateX(Math.PI / 2);
        fieldPrepGeometries.push(ridgeGeo);
        const cols = 5;
        const rows = 6;
        for (let r = 0; r < cols; r++) {
          const rx = -2.8 + r * 1.4;
          activeRowXs.push(rx);
          const ridge = new THREE.Mesh(ridgeGeo, soilFeatureMat);
          ridge.position.set(rx, 0.08, 0);
          ridge.scale.set(1.1, 0.56, 1);
          ridge.receiveShadow = ridge.castShadow = true;
          fieldPrepGroup.add(ridge);

          for (let p = 0; p < rows; p++) {
            const z = -2.95 + p * 1.18 + Math.sin(r * 2.5 + p) * 0.05;
            pushSlot(rx, z, 0.14, r * rows + p, 1.06);
          }
        }
      } else if (prep === 'trellis_rows') {
        // AOC Tomato Farm inspired: raised plastic/straw-mulched beds + wooden stakes + 2 horizontal trellis wires!
        const bedGeo = new THREE.BoxGeometry(0.76, 0.14, PLOT_SIZE - 0.55);
        const mulchGeo = new THREE.BoxGeometry(0.68, 0.025, PLOT_SIZE - 0.65);
        const stakeGeo = new THREE.CylinderGeometry(0.028, 0.034, 1.18, 6);
        const wireGeo = new THREE.CylinderGeometry(0.008, 0.008, PLOT_SIZE - 0.75, 5);
        wireGeo.rotateX(Math.PI / 2);
        fieldPrepGeometries.push(bedGeo, mulchGeo, stakeGeo, wireGeo);

        const cols = 5;
        const rows = 7;
        for (let r = 0; r < cols; r++) {
          const rx = -2.8 + r * 1.4;
          activeRowXs.push(rx);

          const bed = new THREE.Mesh(bedGeo, soilFeatureMat);
          bed.position.set(rx, 0.06, 0);
          bed.receiveShadow = true;

          const mulch = new THREE.Mesh(mulchGeo, mulchStripMat);
          mulch.position.set(rx, 0.135, 0);
          mulch.receiveShadow = true;
          fieldPrepGroup.add(bed, mulch);

          // 3 Wooden trellis stakes per row + 2 wire tiers
          [-3.45, 0, 3.45].forEach((sz) => {
            const stake = new THREE.Mesh(stakeGeo, trellisWoodMat);
            stake.position.set(rx + 0.1, 0.62, sz);
            stake.castShadow = true;
            fieldPrepGroup.add(stake);
          });
          [0.48, 0.92].forEach((wy) => {
            const wire = new THREE.Mesh(wireGeo, trellisWireMat);
            wire.position.set(rx + 0.1, wy, 0);
            fieldPrepGroup.add(wire);
          });

          for (let p = 0; p < rows; p++) {
            const z = -2.95 + p * 0.98;
            pushSlot(rx, z, 0.14, r * rows + p, 1.0);
          }
        }
      } else if (prep === 'mound_tuber') {
        // 6 high peaked hilled mounds for Potato, Turmeric, Groundnut
        const moundGeo = new THREE.CylinderGeometry(0.14, 0.44, PLOT_SIZE - 0.55, 5);
        moundGeo.rotateX(Math.PI / 2);
        fieldPrepGeometries.push(moundGeo);

        const cols = 6;
        const rows = 7;
        for (let r = 0; r < cols; r++) {
          const rx = -3.0 + r * 1.2;
          activeRowXs.push(rx);
          const mound = new THREE.Mesh(moundGeo, soilFeatureMat);
          mound.position.set(rx, 0.1, 0);
          mound.scale.set(1.08, 0.72, 1);
          mound.receiveShadow = mound.castShadow = true;
          fieldPrepGroup.add(mound);

          for (let p = 0; p < rows; p++) {
            const z = -2.95 + p * 0.98;
            pushSlot(rx, z, 0.18, r * rows + p, 1.0);
          }
        }
      } else if (prep === 'flat_veg_bed') {
        // 4 wide raised flat beds with walking paths for Onion
        const wideBedGeo = new THREE.BoxGeometry(1.38, 0.14, PLOT_SIZE - 0.55);
        fieldPrepGeometries.push(wideBedGeo);

        const bedCenters = [-2.85, -0.95, 0.95, 2.85];
        bedCenters.forEach((bx) => {
          const bed = new THREE.Mesh(wideBedGeo, soilFeatureMat);
          bed.position.set(bx, 0.06, 0);
          bed.receiveShadow = true;
          fieldPrepGroup.add(bed);
        });

        let slotIdx = 0;
        bedCenters.forEach((bx) => {
          [-0.36, 0.36].forEach((offset) => {
            const rx = bx + offset;
            activeRowXs.push(rx);
            for (let p = 0; p < 9; p++) {
              const z = -3.2 + p * 0.8;
              pushSlot(rx, z, 0.12, slotIdx++, 1.0);
            }
          });
        });
      } else {
        // orchard_basins: Wide 3x3 orchard grid with circular earthen watering basins + straw mulch discs!
        const basinRimGeo = new THREE.TorusGeometry(0.68, 0.08, 6, 18);
        basinRimGeo.rotateX(Math.PI / 2);
        const mulchDiscGeo = new THREE.CylinderGeometry(0.6, 0.62, 0.03, 16);
        fieldPrepGeometries.push(basinRimGeo, mulchDiscGeo);

        const treeCoords = [-2.55, 0, 2.55];
        treeCoords.forEach((tx) => activeRowXs.push(tx));

        let idx = 0;
        treeCoords.forEach((tx) => {
          treeCoords.forEach((tz) => {
            const rim = new THREE.Mesh(basinRimGeo, soilFeatureMat);
            rim.position.set(tx, 0.04, tz);
            rim.receiveShadow = true;

            const disc = new THREE.Mesh(mulchDiscGeo, strawMulchMat);
            disc.position.set(tx, 0.02, tz);
            disc.receiveShadow = true;
            fieldPrepGroup.add(rim, disc);

            pushSlot(tx, tz, 0.03, idx++, 1.0);
          });
        });
      }

      // Build matching front cutaway roots aligned with active row positions
      const rootConeGeo = new THREE.ConeGeometry(0.034, 1.1, 6);
      const branchConeGeo = new THREE.ConeGeometry(0.018, 0.6, 5);
      cutawayRootGeos.push(rootConeGeo, branchConeGeo);
      activeRowXs.slice(0, 8).forEach((rx) => {
        const mainRoot = new THREE.Mesh(rootConeGeo, cutawayRootMat);
        mainRoot.rotation.x = Math.PI;
        mainRoot.position.set(rx, -0.56, PLOT_SIZE / 2 + 0.025);
        cutawayRootGroup.add(mainRoot);
        cutawayRootMeshes.push(mainRoot);

        [-1, 1].forEach((dir) => {
          const branch = new THREE.Mesh(branchConeGeo, cutawayRootMat);
          branch.rotation.x = Math.PI;
          branch.rotation.z = dir * 0.44;
          branch.position.set(rx + dir * 0.14, -0.42, PLOT_SIZE / 2 + 0.028);
          cutawayRootGroup.add(branch);
          cutawayRootMeshes.push(branch);
        });
      });

      // Build matching drip pipes & emitters along active rows
      const pipeGeo = new THREE.CylinderGeometry(0.02, 0.02, PLOT_SIZE - 0.65, 6);
      pipeGeo.rotateX(Math.PI / 2);
      const emitterGeo = new THREE.SphereGeometry(0.036, 6, 6);
      dripGeos.push(pipeGeo, emitterGeo);

      activeRowXs.forEach((rx) => {
        const pipe = new THREE.Mesh(pipeGeo, dripPipeMat);
        pipe.position.set(rx + 0.18, 0.07, 0);
        dripGroup.add(pipe);
        for (let e = 0; e < 6; e++) {
          const drop = new THREE.Mesh(emitterGeo, dripEmitterMat);
          drop.position.set(rx + 0.18, 0.06, -2.8 + e * 1.12);
          dripGroup.add(drop);
        }
      });

      activeBatchSignature = '';
    }

    function disposeActiveBatches() {
      activeMorphBatches.forEach((b) => {
        plantBatchGroup.remove(b.stemInst, b.leafInst, b.fruitInst, b.rootInst);
        b.stemInst.dispose();
        b.leafInst.dispose();
        b.fruitInst.dispose();
        b.rootInst.dispose();
        b.stemMat.dispose();
        b.leafMat.dispose();
        b.fruitMat.dispose();
        b.rootMat.dispose();
      });
      activeMorphBatches.clear();
    }

    const sprinklerGroup = new THREE.Group();
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xc29b45, roughness: 0.3, metalness: 0.85 });
    const sprinklerHeads: THREE.Object3D[] = [];
    const sprinklerPositions: [number, number][] = [
      [-2.1, -2.1],
      [2.1, -2.1],
      [-2.1, 2.1],
      [2.1, 2.1],
    ];
    sprinklerPositions.forEach(([sx, sz]) => {
      const unit = new THREE.Group();
      const riser = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.032, 0.92, 8), darkMetalMat);
      riser.position.y = 0.46;
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.08, 8), brassMat);
      collar.position.y = 0.92;
      const nozzleBar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.038, 0.045), brassMat);
      nozzleBar.position.y = 0.98;
      unit.add(riser, collar, nozzleBar);
      unit.position.set(sx, 0, sz);
      sprinklerGroup.add(unit);
      sprinklerHeads.push(nozzleBar);
    });
    const SPRAY_COUNT = 160;
    const sprayGeo = new THREE.SphereGeometry(0.032, 5, 5);
    const sprayMat = new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.72 });
    const sprayInstanced = new THREE.InstancedMesh(sprayGeo, sprayMat, SPRAY_COUNT);
    sprayInstanced.frustumCulled = false;
    sprinklerGroup.add(sprayInstanced);
    plotRoot.add(sprinklerGroup);

    const floodMat = new THREE.MeshPhysicalMaterial({
      color: 0x3b82a6,
      roughness: 0.14,
      metalness: 0.08,
      transparent: true,
      opacity: 0.56,
      clearcoat: 0.85,
      depthWrite: false,
    });
    const floodSheet = new THREE.Mesh(new THREE.PlaneGeometry(PLOT_SIZE - 0.32, PLOT_SIZE - 0.32), floodMat);
    floodSheet.rotation.x = -Math.PI / 2;
    floodSheet.position.y = 0.08;
    floodSheet.renderOrder = 3;
    plotRoot.add(floodSheet);

    // Underground Water Table & Percolation Flow
    const waterTableMat = new THREE.MeshStandardMaterial({
      color: 0x2563eb,
      emissive: 0x1d4ed8,
      emissiveIntensity: 0.25,
      roughness: 0.25,
      metalness: 0.1,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    const waterTableMesh = new THREE.Mesh(
      new THREE.BoxGeometry(PLOT_SIZE + 0.06, 0.16, PLOT_SIZE + 0.06),
      waterTableMat
    );
    waterTableMesh.position.y = -2.2;
    waterTableMesh.renderOrder = 2;
    plotRoot.add(waterTableMesh);

    const WATER_PARTICLES = 90;
    const waterDropGeo = new THREE.SphereGeometry(0.048, 6, 6);
    const waterDropMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85 });
    const waterFlowInstanced = new THREE.InstancedMesh(waterDropGeo, waterDropMat, WATER_PARTICLES);
    waterFlowInstanced.frustumCulled = false;
    plotRoot.add(waterFlowInstanced);

    // Nutrient Distribution (N-P-K glowing mineral nodes)
    const NUTRIENT_COUNT = 96;
    const nutrientGeo = new THREE.OctahedronGeometry(0.055, 0);
    const nutrientMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x111111,
      roughness: 0.35,
      metalness: 0.1,
    });
    const nutrientInstanced = new THREE.InstancedMesh(nutrientGeo, nutrientMat, NUTRIENT_COUNT);
    nutrientInstanced.frustumCulled = false;
    const nutrientMeta: { side: 'front' | 'right'; u: number; depth: number; type: number }[] = [];
    for (let i = 0; i < NUTRIENT_COUNT; i++) {
      const side = i % 2 === 0 ? 'front' : 'right';
      const u = -3.7 + ((i * 79) % 74) / 10;
      const depth = -0.14 - ((i * 31) % 130) / 100;
      const type = i % 3;
      nutrientMeta.push({ side, u, depth, type });
      _color.setHex(type === 0 ? 0x34d399 : type === 1 ? 0xf59e0b : 0xa78bfa);
      nutrientInstanced.setColorAt(i, _color);
    }
    if (nutrientInstanced.instanceColor) nutrientInstanced.instanceColor.needsUpdate = true;
    plotRoot.add(nutrientInstanced);

    // Rainfall Particle System
    const RAIN_COUNT = 220;
    const rainGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.58, 4);
    const rainMat = new THREE.MeshBasicMaterial({
      color: 0xcbe8ff,
      transparent: true,
      opacity: 0.62,
    });
    const rainInstanced = new THREE.InstancedMesh(rainGeo, rainMat, RAIN_COUNT);
    rainInstanced.frustumCulled = false;
    const rainSeeds = Array.from({ length: RAIN_COUNT }, (_, i) => ({
      x: ((i * 47) % 110) / 10 - 5.5,
      y: ((i * 29) % 80) / 10,
      z: ((i * 67) % 110) / 10 - 5.5,
      speed: 7.5 + (i % 5) * 1.2,
    }));
    scene.add(rainInstanced);

    const activeTextures: THREE.Texture[] = [];

    function rebuildSoilTextures(soilId: SoilId, moisture: number, soilChoice: UserSoilChoice) {
      const soil = SOIL_BY_ID[soilId];
      const mBucket = Math.round(moisture / 8) * 8;
      const key = `${soilId}-${soilChoice}-${mBucket}`;
      if (lastSoilMoistureTextureKey.current === key) return;
      lastSoilMoistureTextureKey.current = key;

      while (activeTextures.length) {
        activeTextures.pop()?.dispose();
      }

      soil.horizons.forEach((h) => {
        const mats = layerMaterials[h.id];
        if (!mats) return;
        const sideTex = createSoilLayerTexture(h.colorHex, h.secondaryHex, h.id, mBucket, soilChoice, false);
        sideTex.anisotropy = maxAnisotropy;
        mats.side.map = sideTex;
        mats.side.roughness = h.id === 'topsoil' ? THREE.MathUtils.lerp(0.95, 0.45, mBucket / 100) : 0.9;
        mats.side.needsUpdate = true;
        activeTextures.push(sideTex);

        const topTex = createSoilLayerTexture(h.colorHex, h.secondaryHex, h.id, mBucket, soilChoice, h.id === 'topsoil');
        topTex.anisotropy = maxAnisotropy;
        mats.top.map = topTex;
        mats.top.roughness = h.id === 'topsoil' ? THREE.MathUtils.lerp(0.96, 0.34, mBucket / 100) : 0.9;
        mats.top.needsUpdate = true;
        activeTextures.push(topTex);
      });

      const topH = soil.horizons[0];
      const { base } = getEffectiveSoilColor(topH.colorHex, topH.secondaryHex, soilChoice, 'topsoil');
      base.multiplyScalar(THREE.MathUtils.lerp(1.18, 0.62, mBucket / 100));
      soilFeatureMat.color.copy(base);
      soilFeatureMat.roughness = THREE.MathUtils.lerp(0.95, 0.42, mBucket / 100);
    }

    function computePlotHealth(state: SimulatorState): {
      diag: SimDiagnostics;
      fieldResponse: SoilCropFieldResponse;
      soilVigorMultiplier: number;
      soilRootFactor: number;
      drainageSpeed: number;
      waterlogThresh: number;
      dryThresh: number;
      droughtStress: number;
      nutrientStress: number;
      heatStress: number;
      coldStress: number;
      waterlogStress: number;
      wetnessFactor: number;
      vigorFactor: number;
      weatherSizeFactor: number;
      weatherFruitFactor: number;
    } {
      const crop = CROP_BY_ID[state.cropId] ?? CROP_BY_ID['rice-indrayani'];
      const sc: UserSoilChoice = state.soilChoice ?? 'black';
      const fieldResponse = computeSoilCropFieldResponse(crop, sc, state.irrigation);
      const visual = evaluateCropVisualResponse({
        crop,
        soilChoice: sc,
        irrigation: state.irrigation,
        temperatureC: state.temperatureC,
        moisturePct: state.moisture,
        rainfallPct: state.rainfall,
        sunlightHours: state.sunlightHours,
        soilPh: state.soilPh,
        nutrientLevel: state.nutrientLevel,
        fertilizerKgPerAcre: state.fertilizerKgPerAcre,
        growthProgress: state.growthProgress,
      });

      const dryThresh = sc === 'sandy' ? 38 : sc === 'red' ? 31 : 25;
      const waterlogThresh = sc === 'clay' ? 72 : sc === 'black' ? 78 : sc === 'sandy' ? 96 : 85;
      const drainageSpeed = sc === 'sandy' ? 2.1 : sc === 'red' ? 1.35 : sc === 'clay' ? 0.45 : sc === 'black' ? 0.62 : 1.0;

      let health = fieldResponse.suitabilityPct + 6;
      const stressNotes: string[] = [];
      let waterStatus: SimDiagnostics['waterStatus'] = 'Optimal';

      const soilVigorMultiplier = THREE.MathUtils.clamp(
        0.70 + (fieldResponse.suitabilityPct / 100) * 0.40,
        0.68,
        1.14
      );
      let soilRootFactor = fieldResponse.rootDepthFactor;

      if (fieldResponse.verdict === 'High Risk' || fieldResponse.verdict === 'Needs Care') {
        stressNotes.push(fieldResponse.summaryLabel);
      }

      if (state.soilId === 'mountain') {
        soilRootFactor = Math.min(soilRootFactor, 0.68);
      }

      if (state.moisture < dryThresh) {
        waterStatus = 'Dry Stress';
        health -= crop.droughtTolerance === 'High' ? 10 : 28;
        stressNotes.push(sc === 'sandy' ? 'Sandy soil dried out' : 'Low soil moisture');
      } else if (
        sc !== 'sandy' &&
        (state.moisture > waterlogThresh || (state.irrigation === 'Flood' && state.rainfall > 62))
      ) {
        waterStatus = 'Waterlogged';
        health -= crop.waterloggingTolerance === 'High' ? 4 : 26;
        stressNotes.push('Waterlogged root zone');
      }

      if (state.nutrientLevel === 'low' && state.fertilizerKgPerAcre < 15) {
        health -= 16;
        stressNotes.push('Low nutrients');
      } else if (state.nutrientLevel === 'rich' || state.fertilizerKgPerAcre >= 30) {
        health += 6;
      }

      if (state.fertilizerKgPerAcre > 98) {
        health -= 12;
        stressNotes.push('Excess fertilizer salt');
      }

      if (state.temperatureC > crop.tempMaxC + 2) {
        health -= 14;
        stressNotes.push('Heat stress');
      } else if (state.temperatureC < crop.tempMinC - 2) {
        health -= 12;
        stressNotes.push('Cold stress');
      }

      if (state.sunlightHours < 4.5) {
        health -= 12;
        stressNotes.push('Low sunlight');
      }

      if (state.soilPh < crop.idealPhMin - 0.6 || state.soilPh > crop.idealPhMax + 0.6) {
        health -= 10;
        stressNotes.push('pH mismatch');
      }

      const plantHealthPct = Math.max(16, Math.min(99, Math.round(health)));
      const growthNorm = THREE.MathUtils.clamp((state.growthProgress ?? 52) / 100, 0.1, 1.0);
      const isTree = isTreeMorphology(crop.morphology);
      const baseMaxDepth = isTree ? 150 : crop.morphology === 'tall_pulse' ? 122 : 86;
      const rootDepthCm = Math.round(
        (0.18 + growthNorm * 0.85) * baseMaxDepth * soilRootFactor * (0.68 + (plantHealthPct / 100) * 0.36)
      );

      return {
        diag: {
          plantHealthPct,
          waterStatus,
          stressReason: stressNotes.length > 0 ? stressNotes.join(' · ') : 'Healthy growing conditions',
          rootDepthCm,
          standSurvivalPct: Math.round(fieldResponse.standSurvivalRatio * 100),
          soilGrowthLabel: fieldResponse.summaryLabel,
          verdictTier: visual.tier,
          verdictText: visual.verdictText,
          colourText: visual.colourText,
          sizeText: visual.sizeText,
          textureText: visual.textureText,
        },
        fieldResponse,
        soilVigorMultiplier,
        soilRootFactor,
        drainageSpeed,
        waterlogThresh,
        dryThresh,
        droughtStress: visual.droughtStress,
        nutrientStress: visual.nutrientStress,
        heatStress: visual.heatStress,
        coldStress: visual.coldStress,
        waterlogStress: visual.waterlogStress,
        wetnessFactor: visual.wetnessFactor,
        vigorFactor: visual.vigorFactor,
        weatherSizeFactor: visual.weatherSizeFactor,
        weatherFruitFactor: visual.weatherFruitFactor,
      };
    }

    // Raycasting for clicking & hovering underground soil horizons
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const pointer = new THREE.Vector2();
    let hoveredLayer: SoilHorizon['id'] | null = null;
    let pointerDownPos = { x: 0, y: 0 };
    let lastMoveRaycast = 0;

    function updatePointer(e: PointerEvent) {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    }

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (dist > 6) return;
      updatePointer(e);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickableLayers, false);
      if (hits.length > 0) {
        const hitLayer = hits[0].object.userData.layerId as SoilHorizon['id'];
        onSelectLayerRef.current(hitLayer === simRef.current.selectedLayerId ? null : hitLayer);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastMoveRaycast < 60) return;
      lastMoveRaycast = now;
      updatePointer(e);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickableLayers, false);
      if (hits.length > 0) {
        hoveredLayer = hits[0].object.userData.layerId as SoilHorizon['id'];
        renderer.domElement.style.cursor = 'pointer';
      } else {
        hoveredLayer = null;
        renderer.domElement.style.cursor = 'grab';
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointermove', onPointerMove);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    const currentLayerY = [...layerBaseY];
    let currentWaterTableY = -2.2;
    let currentGrowthNorm = THREE.MathUtils.clamp((simRef.current.growthProgress ?? 52) / 100, 0.08, 1.0);
    let currentDrought = 0;
    let currentNutrient = 0;
    let currentHeat = 0;
    let currentCold = 0;
    let currentWaterlog = 0;
    let currentWetness = 0;
    let currentVigor = 0.85;
    let lastDiagKey = '';

    const clock = new THREE.Clock();
    let frameId = 0;
    let disposed = false;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const status = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 6);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 6);
    }

    function updateScene(elapsed: number, delta: number) {
      const st = simRef.current;
      const soilChoice: UserSoilChoice = st.soilChoice ?? 'black';
      const primaryCrop = CROP_BY_ID[st.cropId] ?? INDIAN_CROPS[0];

      // Rebuild dynamic field architecture whenever active crop's FieldPrepPreset changes
      if (activeFieldPrep !== primaryCrop.fieldPrep) {
        rebuildFieldArchitecture(primaryCrop.fieldPrep);
      }

      const healthEval = computePlotHealth(st);
      const {
        diag,
        fieldResponse: primaryFieldResponse,
        soilVigorMultiplier,
        soilRootFactor,
        drainageSpeed,
        waterlogThresh,
        droughtStress,
        nutrientStress,
        heatStress,
        coldStress,
        waterlogStress,
        wetnessFactor,
        vigorFactor,
        weatherSizeFactor,
        weatherFruitFactor,
      } = healthEval;

      const diagKey = `${diag.plantHealthPct}-${diag.waterStatus}-${diag.rootDepthCm}-${diag.standSurvivalPct}-${diag.stressReason}-${diag.verdictTier}-${diag.colourText}-${diag.sizeText}-${diag.textureText}`;
      if (diagKey !== lastDiagKey) {
        lastDiagKey = diagKey;
        onDiagRef.current?.(diag);
      }

      rebuildSoilTextures(st.soilId, st.moisture, soilChoice);

      // Atmospheric sky & sunlight response
      const rainFactor = st.rainfall / 100;
      const sunNorm = THREE.MathUtils.clamp((st.sunlightHours - 2) / 10, 0, 1);
      _color.set('#C9D6D0').lerp(new THREE.Color('#DCE9DF'), sunNorm);
      _color.lerp(new THREE.Color('#9EB2BA'), rainFactor * 0.72);
      if (st.moisture < 24 && st.rainfall < 15) {
        _color.lerp(new THREE.Color('#EAE1CE'), 0.45);
      }
      (scene.background as THREE.Color).lerp(_color, Math.min(1, delta * 3));
      (scene.fog as THREE.FogExp2).color.copy(scene.background as THREE.Color);

      const baseSunIntensity = THREE.MathUtils.lerp(1.05, 2.35, sunNorm);
      sunLight.intensity = THREE.MathUtils.lerp(baseSunIntensity, 1.05, rainFactor);
      sunLight.position.y = THREE.MathUtils.lerp(11, 23, sunNorm);

      windSpinner.rotation.y += delta * (1.8 + rainFactor * 4.5);

      // Exploded Soil Horizons & selection highlight
      const explodeSpread = st.explodedAmount * 0.85;
      layerIds.forEach((id, idx) => {
        const targetY = layerBaseY[idx] - idx * explodeSpread;
        currentLayerY[idx] = THREE.MathUtils.damp(currentLayerY[idx], targetY, 7, delta);
        const mesh = layerMeshes[id];
        mesh.position.y = currentLayerY[idx];

        const isSel = st.selectedLayerId === id;
        const isHov = hoveredLayer === id;
        const emHex = isSel ? 0x1f5137 : isHov ? 0x2c4236 : 0x000000;
        layerMaterials[id].side.emissive.setHex(emHex);
        layerMaterials[id].side.emissiveIntensity = isSel ? 0.32 : isHov ? 0.14 : 0;
      });

      // Build zone lookup for drag-and-drop mixed crops & trees
      const zoneCropMap = new Map<number, string>();
      if (st.placedZones && st.placedZones.length > 0) {
        for (const item of st.placedZones) {
          zoneCropMap.set(item.zoneIndex, item.cropId);
        }
      }

      // Rebuild instanced botanical batches ONLY when crop selection or drag-and-drop layout changes
      const batchSignature = `${activeFieldPrep}|${st.cropId}|${(st.placedZones || [])
        .map((z) => `${z.zoneIndex}:${z.cropId}`)
        .sort()
        .join(',')}`;

      if (batchSignature !== activeBatchSignature) {
        activeBatchSignature = batchSignature;
        disposeActiveBatches();

        const groupedSlots = new Map<CropMorphology, number[]>();
        for (let i = 0; i < plantLayout.length; i++) {
          const pl = plantLayout[i];
          const slotCropId =
            zoneCropMap.size > 0 ? zoneCropMap.get(pl.zoneIndex) ?? st.cropId : st.cropId;
          const slotCrop =
            CROP_BY_ID[slotCropId] ?? CROP_BY_ID[st.cropId] ?? INDIAN_CROPS[0];
          const morphKey = slotCrop.morphology;
          // Trees spawn once per 4x4 zone when mixed (or on every orchard basin when orchard_basins!)
          if (isTreeMorphology(morphKey) && activeFieldPrep !== 'orchard_basins' && !pl.isZoneAnchor) {
            continue;
          }
          const arr = groupedSlots.get(morphKey) ?? [];
          arr.push(i);
          groupedSlots.set(morphKey, arr);
        }

        groupedSlots.forEach((slotIndices, morphKey) => {
          const built = morphLibrary[morphKey];
          const count = Math.max(1, slotIndices.length);

          if (!built.leafGeo.boundingBox) built.leafGeo.computeBoundingBox();
          if (!built.stemGeo.boundingBox) built.stemGeo.computeBoundingBox();
          const maxLeafY = built.leafGeo.boundingBox?.max.y ?? 1.2;
          const maxStemY = built.stemGeo.boundingBox?.max.y ?? 1.2;
          const maxHeight = Math.max(0.55, maxLeafY, maxStemY);

          const stemUniforms = createCropStressUniforms(built.isTree, maxHeight, 'stem');
          const leafUniforms = createCropStressUniforms(built.isTree, maxHeight, 'leaf');
          const fruitUniforms = createCropStressUniforms(built.isTree, maxHeight, 'fruit');

          const stemMat = new THREE.MeshStandardMaterial({
            vertexColors: true,
            roughness: built.stemRoughness,
            metalness: 0.02,
          });
          applyBotanicalStressShader(stemMat, stemUniforms, 'stem');

          const leafMat = new THREE.MeshStandardMaterial({
            vertexColors: true,
            roughness: built.leafRoughness,
            metalness: 0.0,
            side: THREE.DoubleSide,
          });
          applyBotanicalStressShader(leafMat, leafUniforms, 'leaf');

          const fruitMat = new THREE.MeshStandardMaterial({
            vertexColors: true,
            roughness: built.fruitRoughness,
            metalness: 0.04,
          });
          applyBotanicalStressShader(fruitMat, fruitUniforms, 'fruit');

          const rootMat = new THREE.MeshStandardMaterial({
            vertexColors: true,
            roughness: 0.85,
            metalness: 0.0,
          });

          const stemInst = new THREE.InstancedMesh(built.stemGeo, stemMat, count);
          const leafInst = new THREE.InstancedMesh(built.leafGeo, leafMat, count);
          const fruitInst = new THREE.InstancedMesh(built.fruitGeo, fruitMat, count);
          const rootInst = new THREE.InstancedMesh(built.rootGeo, rootMat, count);

          stemInst.castShadow = true;
          leafInst.castShadow = true;
          fruitInst.castShadow = !built.hasUndergroundFruit;
          stemInst.frustumCulled = false;
          leafInst.frustumCulled = false;
          fruitInst.frustumCulled = false;
          rootInst.frustumCulled = false;

          plantBatchGroup.add(stemInst, leafInst, fruitInst, rootInst);
          activeMorphBatches.set(morphKey, {
            built,
            stemInst,
            leafInst,
            fruitInst,
            rootInst,
            stemMat,
            leafMat,
            fruitMat,
            rootMat,
            stemUniforms,
            leafUniforms,
            fruitUniforms,
            slotIndices,
          });
        });
      }

      // Smooth continuous growth timeline & shader stress damping
      const targetGrowthNorm = THREE.MathUtils.clamp((st.growthProgress ?? 52) / 100, 0.08, 1.0);
      currentGrowthNorm = THREE.MathUtils.damp(currentGrowthNorm, targetGrowthNorm, 4.5, delta);
      currentDrought = THREE.MathUtils.damp(currentDrought, droughtStress, 5.5, delta);
      currentNutrient = THREE.MathUtils.damp(currentNutrient, nutrientStress, 5.5, delta);
      currentHeat = THREE.MathUtils.damp(currentHeat, heatStress, 5.5, delta);
      currentCold = THREE.MathUtils.damp(currentCold, coldStress, 5.5, delta);
      currentWaterlog = THREE.MathUtils.damp(currentWaterlog, waterlogStress, 5.5, delta);
      currentWetness = THREE.MathUtils.damp(currentWetness, wetnessFactor, 5.5, delta);
      currentVigor = THREE.MathUtils.damp(currentVigor, vigorFactor, 5.5, delta);

      const healthNorm = diag.plantHealthPct / 100;
      const fertBonus = THREE.MathUtils.clamp(st.fertilizerKgPerAcre / 90, 0, 0.14);
      const nutrientScale =
        (st.nutrientLevel === 'rich' ? 1.09 : st.nutrientLevel === 'low' ? 0.76 : 1.0) + fertBonus;
      const vigor = nutrientScale * soilVigorMultiplier * weatherSizeFactor * (0.72 + healthNorm * 0.30);

      const stemGrowth = 0.14 + currentGrowthNorm * 0.9;
      const leafGrowth = THREE.MathUtils.clamp((currentGrowthNorm - 0.05) / 0.95, 0.06, 1.06);
      const rootGrowth = 0.2 + currentGrowthNorm * 0.88;

      const swayAmp = 0.03 + rainFactor * 0.048;

      // Per-crop field response cache (handles both single-crop & mixed zone placements cleanly)
      const slotResponseCache = new Map<string, SoilCropFieldResponse>();
      slotResponseCache.set(st.cropId, primaryFieldResponse);
      const getSlotResponse = (cropId: string): SoilCropFieldResponse => {
        const cached = slotResponseCache.get(cropId);
        if (cached) return cached;
        const c = CROP_BY_ID[cropId] ?? primaryCrop;
        const resp = computeSoilCropFieldResponse(c, soilChoice, st.irrigation);
        slotResponseCache.set(cropId, resp);
        return resp;
      };

      activeMorphBatches.forEach((batch) => {
        const {
          built,
          stemInst,
          leafInst,
          fruitInst,
          rootInst,
          stemUniforms,
          leafUniforms,
          fruitUniforms,
          slotIndices,
        } = batch;

        const fruitGrowth = built.hasUndergroundFruit
          ? THREE.MathUtils.clamp((currentGrowthNorm - 0.18) / 0.82, 0.001, 1.05)
          : currentGrowthNorm < 0.52
          ? 0.0001
          : THREE.MathUtils.clamp((currentGrowthNorm - 0.52) / 0.45, 0.08, 1.08);

        const ripenT =
          built.canGoldenRipen && currentGrowthNorm > 0.78
            ? THREE.MathUtils.clamp((currentGrowthNorm - 0.78) / 0.22, 0, 1)
            : 0;

        // Sync GPU GLSL shader uniforms (vertex droop/curl + fragment chlorosis/cold/scorch + surface texture)
        [stemUniforms, leafUniforms, fruitUniforms].forEach((u) => {
          u.uTime.value = elapsed;
          u.uDrought.value = currentDrought;
          u.uNutrient.value = currentNutrient;
          u.uHeat.value = currentHeat;
          u.uCold.value = currentCold;
          u.uWaterlog.value = currentWaterlog;
          u.uWetness.value = currentWetness;
          u.uVigor.value = currentVigor;
          u.uWindAmp.value = swayAmp * built.swayFactor;
          u.uRipen.value = ripenT;
        });

        const baseLean = built.isTree
          ? 0.01
          : currentDrought * 0.10 + currentWaterlog * 0.07 + 0.02;

        rootInst.visible = st.showRoots;

        for (let idx = 0; idx < slotIndices.length; idx++) {
          const pl = plantLayout[slotIndices[idx]];
          const slotCropId =
            zoneCropMap.size > 0 ? zoneCropMap.get(pl.zoneIndex) ?? st.cropId : st.cropId;
          const resp = getSlotResponse(slotCropId);

          // Deterministic per-slot survival hash so failed spots create natural patchy gaps
          const slotHash =
            ((Math.sin(pl.x * 12.9898 + pl.z * 78.233) * 43758.5453) % 1 + 1) % 1;
          const weatherSurvivalCap = THREE.MathUtils.clamp(
            1.0 - Math.max(0, currentDrought - 0.55) * 0.45 - Math.max(0, currentHeat - 0.6) * 0.35,
            0.35,
            1.0
          );
          const survived = slotHash <= Math.min(resp.standSurvivalRatio, weatherSurvivalCap);

          const sway =
            Math.sin(elapsed * (built.isTree ? 1.0 : 2.1) + pl.x * 1.3 + pl.z * 0.9) *
            swayAmp *
            built.swayFactor *
            (survived ? 1.0 : 0.25);
          const tiltX = sway + baseLean * Math.cos(pl.seedRot);
          const tiltZ = sway * 0.6 + baseLean * Math.sin(pl.seedRot);

          if (!survived) {
            // Failed / dead germination stub in hostile soil or extreme weather
            const deadHeight = (0.12 + slotHash * 0.06) * pl.scaleVar;
            const deadSpread = (0.15 + slotHash * 0.06) * pl.scaleVar;

            _dummy.position.set(pl.x, pl.baseY, pl.z);
            _dummy.rotation.set(tiltX * 1.4, pl.seedRot, tiltZ * 1.4);
            _dummy.scale.set(deadSpread, deadHeight, deadSpread);
            _dummy.updateMatrix();
            stemInst.setMatrixAt(idx, _dummy.matrix);
            stemInst.setColorAt(idx, _color.setHex(0x8a7954));

            _dummy.position.set(pl.x, pl.baseY, pl.z);
            _dummy.rotation.set(tiltX * 1.6, pl.seedRot, tiltZ * 1.6);
            _dummy.scale.set(deadSpread * 0.9, deadHeight, deadSpread * 0.9);
            _dummy.updateMatrix();
            leafInst.setMatrixAt(idx, _dummy.matrix);
            leafInst.setColorAt(idx, _color.setHex(0x9b864f));

            _dummy.position.set(pl.x, pl.baseY, pl.z);
            _dummy.rotation.set(0, pl.seedRot, 0);
            _dummy.scale.setScalar(0.0001);
            _dummy.updateMatrix();
            fruitInst.setMatrixAt(idx, _dummy.matrix);
            fruitInst.setColorAt(idx, _whiteTint);

            if (st.showRoots) {
              _dummy.position.set(pl.x, 0.0, pl.z);
              _dummy.rotation.set(0, pl.seedRot, 0);
              _dummy.scale.set(0.28 * pl.scaleVar, 0.24 * pl.scaleVar, 0.28 * pl.scaleVar);
              _dummy.updateMatrix();
              rootInst.setMatrixAt(idx, _dummy.matrix);
              rootInst.setColorAt(idx, _color.setHex(0x8e7c64));
            }
            continue;
          }

          // Surviving plants show clear size/fullness/fruit scaling across soils AND weather
          const patchUneven = resp.suitabilityPct < 72 ? 0.72 + slotHash * 0.44 : 0.94 + slotHash * 0.12;
          const sVar = pl.scaleVar * vigor * patchUneven;
          const hScale = stemGrowth * sVar * resp.canopyHeightFactor;
          const lScale =
            leafGrowth *
            sVar *
            (0.55 + resp.canopyHeightFactor * 0.45) *
            (1.0 - currentDrought * 0.22);
          const fScale = fruitGrowth * sVar * resp.yieldFruitFactor * weatherFruitFactor;

          _dummy.position.set(pl.x, pl.baseY, pl.z);
          _dummy.rotation.set(tiltX * 0.6, pl.seedRot, tiltZ * 0.6);
          _dummy.scale.set(lScale * 0.95, hScale, lScale * 0.95);
          _dummy.updateMatrix();
          stemInst.setMatrixAt(idx, _dummy.matrix);
          stemInst.setColorAt(idx, _whiteTint);

          _dummy.position.set(pl.x, pl.baseY, pl.z);
          _dummy.rotation.set(tiltX, pl.seedRot, tiltZ);
          _dummy.scale.set(lScale, hScale, lScale);
          _dummy.updateMatrix();
          leafInst.setMatrixAt(idx, _dummy.matrix);
          leafInst.setColorAt(idx, _whiteTint);

          _dummy.position.set(pl.x, pl.baseY, pl.z);
          _dummy.rotation.set(
            built.hasUndergroundFruit ? 0 : tiltX * 0.8,
            pl.seedRot,
            built.hasUndergroundFruit ? 0 : tiltZ * 0.8
          );
          _dummy.scale.set(
            fScale,
            built.hasUndergroundFruit
              ? fScale
              : hScale * (0.35 + fruitGrowth * 0.65) * THREE.MathUtils.clamp(resp.yieldFruitFactor * weatherFruitFactor, 0.22, 1.3),
            fScale
          );
          _dummy.updateMatrix();
          fruitInst.setMatrixAt(idx, _dummy.matrix);
          fruitInst.setColorAt(idx, _whiteTint);

          if (st.showRoots) {
            const effectiveRootFactor = zoneCropMap.size > 0 ? resp.rootDepthFactor : soilRootFactor;
            const rootDepthScale =
              rootGrowth *
              effectiveRootFactor *
              (0.78 + healthNorm * 0.28) *
              (1 + st.explodedAmount * 0.14) *
              pl.scaleVar;
            const rootSpreadScale =
              rootGrowth *
              pl.scaleVar *
              (soilChoice === 'sandy' ? 1.15 : soilChoice === 'clay' ? 0.76 : 1.0);
            _dummy.position.set(pl.x, 0.0, pl.z);
            _dummy.rotation.set(0, pl.seedRot, 0);
            _dummy.scale.set(rootSpreadScale, rootDepthScale, rootSpreadScale);
            _dummy.updateMatrix();
            rootInst.setMatrixAt(idx, _dummy.matrix);
            rootInst.setColorAt(idx, _whiteTint);
          }
        }

        stemInst.instanceMatrix.needsUpdate = true;
        if (stemInst.instanceColor) stemInst.instanceColor.needsUpdate = true;
        leafInst.instanceMatrix.needsUpdate = true;
        if (leafInst.instanceColor) leafInst.instanceColor.needsUpdate = true;
        fruitInst.instanceMatrix.needsUpdate = true;
        if (fruitInst.instanceColor) fruitInst.instanceColor.needsUpdate = true;
        if (st.showRoots) {
          rootInst.instanceMatrix.needsUpdate = true;
          if (rootInst.instanceColor) rootInst.instanceColor.needsUpdate = true;
        }
      });

      cutawayRootGroup.visible = st.showRoots;
      if (st.showRoots) {
        const cutawayScale = THREE.MathUtils.clamp(
          (diag.rootDepthCm / 82) * (1 + st.explodedAmount * 0.18),
          0.18,
          1.75
        );
        cutawayRootMeshes.forEach((rm, idx) => {
          const isMain = idx % 3 === 0;
          rm.scale.set(1, cutawayScale * (isMain ? 1.0 : 0.85), 1);
          rm.position.y = isMain ? -0.56 * cutawayScale : -0.4 * cutawayScale;
        });
      }

      // Irrigation Hardware & Soil-Aware Standing Water
      dripGroup.visible = st.irrigation === 'Drip';
      sprinklerGroup.visible = st.irrigation === 'Sprinkler';

      const isPaddyField = activeFieldPrep === 'paddy_basin';
      const showFloodSheet =
        soilChoice !== 'sandy' &&
        (st.irrigation === 'Flood' ||
          st.moisture > waterlogThresh ||
          (isPaddyField && st.moisture > 54));

      floodSheet.visible = showFloodSheet;
      if (showFloodSheet) {
        const excessFactor =
          st.irrigation === 'Flood'
            ? THREE.MathUtils.clamp(0.45 + (st.moisture / 100) * 0.55, 0.45, 0.95)
            : isPaddyField
            ? THREE.MathUtils.clamp((st.moisture - 48) / 50, 0.25, 0.75)
            : THREE.MathUtils.clamp((st.moisture - (waterlogThresh - 5)) / 22, 0.15, 0.88);
        floodMat.opacity = 0.26 + excessFactor * 0.44;
        floodSheet.position.y = 0.04 + excessFactor * 0.08 + Math.sin(elapsed * 2.4) * 0.006;
      }

      if (st.irrigation === 'Sprinkler') {
        sprinklerHeads.forEach((head, idx) => {
          head.rotation.y = elapsed * 2.8 + idx * 1.4;
        });
        for (let i = 0; i < SPRAY_COUNT; i++) {
          const unitIdx = i % 4;
          const [sx, sz] = sprinklerPositions[unitIdx];
          const t = (elapsed * 1.15 + i * 0.073) % 1.0;
          const angle = sprinklerHeads[unitIdx].rotation.y + (i % 2 === 0 ? 0 : Math.PI);
          const radius = t * 2.2;
          const px = sx + Math.cos(angle) * radius;
          const pz = sz + Math.sin(angle) * radius;
          const py = 0.98 + t * 0.85 - t * t * 1.78;
          _dummy.position.set(px, Math.max(0.05, py), pz);
          _dummy.scale.setScalar(0.7 + (1 - t) * 0.7);
          _dummy.rotation.set(0, 0, 0);
          _dummy.updateMatrix();
          sprayInstanced.setMatrixAt(i, _dummy.matrix);
        }
        sprayInstanced.instanceMatrix.needsUpdate = true;
      }

      // Underground Water Table & Soil-Dependent Percolation Flow
      const soilTableShift = soilChoice === 'sandy' ? -0.32 : soilChoice === 'clay' ? 0.18 : 0;
      const targetTableY =
        THREE.MathUtils.lerp(-3.35, -1.05, st.moisture / 100) +
        soilTableShift -
        st.explodedAmount * 1.3;
      currentWaterTableY = THREE.MathUtils.damp(currentWaterTableY, targetTableY, 5, delta);
      waterTableMesh.position.y = currentWaterTableY;
      waterTableMesh.visible = st.showWaterFlow;
      waterFlowInstanced.visible = st.showWaterFlow && (st.moisture > 15 || st.rainfall > 10);

      if (waterFlowInstanced.visible) {
        const flowSpeed =
          (0.28 + (st.rainfall / 100) * 0.7 + (st.irrigation === 'Flood' ? 0.35 : 0)) *
          drainageSpeed;
        const activeDrops = Math.max(
          16,
          Math.round((WATER_PARTICLES * Math.max(st.moisture, st.rainfall)) / 100)
        );
        for (let i = 0; i < WATER_PARTICLES; i++) {
          if (i >= activeDrops) {
            _dummy.position.set(0, -30, 0);
            _dummy.scale.setScalar(0.001);
          } else {
            const onFront = i % 2 === 0;
            const u = -3.7 + ((i * 53) % 74) / 10;
            const prog = (elapsed * flowSpeed + i * 0.137) % 1.0;
            const py = -0.08 - prog * (2.6 + st.explodedAmount * 1.5);
            if (onFront) {
              _dummy.position.set(u, py, PLOT_SIZE / 2 + 0.05);
            } else {
              _dummy.position.set(PLOT_SIZE / 2 + 0.05, py, u);
            }
            _dummy.scale.setScalar(0.75 + Math.sin(prog * Math.PI) * 0.45);
          }
          _dummy.rotation.set(0, 0, 0);
          _dummy.updateMatrix();
          waterFlowInstanced.setMatrixAt(i, _dummy.matrix);
        }
        waterFlowInstanced.instanceMatrix.needsUpdate = true;
      }

      // Nutrient Particles along Cutaway Root Zone (leaching faster in Sandy/Red under heavy rain!)
      nutrientInstanced.visible = st.showNutrients;
      if (st.showNutrients) {
        const leachPenalty =
          (soilChoice === 'sandy' || soilChoice === 'red') && st.rainfall > 58 ? 0.24 : 0;
        const baseRatio = st.nutrientLevel === 'rich' ? 0.78 : st.nutrientLevel === 'optimal' ? 0.52 : 0.2;
        const fertBoost = THREE.MathUtils.clamp(st.fertilizerKgPerAcre / 120, 0, 1) * 0.32;
        const visibleCount = Math.max(
          8,
          Math.min(NUTRIENT_COUNT, Math.round(NUTRIENT_COUNT * Math.max(0.12, baseRatio + fertBoost - leachPenalty)))
        );
        const leachShift = leachPenalty > 0 ? -0.45 : 0;

        for (let i = 0; i < NUTRIENT_COUNT; i++) {
          if (i >= visibleCount) {
            _dummy.position.set(0, -30, 0);
            _dummy.scale.setScalar(0.0001);
          } else {
            const meta = nutrientMeta[i];
            const bob = Math.sin(elapsed * 1.8 + i) * 0.025;
            if (meta.side === 'front') {
              _dummy.position.set(meta.u, meta.depth + leachShift + bob, PLOT_SIZE / 2 + 0.06);
            } else {
              _dummy.position.set(PLOT_SIZE / 2 + 0.06, meta.depth + leachShift + bob, meta.u);
            }
            _dummy.rotation.set(elapsed * 0.6 + i, elapsed * 0.4, 0);
            _dummy.scale.setScalar(1.0);
          }
          _dummy.updateMatrix();
          nutrientInstanced.setMatrixAt(i, _dummy.matrix);
        }
        nutrientInstanced.instanceMatrix.needsUpdate = true;
      }

      // Rainfall Streaks
      const activeRain = Math.round((RAIN_COUNT * st.rainfall) / 100);
      rainInstanced.visible = activeRain > 4;
      if (rainInstanced.visible) {
        for (let i = 0; i < RAIN_COUNT; i++) {
          if (i >= activeRain) {
            _dummy.position.set(0, -40, 0);
            _dummy.scale.setScalar(0.001);
          } else {
            const s = rainSeeds[i];
            const y = 7.8 - ((elapsed * s.speed + s.y) % 8.2);
            _dummy.position.set(s.x, y, s.z);
            _dummy.rotation.set(0, 0, 0.08);
            _dummy.scale.set(1, 0.8 + rainFactor * 0.6, 1);
          }
          _dummy.updateMatrix();
          rainInstanced.setMatrixAt(i, _dummy.matrix);
        }
        rainInstanced.instanceMatrix.needsUpdate = true;
      }

      // Smooth damped camera preset transitions
      if (cameraGoalRef.current.active) {
        const lambda = 5.5;
        camera.position.x = THREE.MathUtils.damp(camera.position.x, cameraGoalRef.current.pos.x, lambda, delta);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, cameraGoalRef.current.pos.y, lambda, delta);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, cameraGoalRef.current.pos.z, lambda, delta);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, cameraGoalRef.current.target.x, lambda, delta);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, cameraGoalRef.current.target.y, lambda, delta);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, cameraGoalRef.current.target.z, lambda, delta);

        _vec3.copy(camera.position).sub(cameraGoalRef.current.pos);
        _targetVec.copy(controls.target).sub(cameraGoalRef.current.target);
        if (_vec3.lengthSq() < 0.002 && _targetVec.lengthSq() < 0.002) {
          cameraGoalRef.current.active = false;
        }
      }

      controls.update();
    }

    function tick() {
      if (disposed) return;
      const delta = Math.min(clock.getDelta(), 0.08);
      const elapsed = clock.getElapsedTime();
      updateScene(elapsed, delta);
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      controls.dispose();
      envTex.dispose();
      contactTex.dispose();
      clearFieldPrepAndLayout();
      disposeActiveBatches();
      Object.values(morphLibrary).forEach((m) => {
        m.stemGeo.dispose();
        m.leafGeo.dispose();
        m.fruitGeo.dispose();
        m.rootGeo.dispose();
      });
      while (activeTextures.length) {
        activeTextures.pop()?.dispose();
      }
      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          if (Array.isArray(m.material)) {
            m.material.forEach((mat) => mat.dispose());
          } else {
            m.material?.dispose();
          }
        }
      });
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div className="relative w-full h-full overflow-hidden rounded-xl bg-[#DCE7DE]">
      <div ref={mountRef} className="w-full h-full" />

      {webglLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#132A1E]/90 text-[#F4F2EC] p-6 text-center z-20">
          <div className="max-w-sm">
            <p className="font-display text-lg font-semibold">3D Graphics Context Interrupted</p>
            <p className="text-sm text-[#A3C9A8] mt-1">
              WebGL context was temporarily suspended by the browser. Reload or interact to restore the 3D agricultural plot.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
