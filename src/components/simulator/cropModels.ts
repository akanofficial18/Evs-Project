import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CropMorphology } from '../../types/bhumi';

export interface BuiltCropGeometry {
  morphology: CropMorphology;
  isTree: boolean;
  hasUndergroundFruit: boolean; // e.g., potato tubers, onion bulb collar
  canGoldenRipen: boolean; // rice, wheat turn warm golden at maturity
  stemGeo: THREE.BufferGeometry;
  leafGeo: THREE.BufferGeometry;
  fruitGeo: THREE.BufferGeometry;
  rootGeo: THREE.BufferGeometry;
  stemRoughness: number;
  leafRoughness: number;
  fruitRoughness: number;
  typicalRootDepthM: number;
  swayFactor: number;
}

const _tmpColor = new THREE.Color();

function pushPart(
  bucket: THREE.BufferGeometry[],
  rawGeo: THREE.BufferGeometry,
  hex: number,
  brightnessBias = 0
): void {
  const geo = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
  if (rawGeo !== geo) rawGeo.dispose();

  if (!geo.getAttribute('normal')) {
    geo.computeVertexNormals();
  }
  if (geo.getAttribute('uv')) geo.deleteAttribute('uv');
  if (geo.getAttribute('tangent')) geo.deleteAttribute('tangent');

  const pos = geo.getAttribute('position');
  const count = pos.count;
  const colors = new Float32Array(count * 3);
  _tmpColor.setHex(hex);
  if (brightnessBias !== 0) {
    _tmpColor.offsetHSL(0, 0, brightnessBias);
  }

  for (let i = 0; i < count; i++) {
    const y = pos.getY(i);
    // Subtle vertical ambient shading so limbs/foliage never look flat
    const shade = THREE.MathUtils.clamp(0.88 + y * 0.055, 0.78, 1.08);
    colors[i * 3] = Math.min(1, _tmpColor.r * shade);
    colors[i * 3 + 1] = Math.min(1, _tmpColor.g * shade);
    colors[i * 3 + 2] = Math.min(1, _tmpColor.b * shade);
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  bucket.push(geo);
}

function finalizeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (parts.length === 0) {
    const fallback = new THREE.BoxGeometry(0.01, 0.01, 0.01).toNonIndexed();
    fallback.deleteAttribute('uv');
    const c = new Float32Array(fallback.getAttribute('position').count * 3).fill(1);
    fallback.setAttribute('color', new THREE.BufferAttribute(c, 3));
    return fallback;
  }
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) {
    return new THREE.BoxGeometry(0.02, 0.02, 0.02);
  }
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Builds a smooth tapered tube along a 3D curve (great for tree limbs, curved palm trunks, roots, and panicles).
 */
function makeTaperedTube(
  points: THREE.Vector3[],
  rStart: number,
  rEnd: number,
  tubularSegs = 8,
  radialSegs = 6
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    const pt = curve.getPointAt(t);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    const r = THREE.MathUtils.lerp(rStart, rEnd, t);

    for (let j = 0; j < radialSegs; j++) {
      const theta = (j / radialSegs) * Math.PI * 2;
      const sin = Math.sin(theta);
      const cos = Math.cos(theta);
      const vx = pt.x + r * (cos * N.x + sin * B.x);
      const vy = pt.y + r * (cos * N.y + sin * B.y);
      const vz = pt.z + r * (cos * N.z + sin * B.z);
      positions.push(vx, vy, vz);
    }
  }

  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const nextJ = (j + 1) % radialSegs;
      const a = i * radialSegs + j;
      const b = (i + 1) * radialSegs + j;
      const c = (i + 1) * radialSegs + nextJ;
      const d = i * radialSegs + nextJ;
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds an arched, pointed botanical leaf blade extending along +Z (origin at petiole base).
 */
function makeCurvedLeafBlade(
  length: number,
  maxWidth: number,
  riseY: number,
  droopEndY: number,
  segs = 6
): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    // Smooth botanical width profile: narrow base -> wide belly -> pointed tip
    const widthProfile = Math.sin(Math.pow(t, 0.72) * Math.PI);
    const halfW = maxWidth * 0.5 * Math.max(0.04, widthProfile);
    const z = t * length;
    const y = Math.sin(t * Math.PI) * riseY + t * t * droopEndY;
    // Slight V-fold along midrib for realistic leaf rigidity
    const midY = y - halfW * 0.16;

    positions.push(-halfW, y, z);
    positions.push(0, midY, z);
    positions.push(halfW, y, z);
  }

  for (let i = 0; i < segs; i++) {
    const row = i * 3;
    const next = (i + 1) * 3;
    indices.push(row, next, row + 1);
    indices.push(row + 1, next, next + 1);
    indices.push(row + 1, next + 1, row + 2);
    indices.push(row + 2, next + 1, next + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Places and orients a geometry cleanly in local plant space.
 */
function transformGeo(
  geo: THREE.BufferGeometry,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1
): THREE.BufferGeometry {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
  m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz));
  geo.applyMatrix4(m);
  return geo;
}

function buildPaddy(): BuiltCropGeometry {
  const stem: THREE.BufferGeometry[] = [];
  const leaf: THREE.BufferGeometry[] = [];
  const fruit: THREE.BufferGeometry[] = [];
  const root: THREE.BufferGeometry[] = [];

  // 7 clustered tillers curving slightly outward from hill crown
  const tillers = 7;
  for (let i = 0; i < tillers; i++) {
    const ang = (i / tillers) * Math.PI * 2 + 0.2;
    const spread = i === 0 ? 0.04 : 0.14 + (i % 2) * 0.04;
    const h = 0.78 + (i % 3) * 0.08;
    const tiller = makeTaperedTube(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(Math.cos(ang) * spread * 0.45, h * 0.55, Math.sin(ang) * spread * 0.45),
        new THREE.Vector3(Math.cos(ang) * spread, h, Math.sin(ang) * spread),
      ],
      0.015,
      0.007,
      5,
      5
    );
    pushPart(stem, tiller, 0x5c9e3e);

    // 2 arching long rice leaf blades per tiller
    for (let b = 0; b < 2; b++) {
      const bAng = ang + (b === 0 ? -0.45 : 0.45);
      const blade = makeCurvedLeafBlade(0.42, 0.052, 0.15, -0.22, 5);
      transformGeo(
        blade,
        Math.cos(ang) * spread * (0.4 + b * 0.25),
        h * (0.42 + b * 0.26),
        Math.sin(ang) * spread * (0.4 + b * 0.25),
        -0.38,
        bAng,
        0
      );
      pushPart(leaf, blade, 0x56ab43, b * 0.03);
    }

    // Drooping beaded grain panicle at tiller apex
    const tipX = Math.cos(ang) * spread;
    const tipZ = Math.sin(ang) * spread;
    const pCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(tipX, h, tipZ),
      new THREE.Vector3(tipX + Math.cos(ang) * 0.11, h + 0.06, tipZ + Math.sin(ang) * 0.11),
      new THREE.Vector3(tipX + Math.cos(ang) * 0.2, h - 0.1, tipZ + Math.sin(ang) * 0.2),
    ]);
    for (let g = 1; g <= 6; g++) {
      const pt = pCurve.getPointAt(g / 6);
      const grain = new THREE.SphereGeometry(0.022 - g * 0.0014, 5, 4);
      transformGeo(grain, pt.x, pt.y, pt.z, 0, ang, 0, 0.85, 1.45, 0.85);
      pushPart(fruit, grain, 0xe8c547, (g % 2) * 0.03);
    }
  }

  // Dense shallow fibrous rice roots
  for (let r = 0; r < 10; r++) {
    const rAng = (r / 10) * Math.PI * 2;
    const rLen = 0.34 + (r % 3) * 0.09;
    const rOut = 0.14 + (r % 2) * 0.1;
    const rootStrand = makeTaperedTube(
      [
        new THREE.Vector3(0, -0.01, 0),
        new THREE.Vector3(Math.cos(rAng) * rOut * 0.6, -rLen * 0.5, Math.sin(rAng) * rOut * 0.6),
        new THREE.Vector3(Math.cos(rAng) * rOut, -rLen, Math.sin(rAng) * rOut),
      ],
      0.014,
      0.003,
      4,
      4
    );
    pushPart(root, rootStrand, 0xe8ddc1);
  }

  return {
    morphology: 'paddy',
    isTree: false,
    hasUndergroundFruit: false,
    canGoldenRipen: true,
    stemGeo: finalizeParts(stem),
    leafGeo: finalizeParts(leaf),
    fruitGeo: finalizeParts(fruit),
    rootGeo: finalizeParts(root),
    stemRoughness: 0.72,
    leafRoughness: 0.64,
    fruitRoughness: 0.56,
    typicalRootDepthM: 0.55,
    swayFactor: 1.0,
  };
}

function buildWheat(): BuiltCropGeometry {
  const stem: THREE.BufferGeometry[] = [];
  const leaf: THREE.BufferGeometry[] = [];
  const fruit: THREE.BufferGeometry[] = [];
  const root: THREE.BufferGeometry[] = [];

  const culms = 6;
  for (let i = 0; i < culms; i++) {
    const ang = (i / culms) * Math.PI * 2;
    const rad = i === 0 ? 0.02 : 0.085;
    const h = 0.92 + (i % 3) * 0.07;
    const sx = Math.cos(ang) * rad;
    const sz = Math.sin(ang) * rad;

    const stalk = new THREE.CylinderGeometry(0.008, 0.013, h, 5);
    transformGeo(stalk, sx, h * 0.5, sz, Math.sin(ang) * 0.05, 0, -Math.cos(ang) * 0.05);
    pushPart(stem, stalk, 0x7cb048);

    // Narrow upright flag leaves
    for (let l = 0; l < 2; l++) {
      const blade = makeCurvedLeafBlade(0.28, 0.036, 0.09, -0.1, 4);
      transformGeo(blade, sx, h * (0.45 + l * 0.28), sz, -0.55, ang + l * 1.4, 0);
      pushPart(leaf, blade, 0x6ea844);
    }

    // Bearded wheat spike ear (stacked alternating grain spikelets + awns)
    for (let k = 0; k < 7; k++) {
      const side = k % 2 === 0 ? 1 : -1;
      const ky = h + 0.025 + k * 0.026;
      const kernel = new THREE.SphereGeometry(0.021, 5, 4);
      transformGeo(
        kernel,
        sx + Math.cos(ang) * side * 0.015,
        ky,
        sz + Math.sin(ang) * side * 0.015,
        0,
        ang,
        side * 0.3,
        0.75,
        1.4,
        0.75
      );
      pushPart(fruit, kernel, 0xe8bc4c);
    }
    // Fine vertical awn whiskers at tip
    const awn = new THREE.ConeGeometry(0.012, 0.12, 4);
    transformGeo(awn, sx, h + 0.24, sz);
    pushPart(fruit, awn, 0xf2cf6b);
  }

  for (let r = 0; r < 8; r++) {
    const rAng = (r / 8) * Math.PI * 2;
    const rDepth = 0.56 + (r % 3) * 0.1;
    const rOut = 0.08 + (r % 2) * 0.07;
    const rTube = makeTaperedTube(
      [
        new THREE.Vector3(0, -0.01, 0),
        new THREE.Vector3(Math.cos(rAng) * rOut * 0.5, -rDepth * 0.5, Math.sin(rAng) * rOut * 0.5),
        new THREE.Vector3(Math.cos(rAng) * rOut, -rDepth, Math.sin(rAng) * rOut),
      ],
      0.012,
      0.003,
      4,
      4
    );
    pushPart(root, rTube, 0xe4d9be);
  }

  return {
    morphology: 'wheat',
    isTree: false,
    hasUndergroundFruit: false,
    canGoldenRipen: true,
    stemGeo: finalizeParts(stem),
    leafGeo: finalizeParts(leaf),
    fruitGeo: finalizeParts(fruit),
    rootGeo: finalizeParts(root),
    stemRoughness: 0.74,
    leafRoughness: 0.68,
    fruitRoughness: 0.58,
    typicalRootDepthM: 0.72,
    swayFactor: 1.05,
  };
}

function buildMillet(): BuiltCropGeometry {
  const stem: THREE.BufferGeometry[] = [];
  const leaf: THREE.BufferGeometry[] = [];
  const fruit: THREE.BufferGeometry[] = [];
  const root: THREE.BufferGeometry[] = [];

  for (let s = 0; s < 2; s++) {
    const ox = s === 0 ? -0.05 : 0.06;
    const oz = s === 0 ? 0.03 : -0.04;
    const h = s === 0 ? 1.38 : 1.2;

    const stalk = new THREE.CylinderGeometry(0.022, 0.032, h, 7);
    transformGeo(stalk, ox, h * 0.5, oz);
    pushPart(stem, stalk, 0x5c943e);

    // Sweeping sword leaves
    for (let l = 0; l < 4; l++) {
      const ang = s * 1.1 + l * 1.65;
      const blade = makeCurvedLeafBlade(0.52, 0.085, 0.16, -0.22, 5);
      transformGeo(blade, ox, h * (0.28 + l * 0.16), oz, -0.3, ang, 0);
      pushPart(leaf, blade, 0x539640);
    }

    // Upright cylindrical pearl millet candle cob
    const cob = new THREE.CylinderGeometry(0.042, 0.046, 0.28, 8);
    transformGeo(cob, ox, h + 0.14, oz);
    pushPart(fruit, cob, 0xcab062);
    const cobTip = new THREE.SphereGeometry(0.041, 7, 5);
    transformGeo(cobTip, ox, h + 0.28, oz);
    pushPart(fruit, cobTip, 0xd9c173);
  }

  // Deep drought-foraging fibrous roots
  for (let r = 0; r < 9; r++) {
    const rAng = (r / 9) * Math.PI * 2;
    const rDepth = 0.78 + (r % 3) * 0.14;
    const rTube = makeTaperedTube(
      [
        new THREE.Vector3(0, -0.01, 0),
        new THREE.Vector3(Math.cos(rAng) * 0.09, -rDepth * 0.45, Math.sin(rAng) * 0.09),
        new THREE.Vector3(Math.cos(rAng) * 0.15, -rDepth, Math.sin(rAng) * 0.15),
      ],
      0.018,
      0.004,
      5,
      4
    );
    pushPart(root, rTube, 0xe1d6ba);
  }

  return {
    morphology: 'millet',
    isTree: false,
    hasUndergroundFruit: false,
    canGoldenRipen: true,
    stemGeo: finalizeParts(stem),
    leafGeo: finalizeParts(leaf),
    fruitGeo: finalizeParts(fruit),
    rootGeo: finalizeParts(root),
    stemRoughness: 0.74,
    leafRoughness: 0.65,
    fruitRoughness: 0.64,
    typicalRootDepthM: 0.92,
    swayFactor: 0.85,
  };
}

function buildMaize(): BuiltCropGeometry {
  const stem: THREE.BufferGeometry[] = [];
  const leaf: THREE.BufferGeometry[] = [];
  const fruit: THREE.BufferGeometry[] = [];
  const root: THREE.BufferGeometry[] = [];

  const h = 1.72;
  // Segmented corn stalk with slight node rings
  for (let n = 0; n < 5; n++) {
    const segH = h / 5;
    const rBot = THREE.MathUtils.lerp(0.045, 0.022, n / 5);
    const rTop = THREE.MathUtils.lerp(0.042, 0.018, (n + 1) / 5);
    const seg = new THREE.CylinderGeometry(rTop, rBot, segH, 8);
    transformGeo(seg, 0, n * segH + segH * 0.5, 0);
    pushPart(stem, seg, 0x518c38);

    const nodeRing = new THREE.TorusGeometry(rBot * 0.96, 0.007, 4, 8);
    transformGeo(nodeRing, 0, n * segH + 0.02, 0, Math.PI / 2, 0, 0);
    pushPart(stem, nodeRing, 0x6ba649);
  }

  // Broad alternating corn blades
  for (let l = 0; l < 8; l++) {
    const ang = l * 2.25;
    const ly = 0.34 + l * 0.16;
    const blade = makeCurvedLeafBlade(0.64, 0.135, 0.2, -0.28, 6);
    transformGeo(blade, 0, ly, 0, -0.25, ang, 0);
    pushPart(leaf, blade, 0x45943c, (l % 2) * 0.03);
  }

  // Feathery branched male tassel at apex
  for (let t = 0; t < 4; t++) {
    const tAng = (t / 4) * Math.PI * 2;
    const spike = new THREE.ConeGeometry(0.018, 0.28, 4);
    transformGeo(
      spike,
      Math.cos(tAng) * 0.055,
      h + 0.14,
      Math.sin(tAng) * 0.055,
      Math.sin(tAng) * 0.35,
      0,
      -Math.cos(tAng) * 0.35
    );
    pushPart(leaf, spike, 0xcab85d);
  }

  // 2 husked corn cobs with golden exposed ear tip
  for (let c = 0; c < 2; c++) {
    const cAng = c === 0 ? 0.5 : 3.6;
    const cy = 0.78 + c * 0.22;
    const cx = Math.cos(cAng) * 0.075;
    const cz = Math.sin(cAng) * 0.075;

    const husk = new THREE.ConeGeometry(0.048, 0.24, 7);
    transformGeo(husk, cx, cy, cz, Math.sin(cAng) * 0.58, 0, -Math.cos(cAng) * 0.58);
    pushPart(fruit, husk, 0x62a343);

    const cobTip = new THREE.CylinderGeometry(0.028, 0.036, 0.16, 8);
    transformGeo(
      cobTip,
      cx + Math.cos(cAng) * 0.06,
      cy + 0.09,
      cz + Math.sin(cAng) * 0.06,
      Math.sin(cAng) * 0.58,
      0,
      -Math.cos(cAng) * 0.58
    );
    pushPart(fruit, cobTip, 0xf2c230);
  }

  // Above-ground brace roots + deep vertical feeder roots
  for (let b = 0; b < 5; b++) {
    const bAng = (b / 5) * Math.PI * 2;
    const brace = makeTaperedTube(
      [
        new THREE.Vector3(0, 0.12, 0),
        new THREE.Vector3(Math.cos(bAng) * 0.11, -0.02, Math.sin(bAng) * 0.11),
        new THREE.Vector3(Math.cos(bAng) * 0.18, -0.68, Math.sin(bAng) * 0.18),
      ],
      0.018,
      0.004,
      5,
      4
    );
    pushPart(root, brace, 0xded2b2);
  }

  return {
    morphology: 'maize',
    isTree: false,
    hasUndergroundFruit: false,
    canGoldenRipen: false,
    stemGeo: finalizeParts(stem),
    leafGeo: finalizeParts(leaf),
    fruitGeo: finalizeParts(fruit),
    rootGeo: finalizeParts(root),
    stemRoughness: 0.7,
    leafRoughness: 0.58,
    fruitRoughness: 0.45,
    typicalRootDepthM: 0.85,
    swayFactor: 0.8,
  };
}

function buildSugarcane(): BuiltCropGeometry {
  const stem: THREE.BufferGeometry[] = [];
  const leaf: THREE.BufferGeometry[] = [];
  const fruit: THREE.BufferGeometry[] = [];
  const root: THREE.BufferGeometry[] = [];

  // Clump of 3 tall segmented bamboo-like canes
  const canes = [
    { x: -0.06, z: 0.03, h: 2.15 },
    { x: 0.07, z: 0.04, h: 1.98 },
    { x: 0.0, z: -0.07, h: 2.06 },
  ];

  canes.forEach((cane, idx) => {
    const segs = 7;
    const segH = cane.h / segs;
    for (let n = 0; n < segs; n++) {
      const seg = new THREE.CylinderGeometry(0.03, 0.034, segH, 7);
      transformGeo(seg, cane.x, n * segH + segH * 0.5, cane.z);
      pushPart(stem, seg, n % 2 === 0 ? 0x6f9e42 : 0x827345);

      const node = new THREE.TorusGeometry(0.034, 0.006, 4, 8);
      transformGeo(node, cane.x, n * segH + 0.015, cane.z, Math.PI / 2, 0, 0);
      pushPart(stem, node, 0xc4b888);
    }

    // Fountain of 4 long arching ribbon leaves from top third
    for (let l = 0; l < 4; l++) {
      const ang = idx * 1.8 + (l / 4) * Math.PI * 2;
      const blade = makeCurvedLeafBlade(0.75, 0.095, 0.24, -0.38, 6);
      transformGeo(blade, cane.x, cane.h * (0.76 + l * 0.06), cane.z, -0.3, ang, 0);
      pushPart(leaf, blade, 0x3b8c3c);
    }

    // Silvery feathery arrow plume
    const plume = new THREE.ConeGeometry(0.07, 0.34, 6);
    transformGeo(plume, cane.x, cane.h + 0.16, cane.z);
    pushPart(fruit, plume, 0xe8e4d8);
  });

  for (let r = 0; r < 9; r++) {
    const rAng = (r / 9) * Math.PI * 2;
    const rTube = makeTaperedTube(
      [
        new THREE.Vector3(0, -0.01, 0),
        new THREE.Vector3(Math.cos(rAng) * 0.12, -0.4, Math.sin(rAng) * 0.12),
        new THREE.Vector3(Math.cos(rAng) * 0.2, -0.82, Math.sin(rAng) * 0.2),
      ],
      0.02,
      0.005,
      5,
      4
    );
    pushPart(root, rTube, 0xd8cca8);
  }

  return {
    morphology: 'sugarcane',
    isTree: false,
    hasUndergroundFruit: false,
    canGoldenRipen: false,
    stemGeo: finalizeParts(stem),
    leafGeo: finalizeParts(leaf),
    fruitGeo: finalizeParts(fruit),
    rootGeo: finalizeParts(root),
    stemRoughness: 0.56,
    leafRoughness: 0.62,
    fruitRoughness: 0.85,
    typicalRootDepthM: 0.88,
    swayFactor: 0.72,
  };
}

function buildCotton(): BuiltCropGeometry {
  const stem: THREE.BufferGeometry[] = [];
  const leaf: THREE.BufferGeometry[] = [];
  const fruit: THREE.BufferGeometry[] = [];
  const root: THREE.BufferGeometry[] = [];

  // Woody main stem + 4 forked branches
  const mainStem = new THREE.CylinderGeometry(0.024, 0.038, 0.82, 7);
  transformGeo(mainStem, 0, 0.41, 0);
  pushPart(stem, mainStem, 0x5c4b39);

  for (let b = 0; b < 5; b++) {
    const ang = (b / 5) * Math.PI * 2 + 0.3;
    const by = 0.36 + b * 0.11;
    const bx = Math.cos(ang) * 0.26;
    const bz = Math.sin(ang) * 0.26;
    const branch = makeTaperedTube(
      [
        new THREE.Vector3(0, by, 0),
        new THREE.Vector3(bx * 0.6, by + 0.16, bz * 0.6),
        new THREE.Vector3(bx, by + 0.26, bz),
      ],
      0.018,
      0.008,
      4,
      5
    );
    pushPart(stem, branch, 0x66523e);

    // Broad cotton leaves along branches (two angled overlapping blades per node)
    for (let l = 0; l < 2; l++) {
      const lAng = ang + (l === 0 ? -0.5 : 0.5);
      const blade = makeCurvedLeafBlade(0.26, 0.22, 0.05, -0.06, 4);
      transformGeo(blade, bx * 0.72, by + 0.16, bz * 0.72, 0.2, lAng, 0);
      pushPart(leaf, blade, 0x3b7d3e);
    }

    // Fluffy 3-puff white cotton boll inside dark brown calyx cup
    const calyx = new THREE.ConeGeometry(0.048, 0.06, 5);
    transformGeo(calyx, bx, by + 0.26, bz, Math.PI, 0, 0);
    pushPart(fruit, calyx, 0x5e452b);

    for (let p = 0; p < 3; p++) {
      const pAng = ang + p * 2.1;
      const puff = new THREE.DodecahedronGeometry(0.048, 1);
      transformGeo(
        puff,
        bx + Math.cos(pAng) * 0.025,
        by + 0.31,
        bz + Math.sin(pAng) * 0.025
      );
      pushPart(fruit, puff, 0xfaf8f5);
    }
  }

  // Deep central taproot + lateral feeders
  const tap = makeTaperedTube(
    [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.02, -0.55, 0), new THREE.Vector3(0, -1.08, 0)],
    0.036,
    0.005,
    6,
    5
  );
  pushPart(root, tap, 0xd8c8a6);
  for (let r = 0; r < 5; r++) {
    const rAng = (r / 5) * Math.PI * 2;
    const lat = makeTaperedTube(
      [
        new THREE.Vector3(0, -0.22 - r * 0.1, 0),
        new THREE.Vector3(Math.cos(rAng) * 0.22, -0.4 - r * 0.1, Math.sin(rAng) * 0.22),
      ],
      0.014,
      0.003,
      4,
      4
    );
    pushPart(root, lat, 0xe2d5b8);
  }

  return {
    morphology: 'cotton',
    isTree: false,
    hasUndergroundFruit: false,
    canGoldenRipen: false,
    stemGeo: finalizeParts(stem),
    leafGeo: finalizeParts(leaf),
    fruitGeo: finalizeParts(fruit),
    rootGeo: finalizeParts(root),
    stemRoughness: 0.82,
    leafRoughness: 0.68,
    fruitRoughness: 0.92,
    typicalRootDepthM: 1.08,
    swayFactor: 0.65,
  };
}

function buildTomato(): BuiltCropGeometry {
  const stem: THREE.BufferGeometry[] = [];
  const leaf: THREE.BufferGeometry[] = [];
  const fruit: THREE.BufferGeometry[] = [];
  const root: THREE.BufferGeometry[] = [];

  // Wooden stake support beside branching tomato vine
  const stake = new THREE.CylinderGeometry(0.018, 0.022, 1.05, 6);
  transformGeo(stake, -0.05, 0.52, -0.04);
  pushPart(stem, stake, 0x8a6a47);

  const vine = makeTaperedTube(
    [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.03, 0.45, 0.02),
      new THREE.Vector3(-0.02, 0.92, 0.04),
    ],
    0.026,
    0.012,
    6,
    5
  );
  pushPart(stem, vine, 0x3f7835);

  for (let b = 0; b < 6; b++) {
    const ang = b * 1.45;
    const by = 0.28 + b * 0.11;
    const bx = Math.cos(ang) * 0.24;
    const bz = Math.sin(ang) * 0.24;
    const arm = makeTaperedTube(
      [new THREE.Vector3(0, by, 0), new THREE.Vector3(bx, by + 0.05, bz)],
      0.012,
      0.006,
      3,
      4
    );
    pushPart(stem, arm, 0x45803a);

    // Compound ruffled leaves
    for (let l = 0; l < 2; l++) {
      const blade = makeCurvedLeafBlade(0.24, 0.14, 0.05, -0.08, 4);
      transformGeo(blade, bx * 0.7, by + 0.05, bz * 0.7, 0.15, ang + (l - 0.5) * 0.8, 0);
      pushPart(leaf, blade, 0x357d39);
    }

    // Hanging tomato clusters (glossy red fruits + green calyx cap)
    if (b < 5) {
      const tomY = by - 0.03;
      const tom = new THREE.SphereGeometry(0.062, 8, 6);
      transformGeo(tom, bx * 0.85, tomY, bz * 0.85, 0, 0, 0, 1.08, 0.88, 1.08);
      pushPart(fruit, tom, 0xdc2f24);

      const cap = new THREE.ConeGeometry(0.03, 0.025, 5);
      transformGeo(cap, bx * 0.85, tomY + 0.05, bz * 0.85);
      pushPart(fruit, cap, 0x387832);
    }
  }

  for (let r = 0; r < 8; r++) {
    const rAng = (r / 8) * Math.PI * 2;
    const rTube = makeTaperedTube(
      [
        new THREE.Vector3(0, -0.01, 0),
        new THREE.Vector3(Math.cos(rAng) * 0.18, -0.32, Math.sin(rAng) * 0.18),
        new THREE.Vector3(Math.cos(rAng) * 0.24, -0.6, Math.sin(rAng) * 0.24),
      ],
      0.016,
      0.004,
      4,
      4
    );
    pushPart(root, rTube, 0xe4d9be);
  }

  return {
    morphology: 'tomato',
    isTree: false,
    hasUndergroundFruit: false,
    canGoldenRipen: false,
    stemGeo: finalizeParts(stem),
    leafGeo: finalizeParts(leaf),
    fruitGeo: finalizeParts(fruit),
    rootGeo: finalizeParts(root),
    stemRoughness: 0.78,
    leafRoughness: 0.68,
    fruitRoughness: 0.22, // Glossy tomato skin!
    typicalRootDepthM: 0.62,
    swayFactor: 0.65,
  };
}

function buildPotato(): BuiltCropGeometry {
  const stem: THREE.BufferGeometry[] = [];
  const leaf: THREE.BufferGeometry[] = [];
  const fruit: THREE.BufferGeometry[] = [];
  const root: THREE.BufferGeometry[] = [];

  // Mounded bushy haulms
  for (let h = 0; h < 4; h++) {
    const ang = (h / 4) * Math.PI * 2 + 0.4;
    const hx = Math.cos(ang) * 0.12;
    const hz = Math.sin(ang) * 0.12;
    const stalk = makeTaperedTube(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(hx * 0.6, 0.22, hz * 0.6),
        new THREE.Vector3(hx, 0.44, hz),
      ],
      0.018,
      0.009,
      4,
      5
    );
    pushPart(stem, stalk, 0x4a8239);

    for (let l = 0; l < 3; l++) {
      const lAng = ang + (l - 1) * 0.75;
      const blade = makeCurvedLeafBlade(0.25, 0.16, 0.06, -0.07, 4);
      transformGeo(blade, hx * 0.75, 0.26 + l * 0.08, hz * 0.75, 0.15, lAng, 0);
      pushPart(leaf, blade, 0x458e3b);
    }

    // Small star blossom on top
    const blossom = new THREE.DodecahedronGeometry(0.032, 0);
    transformGeo(blossom, hx, 0.48, hz);
    pushPart(fruit, blossom, 0xf7f5e8);
  }

  // Underground golden-tan potato tubers! (Distinctive visual!)
  const tuberOffsets = [
    [-0.14, -0.18, 0.1],
    [0.15, -0.22, 0.08],
    [-0.06, -0.26, -0.14],
    [0.09, -0.16, -0.11],
    [0.0, -0.31, 0.02],
  ];
  tuberOffsets.forEach(([tx, ty, tz], idx) => {
    const tuber = new THREE.SphereGeometry(0.068, 7, 6);
    transformGeo(tuber, tx, ty, tz, idx * 0.6, idx * 0.9, 0, 1.35, 0.85, 0.95);
    pushPart(fruit, tuber, 0xc99c5b);
  });

  for (let r = 0; r < 7; r++) {
    const rAng = (r / 7) * Math.PI * 2;
    const rTube = makeTaperedTube(
      [
        new THREE.Vector3(0, -0.02, 0),
        new THREE.Vector3(Math.cos(rAng) * 0.16, -0.28, Math.sin(rAng) * 0.16),
        new THREE.Vector3(Math.cos(rAng) * 0.22, -0.48, Math.sin(rAng) * 0.22),
      ],
      0.012,
      0.003,
      4,
      4
    );
    pushPart(root, rTube, 0xd8c8a2);
  }

  return {
    morphology: 'potato',
    isTree: false,
    hasUndergroundFruit: true,
    canGoldenRipen: false,
    stemGeo: finalizeParts(stem),
    leafGeo: finalizeParts(leaf),
    fruitGeo: finalizeParts(fruit),
    rootGeo: finalizeParts(root),
    stemRoughness: 0.72,
    leafRoughness: 0.64,
    fruitRoughness: 0.78,
    typicalRootDepthM: 0.5,
    swayFactor: 0.45,
  };
}

function buildOnion(): BuiltCropGeometry {
  const stem: THREE.BufferGeometry[] = [];
  const leaf: THREE.BufferGeometry[] = [];
  const fruit: THREE.BufferGeometry[] = [];
  const root: THREE.BufferGeometry[] = [];

  // Short pale basal collar
  const collar = new THREE.CylinderGeometry(0.032, 0.042, 0.09, 7);
  transformGeo(collar, 0, 0.08, 0);
  pushPart(stem, collar, 0xd4e2b8);

  // 7 upright hollow tubular green onion shoots tapering to tips
  for (let i = 0; i < 7; i++) {
    const ang = (i / 7) * Math.PI * 2;
    const spread = i === 0 ? 0.02 : 0.12 + (i % 2) * 0.05;
    const h = 0.52 + (i % 3) * 0.08;
    const tube = makeTaperedTube(
      [
        new THREE.Vector3(0, 0.09, 0),
        new THREE.Vector3(Math.cos(ang) * spread * 0.4, h * 0.55, Math.sin(ang) * spread * 0.4),
        new THREE.Vector3(Math.cos(ang) * spread, h, Math.sin(ang) * spread),
      ],
      0.017,
      0.003,
      5,
      5
    );
    pushPart(leaf, tube, 0x489c45);
  }

  // Glossy purple-red sculpted LatheGeometry onion bulb half-sitting at soil surface!
  const bulbPoints = [
    new THREE.Vector2(0.0, -0.04),
    new THREE.Vector2(0.085, -0.02),
    new THREE.Vector2(0.115, 0.035),
    new THREE.Vector2(0.085, 0.085),
    new THREE.Vector2(0.032, 0.12),
    new THREE.Vector2(0.0, 0.13),
  ];
  const bulb = new THREE.LatheGeometry(bulbPoints, 12);
  pushPart(fruit, bulb, 0x993256);

  // Straight tight bearded tuft of onion roots directly under bulb
  for (let r = 0; r < 10; r++) {
    const rAng = (r / 10) * Math.PI * 2;
    const rad = 0.025 + (r % 2) * 0.02;
    const strand = new THREE.CylinderGeometry(0.004, 0.001, 0.34, 4);
    transformGeo(strand, Math.cos(rAng) * rad, -0.19, Math.sin(rAng) * rad);
    pushPart(root, strand, 0xf2ebd9);
  }

  return {
    morphology: 'onion',
    isTree: false,
    hasUndergroundFruit: true,
    canGoldenRipen: false,
    stemGeo: finalizeParts(stem),
    leafGeo: finalizeParts(leaf),
    fruitGeo: finalizeParts(fruit),
    rootGeo: finalizeParts(root),
    stemRoughness: 0.6,
    leafRoughness: 0.45,
    fruitRoughness: 0.34,
    typicalRootDepthM: 0.36,
    swayFactor: 0.65,
  };
}

function buildMustard(): BuiltCropGeometry {
  const stem: THREE.BufferGeometry[] = [];
  const leaf: THREE.BufferGeometry[] = [];
  const fruit: THREE.BufferGeometry[] = [];
  const root: THREE.BufferGeometry[] = [];

  const mainStem = new THREE.CylinderGeometry(0.015, 0.026, 0.92, 6);
  transformGeo(mainStem, 0, 0.46, 0);
  pushPart(stem, mainStem, 0x4e853c);

  for (let b = 0; b < 6; b++) {
    const ang = (b / 6) * Math.PI * 2 + 0.2;
    const by = 0.28 + b * 0.1;
    const bx = Math.cos(ang) * 0.24;
    const bz = Math.sin(ang) * 0.24;
    const arm = makeTaperedTube(
      [new THREE.Vector3(0, by, 0), new THREE.Vector3(bx, by + 0.28, bz)],
      0.01,
      0.004,
      3,
      4
    );
    pushPart(stem, arm, 0x558e40);

    const blade = makeCurvedLeafBlade(0.22, 0.12, 0.04, -0.05, 4);
    transformGeo(blade, bx * 0.5, by + 0.07, bz * 0.5, 0.2, ang, 0);
    pushPart(leaf, blade, 0x458b3c);

    // Bright canary-yellow 4-petal mustard blossom cluster + slender siliqua pods
    for (let f = 0; f < 4; f++) {
      const fAng = ang + (f - 1.5) * 0.45;
      const flower = new THREE.DodecahedronGeometry(0.038, 0);
      transformGeo(
        flower,
        bx + Math.cos(fAng) * 0.045,
        by + 0.28 + f * 0.028,
        bz + Math.sin(fAng) * 0.045
      );
      pushPart(fruit, flower, 0xf5d020);
    }
    const siliqua = new THREE.CylinderGeometry(0.006, 0.004, 0.11, 4);
    transformGeo(siliqua, bx * 0.85, by + 0.22, bz * 0.85, 0.35, ang, 0);
    pushPart(fruit, siliqua, 0x7aa63c);
  }

  const tap = makeTaperedTube(
    [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -0.76, 0)],
    0.022,
    0.004,
    5,
    5
  );
  pushPart(root, tap, 0xdfd3b4);

  return {
    morphology: 'mustard',
    isTree: false,
    hasUndergroundFruit: false,
    canGoldenRipen: false,
    stemGeo: finalizeParts(stem),
    leafGeo: finalizeParts(leaf),
    fruitGeo: finalizeParts(fruit),
    rootGeo: finalizeParts(root),
    stemRoughness: 0.72,
    leafRoughness: 0.64,
    fruitRoughness: 0.48,
    typicalRootDepthM: 0.76,
    swayFactor: 0.88,
  };
}

function buildGroundnut(): BuiltCropGeometry {
  const stem: THREE.BufferGeometry[] = [];
  const leaf: THREE.BufferGeometry[] = [];
  const fruit: THREE.BufferGeometry[] = [];
  const root: THREE.BufferGeometry[] = [];

  // Low creeping sprawling stems hugging ground level
  for (let b = 0; b < 6; b++) {
    const ang = (b / 6) * Math.PI * 2;
    const len = 0.28;
    const bx = Math.cos(ang) * len;
    const bz = Math.sin(ang) * len;
    const runner = makeTaperedTube(
      [
        new THREE.Vector3(0, 0.04, 0),
        new THREE.Vector3(bx * 0.6, 0.16, bz * 0.6),
        new THREE.Vector3(bx, 0.14, bz),
      ],
      0.013,
      0.007,
      4,
      4
    );
    pushPart(stem, runner, 0x4f873c);

    // 4-leaflet peanut rosette fans
    for (let l = 0; l < 3; l++) {
      const lAng = ang + (l - 1) * 0.8;
      const blade = makeCurvedLeafBlade(0.15, 0.085, 0.03, -0.02, 3);
      transformGeo(blade, bx * (0.45 + l * 0.22), 0.15 + (l % 2) * 0.03, bz * (0.45 + l * 0.22), 0.05, lAng, 0);
      pushPart(leaf, blade, 0x42913e);
    }

    // Small golden groundnut flower near base + burrowing peg
    const fl = new THREE.SphereGeometry(0.022, 5, 4);
    transformGeo(fl, bx * 0.48, 0.11, bz * 0.48);
    pushPart(leaf, fl, 0xf2bf29);

    const peg = makeTaperedTube(
      [
        new THREE.Vector3(bx * 0.45, 0.08, bz * 0.45),
        new THREE.Vector3(bx * 0.55, -0.1, bz * 0.55),
      ],
      0.006,
      0.005,
      3,
      4
    );
    pushPart(stem, peg, 0xa89262);

    // Reticulated beige underground peanut pod (2-lobed shell)!
    for (let p = 0; p < 2; p++) {
      const pod = new THREE.SphereGeometry(0.044, 6, 5);
      transformGeo(
        pod,
        bx * 0.55 + Math.cos(ang) * (p * 0.045),
        -0.13 - p * 0.015,
        bz * 0.55 + Math.sin(ang) * (p * 0.045),
        0,
        ang,
        0,
        1.15,
        0.78,
        0.78
      );
      pushPart(fruit, pod, 0xd9ba84);
    }
  }

  const tap = makeTaperedTube(
    [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -0.62, 0)],
    0.02,
    0.004,
    5,
    5
  );
  pushPart(root, tap, 0xd8cba9);
  for (let n = 0; n < 5; n++) {
    const nAng = (n / 5) * Math.PI * 2;
    const lat = makeTaperedTube(
      [new THREE.Vector3(0, -0.15 - n * 0.07, 0), new THREE.Vector3(Math.cos(nAng) * 0.18, -0.25 - n * 0.07, Math.sin(nAng) * 0.18)],
      0.009,
      0.003,
      3,
      4
    );
    pushPart(root, lat, 0xe2d5b8);
  }

  return {
    morphology: 'groundnut',
    isTree: false,
    hasUndergroundFruit: true,
    canGoldenRipen: false,
    stemGeo: finalizeParts(stem),
    leafGeo: finalizeParts(leaf),
    fruitGeo: finalizeParts(fruit),
    rootGeo: finalizeParts(root),
    stemRoughness: 0.72,
    leafRoughness: 0.62,
    fruitRoughness: 0.82,
    typicalRootDepthM: 0.62,
    swayFactor: 0.4,
  };
}

function buildSoybean(): BuiltCropGeometry {
  const stem: THREE.BufferGeometry[] = [];
  const leaf: THREE.BufferGeometry[] = [];
  const fruit: THREE.BufferGeometry[] = [];
  const root: THREE.BufferGeometry[] = [];

  const mainStem = new THREE.CylinderGeometry(0.018, 0.028, 0.68, 6);
  transformGeo(mainStem, 0, 0.34, 0);
  pushPart(stem, mainStem, 0x4f783a);

  for (let b = 0; b < 6; b++) {
    const ang = (b / 6) * Math.PI * 2;
    const by = 0.18 + b * 0.08;
    const bx = Math.cos(ang) * 0.22;
    const bz = Math.sin(ang) * 0.22;
    const arm = makeTaperedTube(
      [new THREE.Vector3(0, by, 0), new THREE.Vector3(bx, by + 0.16, bz)],
      0.012,
      0.005,
      3,
      4
    );
    pushPart(stem, arm, 0x56823f);

    // Broad oval trifoliate soybean leaves
    for (let l = 0; l < 3; l++) {
      const blade = makeCurvedLeafBlade(0.22, 0.15, 0.05, -0.05, 4);
      transformGeo(blade, bx * 0.7, by + 0.14, bz * 0.7, 0.18, ang + (l - 1) * 0.75, 0);
      pushPart(leaf, blade, 0x3b8a3f);
    }

    // Tight clusters of fuzzy tan-green soybean pods tucked along stems
    for (let p = 0; p < 3; p++) {
      const pod = new THREE.SphereGeometry(0.025, 5, 4);
      transformGeo(
        pod,
        bx * 0.45 + Math.cos(ang + p) * 0.028,
        by + 0.04 + p * 0.025,
        bz * 0.45 + Math.sin(ang + p) * 0.028,
        0.3,
        ang,
        0,
        0.65,
        1.9,
        0.65
      );
      pushPart(fruit, pod, 0xbec962);
    }
  }

  const tap = makeTaperedTube(
    [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -0.7, 0)],
    0.022,
    0.004,
    5,
    5
  );
  pushPart(root, tap, 0xd8cba9);
  for (let n = 0; n < 5; n++) {
    const nAng = (n / 5) * Math.PI * 2;
    const ny = -0.12 - n * 0.08;
    const nodule = new THREE.SphereGeometry(0.026, 5, 4);
    transformGeo(nodule, Math.cos(nAng) * 0.07, ny, Math.sin(nAng) * 0.07);
    pushPart(root, nodule, 0xf2b5b5);
  }

  return {
    morphology: 'soybean',
    isTree: false,
    hasUndergroundFruit: false,
    canGoldenRipen: true,
    stemGeo: finalizeParts(stem),
    leafGeo: finalizeParts(leaf),
    fruitGeo: finalizeParts(fruit),
    rootGeo: finalizeParts(root),
    stemRoughness: 0.74,
    leafRoughness: 0.64,
    fruitRoughness: 0.76,
    typicalRootDepthM: 0.72,
    swayFactor: 0.68,
  };
}

function buildRagi(): BuiltCropGeometry {
  const stem: THREE.BufferGeometry[] = [];
  const leaf: THREE.BufferGeometry[] = [];
  const fruit: THREE.BufferGeometry[] = [];
  const root: THREE.BufferGeometry[] = [];

  // Compact tuft of 5 thick green tillers with characteristic curved 5-finger grain panicles!
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2;
    const spread = 0.09;
    const h = 0.76 + (i % 2) * 0.08;
    const stalk = makeTaperedTube(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(Math.cos(ang) * spread * 0.5, h * 0.5, Math.sin(ang) * spread * 0.5),
        new THREE.Vector3(Math.cos(ang) * spread, h, Math.sin(ang) * spread),
      ],
      0.018,
      0.01,
      5,
      5
    );
    pushPart(stem, stalk, 0x569240);

    for (let l = 0; l < 2; l++) {
      const blade = makeCurvedLeafBlade(0.36, 0.06, 0.12, -0.15, 4);
      transformGeo(blade, Math.cos(ang) * spread * 0.5, h * (0.35 + l * 0.25), Math.sin(ang) * spread * 0.5, -0.35, ang + l * 1.1, 0);
      pushPart(leaf, blade, 0x4d9941);
    }

    // Signature 5-finger curved panicle claw at top!
    const topX = Math.cos(ang) * spread;
    const topZ = Math.sin(ang) * spread;
    for (let f = 0; f < 5; f++) {
      const fAng = ang + (f / 5) * Math.PI * 2;
      const finger = makeTaperedTube(
        [
          new THREE.Vector3(topX, h, topZ),
          new THREE.Vector3(topX + Math.cos(fAng) * 0.055, h + 0.08, topZ + Math.sin(fAng) * 0.055),
          new THREE.Vector3(topX + Math.cos(fAng) * 0.035, h + 0.12, topZ + Math.sin(fAng) * 0.035),
        ],
        0.014,
        0.011,
        4,
        4
      );
      pushPart(fruit, finger, 0x9c4832); // Rich finger-millet maroon-brown grain fingers
    }
  }

  for (let r = 0; r < 9; r++) {
    const rAng = (r / 9) * Math.PI * 2;
    const rTube = makeTaperedTube(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(Math.cos(rAng) * 0.16, -0.45, Math.sin(rAng) * 0.16),
      ],
      0.014,
      0.003,
      4,
      4
    );
    pushPart(root, rTube, 0xe4d9be);
  }

  return {
    morphology: 'ragi',
    isTree: false,
    hasUndergroundFruit: false,
    canGoldenRipen: false,
    stemGeo: finalizeParts(stem),
    leafGeo: finalizeParts(leaf),
    fruitGeo: finalizeParts(fruit),
    rootGeo: finalizeParts(root),
    stemRoughness: 0.72,
    leafRoughness: 0.64,
    fruitRoughness: 0.72,
    typicalRootDepthM: 0.68,
    swayFactor: 0.9,
  };
}

function buildSorghum(): BuiltCropGeometry {
  const stem: THREE.BufferGeometry[] = [];
  const leaf: THREE.BufferGeometry[] = [];
  const fruit: THREE.BufferGeometry[] = [];
  const root: THREE.BufferGeometry[] = [];

  const h = 1.62;
  const cane = new THREE.CylinderGeometry(0.028, 0.042, h, 8);
  transformGeo(cane, 0, h * 0.5, 0);
  pushPart(stem, cane, 0x5c8c3a);

  for (let l = 0; l < 7; l++) {
    const ang = l * 2.1;
    const blade = makeCurvedLeafBlade(0.58, 0.11, 0.18, -0.25, 5);
    transformGeo(blade, 0, 0.35 + l * 0.17, 0, -0.28, ang, 0);
    pushPart(leaf, blade, 0x4b9440);
  }

  // Heavy compact pearly-cream Jowar grain panicle head slightly nodding at apex!
  for (let p = 0; p < 5; p++) {
    const cluster = new THREE.DodecahedronGeometry(0.068 - p * 0.006, 1);
    transformGeo(
      cluster,
      Math.cos(p * 1.4) * 0.025,
      h + 0.08 + p * 0.048,
      Math.sin(p * 1.4) * 0.025,
      0,
      p,
      0,
      1.1,
      0.95,
      1.1
    );
    pushPart(fruit, cluster, p % 2 === 0 ? 0xe8dec2 : 0xd6c79c);
  }

  for (let r = 0; r < 7; r++) {
    const rAng = (r / 7) * Math.PI * 2;
    const rTube = makeTaperedTube(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(Math.cos(rAng) * 0.14, -0.5, Math.sin(rAng) * 0.14),
        new THREE.Vector3(Math.cos(rAng) * 0.2, -1.02, Math.sin(rAng) * 0.2),
      ],
      0.02,
      0.004,
      5,
      4
    );
    pushPart(root, rTube, 0xdfd3b4);
  }

  return {
    morphology: 'sorghum',
    isTree: false,
    hasUndergroundFruit: false,
    canGoldenRipen: false,
    stemGeo: finalizeParts(stem),
    leafGeo: finalizeParts(leaf),
    fruitGeo: finalizeParts(fruit),
    rootGeo: finalizeParts(root),
    stemRoughness: 0.7,
    leafRoughness: 0.56,
    fruitRoughness: 0.66,
    typicalRootDepthM: 1.02,
    swayFactor: 0.78,
  };
}

function buildTallPulse(): BuiltCropGeometry {
  const stem: THREE.BufferGeometry[] = [];
  const leaf: THREE.BufferGeometry[] = [];
  const fruit: THREE.BufferGeometry[] = [];
  const root: THREE.BufferGeometry[] = [];

  // Tall woody pigeon pea (Tur/Arhar) perennial-like shrub up to 1.6m!
  const trunk = new THREE.CylinderGeometry(0.024, 0.044, 1.15, 7);
  transformGeo(trunk, 0, 0.575, 0);
  pushPart(stem, trunk, 0x5c4c37);

  for (let b = 0; b < 7; b++) {
    const ang = (b / 7) * Math.PI * 2 + 0.4;
    const by = 0.48 + b * 0.11;
    const bx = Math.cos(ang) * 0.34;
    const bz = Math.sin(ang) * 0.34;
    const limb = makeTaperedTube(
      [new THREE.Vector3(0, by, 0), new THREE.Vector3(bx, by + 0.42, bz)],
      0.015,
      0.006,
      4,
      4
    );
    pushPart(stem, limb, 0x627342);

    for (let l = 0; l < 3; l++) {
      const blade = makeCurvedLeafBlade(0.22, 0.08, 0.04, -0.05, 3);
      transformGeo(blade, bx * 0.72, by + 0.28, bz * 0.72, 0.15, ang + (l - 1) * 0.7, 0);
      pushPart(leaf, blade, 0x3f8a42);
    }

    // Yellow Tur pea flowers & maroon-streaked hanging pods
    const flower = new THREE.SphereGeometry(0.032, 5, 4);
    transformGeo(flower, bx, by + 0.44, bz);
    pushPart(fruit, flower, 0xf2c229);

    for (let p = 0; p < 2; p++) {
      const pod = new THREE.CylinderGeometry(0.014, 0.01, 0.16, 5);
      transformGeo(pod, bx * 0.84 + p * 0.04, by + 0.28, bz * 0.84, 0.25, ang, 0);
      pushPart(fruit, pod, 0x995838);
    }
  }

  // Deep subsoiler taproot breaking hardpans + nitrogen nodules
  const tap = makeTaperedTube(
    [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -1.25, 0)],
    0.038,
    0.005,
    6,
    5
  );
  pushPart(root, tap, 0xcab892);
  for (let n = 0; n < 7; n++) {
    const nAng = (n / 7) * Math.PI * 2;
    const ny = -0.2 - n * 0.12;
    const lat = makeTaperedTube(
      [new THREE.Vector3(0, ny, 0), new THREE.Vector3(Math.cos(nAng) * 0.26, ny - 0.14, Math.sin(nAng) * 0.26)],
      0.014,
      0.003,
      3,
      4
    );
    pushPart(root, lat, 0xd8c8a6);
    const nodule = new THREE.SphereGeometry(0.028, 5, 4);
    transformGeo(nodule, Math.cos(nAng) * 0.12, ny - 0.05, Math.sin(nAng) * 0.12);
    pushPart(root, nodule, 0xf2b5b5);
  }

  return {
    morphology: 'tall_pulse',
    isTree: false,
    hasUndergroundFruit: false,
    canGoldenRipen: false,
    stemGeo: finalizeParts(stem),
    leafGeo: finalizeParts(leaf),
    fruitGeo: finalizeParts(fruit),
    rootGeo: finalizeParts(root),
    stemRoughness: 0.8,
    leafRoughness: 0.64,
    fruitRoughness: 0.56,
    typicalRootDepthM: 1.25,
    swayFactor: 0.58,
  };
}

function buildTurmeric(): BuiltCropGeometry {
  const stem: THREE.BufferGeometry[] = [];
  const leaf: THREE.BufferGeometry[] = [];
  const fruit: THREE.BufferGeometry[] = [];
  const root: THREE.BufferGeometry[] = [];

  // Tall upright pseudostem wrapping broad tropical pleated turmeric leaves!
  const pseudostem = new THREE.CylinderGeometry(0.032, 0.048, 0.42, 7);
  transformGeo(pseudostem, 0, 0.21, 0);
  pushPart(stem, pseudostem, 0x5c9640);

  for (let l = 0; l < 6; l++) {
    const ang = (l / 6) * Math.PI * 2 + 0.25;
    const blade = makeCurvedLeafBlade(0.68, 0.24, 0.18, -0.14, 6);
    transformGeo(blade, 0, 0.36 + (l % 2) * 0.08, 0, -0.78, ang, 0);
    pushPart(leaf, blade, l % 2 === 0 ? 0x3b8f3c : 0x4ca647);
  }

  // Pale cream-pink torch-like turmeric bract cone in center
  const bract = new THREE.ConeGeometry(0.055, 0.24, 7);
  transformGeo(bract, 0, 0.58, 0);
  pushPart(leaf, bract, 0xe8d9be);

  // Knotted bright orange-gold underground turmeric rhizomes!
  const rhizomes = [
    [-0.1, -0.14, 0.08, 0.5],
    [0.11, -0.16, -0.05, -0.7],
    [0.02, -0.19, 0.12, 1.1],
    [-0.08, -0.22, -0.1, 2.2],
  ];
  rhizomes.forEach(([rx, ry, rz, rot]) => {
    const finger = new THREE.CylinderGeometry(0.032, 0.022, 0.18, 6);
    transformGeo(finger, rx, ry, rz, Math.PI / 2 - 0.18, rot, 0);
    pushPart(fruit, finger, 0xe6841c);
  });

  for (let r = 0; r < 8; r++) {
    const rAng = (r / 8) * Math.PI * 2;
    const rTube = makeTaperedTube(
      [
        new THREE.Vector3(0, -0.1, 0),
        new THREE.Vector3(Math.cos(rAng) * 0.16, -0.35, Math.sin(rAng) * 0.16),
        new THREE.Vector3(Math.cos(rAng) * 0.22, -0.58, Math.sin(rAng) * 0.22),
      ],
      0.015,
      0.004,
      4,
      4
    );
    pushPart(root, rTube, 0xe2cfa4);
  }

  return {
    morphology: 'turmeric',
    isTree: false,
    hasUndergroundFruit: true,
    canGoldenRipen: false,
    stemGeo: finalizeParts(stem),
    leafGeo: finalizeParts(leaf),
    fruitGeo: finalizeParts(fruit),
    rootGeo: finalizeParts(root),
    stemRoughness: 0.68,
    leafRoughness: 0.48,
    fruitRoughness: 0.72,
    typicalRootDepthM: 0.58,
    swayFactor: 0.62,
  };
}

function buildBrinjal(): BuiltCropGeometry {
  const stem: THREE.BufferGeometry[] = [];
  const leaf: THREE.BufferGeometry[] = [];
  const fruit: THREE.BufferGeometry[] = [];
  const root: THREE.BufferGeometry[] = [];

  const mainStem = new THREE.CylinderGeometry(0.024, 0.036, 0.68, 6);
  transformGeo(mainStem, 0, 0.34, 0);
  pushPart(stem, mainStem, 0x4f6e39);

  for (let b = 0; b < 5; b++) {
    const ang = (b / 5) * Math.PI * 2 + 0.3;
    const by = 0.26 + b * 0.08;
    const bx = Math.cos(ang) * 0.25;
    const bz = Math.sin(ang) * 0.25;
    const branch = makeTaperedTube(
      [new THREE.Vector3(0, by, 0), new THREE.Vector3(bx, by + 0.14, bz)],
      0.014,
      0.006,
      3,
      4
    );
    pushPart(stem, branch, 0x56783f);

    // Broad velvety scalloped eggplant leaves
    for (let l = 0; l < 2; l++) {
      const blade = makeCurvedLeafBlade(0.28, 0.2, 0.05, -0.08, 4);
      transformGeo(blade, bx * 0.68, by + 0.12, bz * 0.68, 0.15, ang + (l === 0 ? -0.5 : 0.5), 0);
      pushPart(leaf, blade, 0x3b783e);
    }

    // Glossy deep purple teardrop eggplants with green calyx crown!
    if (b < 4) {
      const ex = bx * 0.88;
      const ez = bz * 0.88;
      const ey = by - 0.04;
      const calyx = new THREE.ConeGeometry(0.038, 0.045, 5);
      transformGeo(calyx, ex, ey + 0.08, ez);
      pushPart(fruit, calyx, 0x3b7a34);

      const eggplant = new THREE.SphereGeometry(0.068, 8, 7);
      transformGeo(eggplant, ex, ey - 0.01, ez, 0, 0, 0, 0.82, 1.55, 0.82);
      pushPart(fruit, eggplant, 0x4b1d69);
    }
  }

  for (let r = 0; r < 7; r++) {
    const rAng = (r / 7) * Math.PI * 2;
    const rTube = makeTaperedTube(
      [
        new THREE.Vector3(0, -0.01, 0),
        new THREE.Vector3(Math.cos(rAng) * 0.2, -0.38, Math.sin(rAng) * 0.2),
        new THREE.Vector3(Math.cos(rAng) * 0.26, -0.7, Math.sin(rAng) * 0.26),
      ],
      0.016,
      0.004,
      4,
      4
    );
    pushPart(root, rTube, 0xe4d9be);
  }

  return {
    morphology: 'brinjal',
    isTree: false,
    hasUndergroundFruit: false,
    canGoldenRipen: false,
    stemGeo: finalizeParts(stem),
    leafGeo: finalizeParts(leaf),
    fruitGeo: finalizeParts(fruit),
    rootGeo: finalizeParts(root),
    stemRoughness: 0.78,
    leafRoughness: 0.74,
    fruitRoughness: 0.18, // Glossy eggplant skin
    typicalRootDepthM: 0.7,
    swayFactor: 0.62,
  };
}

function buildBushPulse(): BuiltCropGeometry {
  const stem: THREE.BufferGeometry[] = [];
  const leaf: THREE.BufferGeometry[] = [];
  const fruit: THREE.BufferGeometry[] = [];
  const root: THREE.BufferGeometry[] = [];

  const mainStem = new THREE.CylinderGeometry(0.018, 0.028, 0.78, 6);
  transformGeo(mainStem, 0, 0.39, 0);
  pushPart(stem, mainStem, 0x567a3f);

  for (let b = 0; b < 6; b++) {
    const ang = (b / 6) * Math.PI * 2;
    const by = 0.22 + b * 0.09;
    const bx = Math.cos(ang) * 0.24;
    const bz = Math.sin(ang) * 0.24;
    const arm = makeTaperedTube(
      [new THREE.Vector3(0, by, 0), new THREE.Vector3(bx, by + 0.16, bz)],
      0.011,
      0.005,
      3,
      4
    );
    pushPart(stem, arm, 0x5d8442);

    // Fine paired pinnate legume leaflets
    for (let l = 0; l < 2; l++) {
      const blade = makeCurvedLeafBlade(0.18, 0.085, 0.03, -0.04, 3);
      transformGeo(blade, bx * 0.65, by + 0.11, bz * 0.65, 0.15, ang + (l === 0 ? -0.6 : 0.6), 0);
      pushPart(leaf, blade, 0x3e8842);
    }

    // Hanging flat legume seed pods
    const pod = new THREE.CylinderGeometry(0.016, 0.012, 0.14, 5);
    transformGeo(pod, bx * 0.88, by + 0.07, bz * 0.88, 0.18, ang, 0);
    pushPart(fruit, pod, 0xa8be4b);
  }

  // Branching taproot with pale pink nitrogen-fixing nodules!
  const tap = makeTaperedTube(
    [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -0.75, 0)],
    0.022,
    0.004,
    5,
    5
  );
  pushPart(root, tap, 0xd8cba9);
  for (let n = 0; n < 6; n++) {
    const nAng = (n / 6) * Math.PI * 2;
    const ny = -0.14 - n * 0.08;
    const lat = makeTaperedTube(
      [new THREE.Vector3(0, ny, 0), new THREE.Vector3(Math.cos(nAng) * 0.18, ny - 0.1, Math.sin(nAng) * 0.18)],
      0.01,
      0.003,
      3,
      4
    );
    pushPart(root, lat, 0xe2d5b8);

    const nodule = new THREE.SphereGeometry(0.024, 5, 4);
    transformGeo(nodule, Math.cos(nAng) * 0.09, ny - 0.04, Math.sin(nAng) * 0.09);
    pushPart(root, nodule, 0xf2b5b5);
  }

  return {
    morphology: 'bush_pulse',
    isTree: false,
    hasUndergroundFruit: false,
    canGoldenRipen: false,
    stemGeo: finalizeParts(stem),
    leafGeo: finalizeParts(leaf),
    fruitGeo: finalizeParts(fruit),
    rootGeo: finalizeParts(root),
    stemRoughness: 0.74,
    leafRoughness: 0.65,
    fruitRoughness: 0.58,
    typicalRootDepthM: 0.78,
    swayFactor: 0.72,
  };
}

function buildMangoTree(): BuiltCropGeometry {
  const stem: THREE.BufferGeometry[] = [];
  const leaf: THREE.BufferGeometry[] = [];
  const fruit: THREE.BufferGeometry[] = [];
  const root: THREE.BufferGeometry[] = [];

  // Thick gnarled trunk splitting into 4 structural scaffold limbs
  const trunk = makeTaperedTube(
    [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.04, 0.75, -0.02),
      new THREE.Vector3(0.0, 1.45, 0.02),
    ],
    0.18,
    0.11,
    6,
    8
  );
  pushPart(stem, trunk, 0x573b26);

  for (let b = 0; b < 4; b++) {
    const ang = (b / 4) * Math.PI * 2 + 0.35;
    const lx = Math.cos(ang) * 0.75;
    const lz = Math.sin(ang) * 0.75;
    const limb = makeTaperedTube(
      [
        new THREE.Vector3(0, 1.35, 0),
        new THREE.Vector3(lx * 0.5, 1.75, lz * 0.5),
        new THREE.Vector3(lx, 2.08, lz),
      ],
      0.09,
      0.036,
      5,
      6
    );
    pushPart(stem, limb, 0x5d412b);

    // Rich layered dome canopy clusters around each scaffold limb
    for (let c = 0; c < 2; c++) {
      const cluster = new THREE.DodecahedronGeometry(0.56 - c * 0.1, 1);
      transformGeo(
        cluster,
        lx * (0.72 + c * 0.28),
        2.12 + c * 0.26,
        lz * (0.72 + c * 0.28),
        0,
        ang,
        0,
        1.15,
        0.78,
        1.15
      );
      pushPart(leaf, cluster, c === 0 ? 0x2a6d2e : 0x368238);
    }

    // Radiating pointed mango leaf sprays on outer canopy
    for (let s = 0; s < 3; s++) {
      const sAng = ang + (s - 1) * 0.6;
      const blade = makeCurvedLeafBlade(0.45, 0.11, 0.06, -0.15, 4);
      transformGeo(blade, lx * 0.95, 2.05, lz * 0.95, 0.2, sAng, 0);
      pushPart(leaf, blade, 0x3b8a3b);
    }

    // Hanging teardrop golden-orange mangoes!
    const mAng = ang + 0.4;
    const mx = Math.cos(mAng) * 0.78;
    const mz = Math.sin(mAng) * 0.78;
    const mango = new THREE.SphereGeometry(0.095, 7, 6);
    transformGeo(mango, mx, 1.78, mz, 0, 0, 0, 0.85, 1.32, 0.85);
    pushPart(fruit, mango, 0xf29f24);
  }

  // Crown dome cluster + center mangoes
  const crown = new THREE.DodecahedronGeometry(0.64, 1);
  transformGeo(crown, 0, 2.52, 0, 0, 0, 0, 1.25, 0.82, 1.25);
  pushPart(leaf, crown, 0x327a34);

  // Massive buttress taproot + spreading lateral roots
  const tap = makeTaperedTube(
    [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -0.8, 0), new THREE.Vector3(0, -1.5, 0)],
    0.17,
    0.02,
    6,
    7
  );
  pushPart(root, tap, 0x87684a);
  for (let r = 0; r < 6; r++) {
    const rAng = (r / 6) * Math.PI * 2;
    const lat = makeTaperedTube(
      [
        new THREE.Vector3(0, -0.12, 0),
        new THREE.Vector3(Math.cos(rAng) * 0.55, -0.42, Math.sin(rAng) * 0.55),
        new THREE.Vector3(Math.cos(rAng) * 1.05, -0.88, Math.sin(rAng) * 1.05),
      ],
      0.085,
      0.012,
      5,
      5
    );
    pushPart(root, lat, 0x9c7b5a);
  }

  return {
    morphology: 'tree_mango',
    isTree: true,
    hasUndergroundFruit: false,
    canGoldenRipen: false,
    stemGeo: finalizeParts(stem),
    leafGeo: finalizeParts(leaf),
    fruitGeo: finalizeParts(fruit),
    rootGeo: finalizeParts(root),
    stemRoughness: 0.88,
    leafRoughness: 0.56,
    fruitRoughness: 0.34,
    typicalRootDepthM: 1.5,
    swayFactor: 0.28,
  };
}

function buildCoconutPalm(): BuiltCropGeometry {
  const stem: THREE.BufferGeometry[] = [];
  const leaf: THREE.BufferGeometry[] = [];
  const fruit: THREE.BufferGeometry[] = [];
  const root: THREE.BufferGeometry[] = [];

  // Gracefully curved, ringed palm trunk!
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.14, 1.05, 0.06),
    new THREE.Vector3(0.28, 2.25, 0.1),
    new THREE.Vector3(0.24, 3.25, 0.08),
  ]);
  const trunkTube = makeTaperedTube(curve.getPoints(4), 0.14, 0.078, 12, 8);
  pushPart(stem, trunkTube, 0x765d46);

  // Trunk leaf-scar rings
  for (let i = 1; i < 12; i++) {
    const t = i / 12;
    const pt = curve.getPointAt(t);
    const r = THREE.MathUtils.lerp(0.138, 0.08, t);
    const ring = new THREE.TorusGeometry(r, 0.011, 4, 8);
    transformGeo(ring, pt.x, pt.y, pt.z, Math.PI / 2, 0, 0);
    pushPart(stem, ring, 0x5c4734);
  }

  const topPt = curve.getPointAt(1);

  // 11 arching feathery pinnate palm fronds radiating 360°!
  const frondCount = 11;
  for (let f = 0; f < frondCount; f++) {
    const ang = (f / frondCount) * Math.PI * 2;
    const tier = f % 2 === 0 ? 0.15 : -0.18;
    const frondLen = 1.38;

    // Frond spine
    const spine = makeTaperedTube(
      [
        new THREE.Vector3(topPt.x, topPt.y, topPt.z),
        new THREE.Vector3(
          topPt.x + Math.cos(ang) * frondLen * 0.5,
          topPt.y + 0.34 + tier,
          topPt.z + Math.sin(ang) * frondLen * 0.5
        ),
        new THREE.Vector3(
          topPt.x + Math.cos(ang) * frondLen,
          topPt.y - 0.42 + tier,
          topPt.z + Math.sin(ang) * frondLen
        ),
      ],
      0.024,
      0.005,
      6,
      4
    );
    pushPart(leaf, spine, 0x458736);

    // Pinnate leaflets fanning off both sides of the palm frond
    const frondCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(topPt.x, topPt.y, topPt.z),
      new THREE.Vector3(
        topPt.x + Math.cos(ang) * frondLen * 0.5,
        topPt.y + 0.34 + tier,
        topPt.z + Math.sin(ang) * frondLen * 0.5
      ),
      new THREE.Vector3(
        topPt.x + Math.cos(ang) * frondLen,
        topPt.y - 0.42 + tier,
        topPt.z + Math.sin(ang) * frondLen
      ),
    ]);

    for (let k = 1; k <= 6; k++) {
      const kt = k / 7;
      const p = frondCurve.getPointAt(kt);
      const lScale = Math.sin(kt * Math.PI) * 0.45 + 0.15;
      for (const side of [-1, 1]) {
        const leaflet = makeCurvedLeafBlade(lScale, 0.055, 0.03, -0.14, 3);
        transformGeo(leaflet, p.x, p.y, p.z, 0.25, ang + side * 1.15, 0);
        pushPart(leaf, leaflet, k % 2 === 0 ? 0x3b8c37 : 0x4aa041);
      }
    }
  }

  // Cluster of 6 ovoid coconuts tucked right under the crown
  for (let c = 0; c < 6; c++) {
    const cAng = (c / 6) * Math.PI * 2;
    const nut = new THREE.SphereGeometry(0.115, 7, 6);
    transformGeo(
      nut,
      topPt.x + Math.cos(cAng) * 0.14,
      topPt.y - 0.14,
      topPt.z + Math.sin(cAng) * 0.14,
      0,
      0,
      0,
      0.92,
      1.18,
      0.92
    );
    pushPart(fruit, nut, c % 2 === 0 ? 0x5c8532 : 0x7c542b);
  }

  // Dense fibrous palm root bole
  for (let r = 0; r < 14; r++) {
    const rAng = (r / 14) * Math.PI * 2;
    const spread = 0.42 + (r % 3) * 0.22;
    const depth = 0.85 + (r % 3) * 0.2;
    const cord = makeTaperedTube(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(Math.cos(rAng) * spread * 0.5, -depth * 0.45, Math.sin(rAng) * spread * 0.5),
        new THREE.Vector3(Math.cos(rAng) * spread, -depth, Math.sin(rAng) * spread),
      ],
      0.025,
      0.008,
      4,
      4
    );
    pushPart(root, cord, 0xcab591);
  }

  return {
    morphology: 'tree_coconut',
    isTree: true,
    hasUndergroundFruit: false,
    canGoldenRipen: false,
    stemGeo: finalizeParts(stem),
    leafGeo: finalizeParts(leaf),
    fruitGeo: finalizeParts(fruit),
    rootGeo: finalizeParts(root),
    stemRoughness: 0.86,
    leafRoughness: 0.52,
    fruitRoughness: 0.65,
    typicalRootDepthM: 1.25,
    swayFactor: 0.45,
  };
}

function buildNeemTree(): BuiltCropGeometry {
  const stem: THREE.BufferGeometry[] = [];
  const leaf: THREE.BufferGeometry[] = [];
  const fruit: THREE.BufferGeometry[] = [];
  const root: THREE.BufferGeometry[] = [];

  const trunk = makeTaperedTube(
    [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(-0.03, 0.85, 0.02),
      new THREE.Vector3(0.02, 1.65, -0.02),
    ],
    0.16,
    0.095,
    6,
    7
  );
  pushPart(stem, trunk, 0x513a29);

  for (let b = 0; b < 5; b++) {
    const ang = (b / 5) * Math.PI * 2;
    const lx = Math.cos(ang) * 0.82;
    const lz = Math.sin(ang) * 0.82;
    const limb = makeTaperedTube(
      [new THREE.Vector3(0, 1.55, 0), new THREE.Vector3(lx, 2.28, lz)],
      0.072,
      0.028,
      4,
      5
    );
    pushPart(stem, limb, 0x5c422f);

    // Wide airy umbrella canopy clouds
    const cloud = new THREE.DodecahedronGeometry(0.58, 1);
    transformGeo(cloud, lx * 0.9, 2.38, lz * 0.9, 0, ang, 0, 1.28, 0.64, 1.28);
    pushPart(leaf, cloud, 0x3b8541);

    const berry = new THREE.SphereGeometry(0.048, 5, 4);
    transformGeo(berry, lx * 0.85, 2.15, lz * 0.85);
    pushPart(fruit, berry, 0xc7d654);
  }

  const topCrown = new THREE.DodecahedronGeometry(0.66, 1);
  transformGeo(topCrown, 0, 2.68, 0, 0, 0, 0, 1.38, 0.66, 1.38);
  pushPart(leaf, topCrown, 0x47944b);

  const tap = makeTaperedTube(
    [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -1.42, 0)],
    0.15,
    0.02,
    5,
    6
  );
  pushPart(root, tap, 0x8c6d4f);
  for (let r = 0; r < 5; r++) {
    const rAng = (r / 5) * Math.PI * 2;
    const lat = makeTaperedTube(
      [new THREE.Vector3(0, -0.18, 0), new THREE.Vector3(Math.cos(rAng) * 0.95, -0.82, Math.sin(rAng) * 0.95)],
      0.068,
      0.012,
      4,
      4
    );
    pushPart(root, lat, 0x9e7d5d);
  }

  return {
    morphology: 'tree_neem',
    isTree: true,
    hasUndergroundFruit: false,
    canGoldenRipen: false,
    stemGeo: finalizeParts(stem),
    leafGeo: finalizeParts(leaf),
    fruitGeo: finalizeParts(fruit),
    rootGeo: finalizeParts(root),
    stemRoughness: 0.9,
    leafRoughness: 0.62,
    fruitRoughness: 0.5,
    typicalRootDepthM: 1.45,
    swayFactor: 0.32,
  };
}

function buildMoringaTree(): BuiltCropGeometry {
  const stem: THREE.BufferGeometry[] = [];
  const leaf: THREE.BufferGeometry[] = [];
  const fruit: THREE.BufferGeometry[] = [];
  const root: THREE.BufferGeometry[] = [];

  const trunk = makeTaperedTube(
    [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.03, 0.85, 0), new THREE.Vector3(-0.02, 1.4, 0)],
    0.11,
    0.065,
    5,
    7
  );
  pushPart(stem, trunk, 0x736252);

  for (let b = 0; b < 4; b++) {
    const ang = (b / 4) * Math.PI * 2 + 0.5;
    const lx = Math.cos(ang) * 0.72;
    const lz = Math.sin(ang) * 0.72;
    const limb = makeTaperedTube(
      [new THREE.Vector3(0, 1.32, 0), new THREE.Vector3(lx, 2.02, lz)],
      0.052,
      0.02,
      4,
      5
    );
    pushPart(stem, limb, 0x7e6d5b);

    // Light airy feathery leaf puffs
    const cloud = new THREE.DodecahedronGeometry(0.46, 1);
    transformGeo(cloud, lx * 0.95, 2.15, lz * 0.95, 0, ang, 0, 1.2, 0.65, 1.2);
    pushPart(leaf, cloud, 0x4ca149);

    // Long hanging green drumstick pods dangling beneath branches!
    for (let d = 0; d < 2; d++) {
      const dAng = ang + (d === 0 ? -0.35 : 0.35);
      const dx = lx * (0.65 + d * 0.28) + Math.cos(dAng) * 0.08;
      const dz = lz * (0.65 + d * 0.28) + Math.sin(dAng) * 0.08;
      const pod = new THREE.CylinderGeometry(0.015, 0.01, 0.44, 5);
      transformGeo(pod, dx, 1.72 - d * 0.06, dz, 0.06, dAng, 0.04);
      pushPart(fruit, pod, 0x62ab41);
    }
  }

  const tap = makeTaperedTube(
    [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -1.28, 0)],
    0.13,
    0.025,
    5,
    6
  );
  pushPart(root, tap, 0xcab799);

  return {
    morphology: 'tree_moringa',
    isTree: true,
    hasUndergroundFruit: false,
    canGoldenRipen: false,
    stemGeo: finalizeParts(stem),
    leafGeo: finalizeParts(leaf),
    fruitGeo: finalizeParts(fruit),
    rootGeo: finalizeParts(root),
    stemRoughness: 0.85,
    leafRoughness: 0.65,
    fruitRoughness: 0.55,
    typicalRootDepthM: 1.3,
    swayFactor: 0.38,
  };
}

export function buildAllCropMorphologies(): Record<CropMorphology, BuiltCropGeometry> {
  return {
    paddy: buildPaddy(),
    wheat: buildWheat(),
    millet: buildMillet(),
    ragi: buildRagi(),
    sorghum: buildSorghum(),
    maize: buildMaize(),
    sugarcane: buildSugarcane(),
    cotton: buildCotton(),
    tomato: buildTomato(),
    brinjal: buildBrinjal(),
    potato: buildPotato(),
    turmeric: buildTurmeric(),
    onion: buildOnion(),
    groundnut: buildGroundnut(),
    mustard: buildMustard(),
    soybean: buildSoybean(),
    bush_pulse: buildBushPulse(),
    tall_pulse: buildTallPulse(),
    tree_mango: buildMangoTree(),
    tree_coconut: buildCoconutPalm(),
    tree_neem: buildNeemTree(),
    tree_moringa: buildMoringaTree(),
  };
}
