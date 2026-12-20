import * as THREE from 'three';

export interface HeatZoneWeights {
  cervical: number;
  trapezius: number;
  thoracic: number;
  lumbar: number;
  pelvis: number;
  gut: number;
  head: number;
  limb: number;
}

export interface BioHeatLoads {
  cervicalLoad: number; // 0 ~ 100
  trapeziusLoad: number; // 0 ~ 100
  lumbarLoad: number; // 0 ~ 100
  sympathetic: number; // 0 ~ 100
  gutActivity: number; // 0 ~ 100 (from gutGL + dip)
  drowsiness: number; // 0 ~ 100
}

export interface LoftSlice {
  y: number;
  rx: number; // half-width (X)
  rzFront: number; // anterior half-depth (+Z)
  rzBack: number; // posterior half-depth (-Z)
  offsetZ?: number;
  offsetX?: number;
  /** Superellipse squareness (2 = ellipse, 2.5~3.2 = athletic chest/pelvis) */
  squareness?: number;
  /** Optional spine groove indentation at back (-Z) */
  spineGroove?: number;
  /** Optional subtle pectoral/sternum contour at front (+Z) */
  chestContour?: number;
  /** Optional subtle facial sculpt at front (+Z): orbital recess + nose bridge */
  faceSculpt?: number;
  /** Zone blending weights for live thermal heatmap */
  heat?: Partial<HeatZoneWeights>;
}

const DEFAULT_HEAT: HeatZoneWeights = {
  cervical: 0,
  trapezius: 0,
  thoracic: 0,
  lumbar: 0,
  pelvis: 0,
  gut: 0,
  head: 0,
  limb: 1,
};

// Reusable color stops for zero-allocation heatmap updates
const STOP_CALM = new THREE.Color('#2b8396');
const STOP_MILD = new THREE.Color('#3ca48f');
const STOP_WARN = new THREE.Color('#df9e28');
const STOP_HIGH = new THREE.Color('#e45728');
const STOP_CRIT = new THREE.Color('#cf2038');
const SCRATCH_COLOR = new THREE.Color();

/**
 * Evaluates a clinical bio-thermal color from 0 (calm teal) to 100 (critical crimson).
 * Writes directly into `target` to avoid GC churn at 60fps.
 */
export function writeBioThermalColor(load0to100: number, target: THREE.Color): THREE.Color {
  const v = Math.max(0, Math.min(100, load0to100));
  if (v < 22) {
    return target.copy(STOP_CALM).lerp(STOP_MILD, v / 22);
  }
  if (v < 45) {
    return target.copy(STOP_MILD).lerp(STOP_WARN, (v - 22) / 23);
  }
  if (v < 72) {
    return target.copy(STOP_WARN).lerp(STOP_HIGH, (v - 45) / 27);
  }
  return target.copy(STOP_HIGH).lerp(STOP_CRIT, (v - 72) / 28);
}

export function getBioThermalHex(load0to100: number): string {
  writeBioThermalColor(load0to100, SCRATCH_COLOR);
  return `#${SCRATCH_COLOR.getHexString()}`;
}

export interface SculptedGeometryData {
  geometry: THREE.BufferGeometry;
  /** Per-vertex weights packed as [cervical, trapezius, thoracic, lumbar, pelvis, gut, head, limb] */
  zoneWeights: Float32Array;
  vertexCount: number;
}

/**
 * Builds a closed, smooth anatomical lofted BufferGeometry using asymmetric
 * superellipse cross-sections (distinct front/back depth, chest contour, spine furrow).
 */
export function createSculptedLoftGeometry(
  slices: LoftSlice[],
  radialSegments = 28,
  closeCaps = true,
): SculptedGeometryData {
  const ringVerts = radialSegments + 1;
  const numRings = slices.length;
  const capVerts = closeCaps ? 2 : 0;
  const vertexCount = numRings * ringVerts + capVerts;

  const positions = new Float32Array(vertexCount * 3);
  const colors = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const zoneWeights = new Float32Array(vertexCount * 8);

  const setVertexHeat = (vIdx: number, h: Partial<HeatZoneWeights> | undefined, backFactor: number, frontFactor: number, shoulderFactor: number) => {
    const merged: HeatZoneWeights = { ...DEFAULT_HEAT, ...(h ?? {}) };
    // Enhance anatomical localization: trapezius glows strongest posteriorly & at shoulder crest,
    // lumbar glows strongest posteriorly, gut glows strongest anteriorly.
    const c = merged.cervical * (0.72 + 0.35 * backFactor);
    const tr = merged.trapezius * (0.55 + 0.65 * Math.max(backFactor, shoulderFactor));
    const th = merged.thoracic;
    const lu = merged.lumbar * (0.45 + 0.8 * backFactor);
    const pe = merged.pelvis;
    const gu = merged.gut * (0.2 + 0.9 * frontFactor);
    const he = merged.head;
    const li = merged.limb;

    const sum = c + tr + th + lu + pe + gu + he + li || 1;
    const base = vIdx * 8;
    zoneWeights[base] = c / sum;
    zoneWeights[base + 1] = tr / sum;
    zoneWeights[base + 2] = th / sum;
    zoneWeights[base + 3] = lu / sum;
    zoneWeights[base + 4] = pe / sum;
    zoneWeights[base + 5] = gu / sum;
    zoneWeights[base + 6] = he / sum;
    zoneWeights[base + 7] = li / sum;
  };

  for (let i = 0; i < numRings; i++) {
    const s = slices[i];
    const sq = s.squareness ?? 2.15;
    const exp = 2 / sq;
    const oz = s.offsetZ ?? 0;
    const ox = s.offsetX ?? 0;
    const vCoord = i / Math.max(1, numRings - 1);

    for (let j = 0; j < ringVerts; j++) {
      const uCoord = j / radialSegments;
      const theta = uCoord * Math.PI * 2;
      // theta = 0 -> +Z (front/anterior), theta = PI/2 -> +X (right), theta = PI -> -Z (back/posterior)
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      const xRaw = Math.sign(sinT) * Math.pow(Math.abs(sinT), exp);
      const zRaw = Math.sign(cosT) * Math.pow(Math.abs(cosT), exp);

      const rz = cosT >= 0 ? s.rzFront : s.rzBack;
      let x = xRaw * s.rx + ox;
      let z = zRaw * rz + oz;

      // Anatomical spine groove at posterior midline (cosT -> -1)
      if (s.spineGroove && cosT < -0.5) {
        const g = Math.pow((-cosT - 0.5) / 0.5, 2.0);
        z += s.spineGroove * g;
      }

      // Subtle sternum/pectoral contour at anterior chest (cosT > 0.3)
      if (s.chestContour && cosT > 0.25) {
        const absSin = Math.abs(sinT);
        const pecLobe = Math.sin(Math.min(1, absSin * 1.45) * Math.PI);
        const sternumDip = Math.exp(-Math.pow(absSin / 0.16, 2)) * 0.45;
        z += s.chestContour * (pecLobe - sternumDip) * Math.pow(cosT, 1.3);
      }

      // Subtle anatomical face sculpt (nose bridge ridge + orbital socket hollows)
      if (s.faceSculpt && cosT > 0.35) {
        const absSin = Math.abs(sinT);
        const noseBridge = Math.exp(-Math.pow(absSin / 0.14, 2)) * 0.015 * s.faceSculpt;
        const eyeSocket =
          Math.exp(-Math.pow((absSin - 0.38) / 0.16, 2)) *
          (s.faceSculpt > 0.7 ? -0.008 : -0.002) *
          s.faceSculpt;
        z += (noseBridge + eyeSocket) * Math.pow(cosT, 1.6);
      }

      const vIdx = i * ringVerts + j;
      positions[vIdx * 3] = x;
      positions[vIdx * 3 + 1] = s.y;
      positions[vIdx * 3 + 2] = z;

      uvs[vIdx * 2] = uCoord;
      uvs[vIdx * 2 + 1] = vCoord;

      // Initial calm teal color
      colors[vIdx * 3] = STOP_CALM.r;
      colors[vIdx * 3 + 1] = STOP_CALM.g;
      colors[vIdx * 3 + 2] = STOP_CALM.b;

      const backFactor = Math.max(0, -cosT);
      const frontFactor = Math.max(0, cosT);
      const shoulderFactor = Math.abs(sinT);
      setVertexHeat(vIdx, s.heat, backFactor, frontFactor, shoulderFactor);
    }
  }

  const indices: number[] = [];
  for (let i = 0; i < numRings - 1; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * ringVerts + j;
      const b = a + 1;
      const c = (i + 1) * ringVerts + j;
      const d = c + 1;
      // Outward facing CCW winding
      indices.push(a, b, d);
      indices.push(a, d, c);
    }
  }

  if (closeCaps) {
    const bottomIdx = numRings * ringVerts;
    const topIdx = bottomIdx + 1;
    const s0 = slices[0];
    const sN = slices[numRings - 1];

    positions[bottomIdx * 3] = s0.offsetX ?? 0;
    positions[bottomIdx * 3 + 1] = s0.y - 0.004;
    positions[bottomIdx * 3 + 2] = s0.offsetZ ?? 0;
    colors[bottomIdx * 3] = STOP_CALM.r;
    colors[bottomIdx * 3 + 1] = STOP_CALM.g;
    colors[bottomIdx * 3 + 2] = STOP_CALM.b;
    setVertexHeat(bottomIdx, s0.heat, 0.3, 0.3, 0.3);

    positions[topIdx * 3] = sN.offsetX ?? 0;
    positions[topIdx * 3 + 1] = sN.y + 0.004;
    positions[topIdx * 3 + 2] = sN.offsetZ ?? 0;
    colors[topIdx * 3] = STOP_CALM.r;
    colors[topIdx * 3 + 1] = STOP_CALM.g;
    colors[topIdx * 3 + 2] = STOP_CALM.b;
    setVertexHeat(topIdx, sN.heat, 0.3, 0.3, 0.3);

    const lastRingStart = (numRings - 1) * ringVerts;
    for (let j = 0; j < radialSegments; j++) {
      indices.push(bottomIdx, j + 1, j);
      indices.push(topIdx, lastRingStart + j, lastRingStart + j + 1);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  return { geometry, zoneWeights, vertexCount };
}

/**
 * Updates per-vertex thermal heatmap colors in-place with zero allocations.
 */
export function updateHeatmapColors(data: SculptedGeometryData, loads: BioHeatLoads): void {
  const colorAttr = data.geometry.getAttribute('color') as THREE.BufferAttribute;
  const arr = colorAttr.array as Float32Array;
  const zw = data.zoneWeights;
  const count = data.vertexCount;

  const lCervical = loads.cervicalLoad;
  const lTrap = loads.trapeziusLoad;
  const lThoracic = Math.min(100, loads.trapeziusLoad * 0.45 + loads.lumbarLoad * 0.3 + loads.sympathetic * 0.25);
  const lLumbar = loads.lumbarLoad;
  const lPelvis = Math.min(100, loads.lumbarLoad * 0.55 + 10);
  const lGut = Math.min(100, loads.gutActivity);
  const lHead = Math.min(100, loads.sympathetic * 0.42 + loads.cervicalLoad * 0.25 + loads.drowsiness * 0.18);
  const lLimb = Math.min(100, 12 + loads.sympathetic * 0.14 + loads.trapeziusLoad * 0.12);

  for (let i = 0; i < count; i++) {
    const b = i * 8;
    const blendedLoad =
      zw[b] * lCervical +
      zw[b + 1] * lTrap +
      zw[b + 2] * lThoracic +
      zw[b + 3] * lLumbar +
      zw[b + 4] * lPelvis +
      zw[b + 5] * lGut +
      zw[b + 6] * lHead +
      zw[b + 7] * lLimb;

    writeBioThermalColor(blendedLoad, SCRATCH_COLOR);
    arr[i * 3] = SCRATCH_COLOR.r;
    arr[i * 3 + 1] = SCRATCH_COLOR.g;
    arr[i * 3 + 2] = SCRATCH_COLOR.b;
  }
  colorAttr.needsUpdate = true;
}

/**
 * Generates sculpted anatomical body parts in local joint space so every bone rotates cleanly.
 */
export function buildAnatomyMeshBank(isFemale: boolean) {
  const hipScale = isFemale ? 1.1 : 1.0;
  const shoulderScale = isFemale ? 0.89 : 1.04;
  const waistScale = isFemale ? 0.84 : 0.96;

  // Pelvis / Hips (local origin at PelvisRoot center)
  const pelvis = createSculptedLoftGeometry([
    { y: -0.105, rx: 0.148 * hipScale, rzFront: 0.095, rzBack: 0.118, squareness: 2.3, spineGroove: 0.012, heat: { pelvis: 0.85, lumbar: 0.15, limb: 0 } },
    { y: -0.055, rx: 0.165 * hipScale, rzFront: 0.102, rzBack: 0.126, squareness: 2.35, spineGroove: 0.016, heat: { pelvis: 0.8, lumbar: 0.2, limb: 0 } },
    { y: 0.0, rx: 0.162 * hipScale, rzFront: 0.104, rzBack: 0.114, offsetZ: 0.002, squareness: 2.4, spineGroove: 0.014, heat: { pelvis: 0.65, lumbar: 0.35, limb: 0 } },
    { y: 0.065, rx: 0.148 * hipScale, rzFront: 0.102, rzBack: 0.104, offsetZ: 0.006, squareness: 2.3, spineGroove: 0.014, heat: { lumbar: 0.72, gut: 0.28, limb: 0 } },
  ], 32);

  // Lower Lumbar / Abdomen (local origin at LumbarL5L3)
  const lumbar = createSculptedLoftGeometry([
    { y: -0.015, rx: 0.144 * hipScale, rzFront: 0.098, rzBack: 0.098, squareness: 2.3, spineGroove: 0.015, heat: { lumbar: 0.75, gut: 0.25, limb: 0 } },
    { y: 0.055, rx: 0.128 * waistScale, rzFront: 0.094, rzBack: 0.090, offsetZ: 0.004, squareness: 2.2, spineGroove: 0.017, heat: { lumbar: 0.72, gut: 0.35, limb: 0 } },
    { y: 0.135, rx: 0.132 * waistScale, rzFront: 0.098, rzBack: 0.094, offsetZ: 0.002, squareness: 2.25, spineGroove: 0.016, heat: { lumbar: 0.6, gut: 0.45, thoracic: 0.1, limb: 0 } },
  ], 32);

  // Ribcage / Lower-Mid Thorax (local origin at ThoracicLower)
  const thorax = createSculptedLoftGeometry([
    { y: -0.02, rx: 0.133 * waistScale, rzFront: 0.099, rzBack: 0.096, squareness: 2.25, spineGroove: 0.015, heat: { thoracic: 0.35, lumbar: 0.35, gut: 0.3, limb: 0 } },
    { y: 0.06, rx: 0.154 * shoulderScale, rzFront: 0.109, rzBack: 0.106, offsetZ: 0.002, squareness: 2.35, spineGroove: 0.016, chestContour: isFemale ? 0.018 : 0.008, heat: { thoracic: 0.7, gut: 0.18, trapezius: 0.12, limb: 0 } },
    { y: 0.145, rx: 0.172 * shoulderScale, rzFront: 0.118, rzBack: 0.112, offsetZ: 0.003, squareness: 2.45, spineGroove: 0.015, chestContour: isFemale ? 0.024 : 0.014, heat: { thoracic: 0.6, trapezius: 0.4, limb: 0 } },
    { y: 0.225, rx: 0.180 * shoulderScale, rzFront: 0.108, rzBack: 0.106, offsetZ: -0.002, squareness: 2.55, spineGroove: 0.014, chestContour: 0.01, heat: { trapezius: 0.72, thoracic: 0.2, cervical: 0.08, limb: 0 } },
    { y: 0.275, rx: 0.142 * shoulderScale, rzFront: 0.082, rzBack: 0.086, offsetZ: -0.005, squareness: 2.25, spineGroove: 0.012, heat: { trapezius: 0.78, cervical: 0.22, limb: 0 } },
    { y: 0.305, rx: 0.082, rzFront: 0.062, rzBack: 0.068, offsetZ: -0.004, squareness: 2.0, spineGroove: 0.008, heat: { cervical: 0.52, trapezius: 0.48, limb: 0 } },
  ], 40);

  // Neck column (local origin at CervicalLower base)
  const neck = createSculptedLoftGeometry([
    { y: -0.012, rx: 0.064, rzFront: 0.056, rzBack: 0.062, squareness: 2.05, heat: { cervical: 0.78, trapezius: 0.22, limb: 0 } },
    { y: 0.042, rx: 0.054, rzFront: 0.052, rzBack: 0.054, offsetZ: 0.004, squareness: 2.0, heat: { cervical: 0.92, trapezius: 0.08, limb: 0 } },
    { y: 0.095, rx: 0.052, rzFront: 0.052, rzBack: 0.056, offsetZ: 0.006, squareness: 2.0, heat: { cervical: 0.96, head: 0.04, limb: 0 } },
    { y: 0.128, rx: 0.054, rzFront: 0.054, rzBack: 0.058, offsetZ: 0.008, squareness: 2.0, heat: { cervical: 0.85, head: 0.15, limb: 0 } },
  ], 28);

  // Sculpted Cranium, Jawline, Orbital Recess & Nose Bridge (local origin at HeadNode)
  const head = createSculptedLoftGeometry([
    { y: -0.012, rx: 0.034, rzFront: 0.058, rzBack: 0.030, offsetZ: 0.039, squareness: 2.05, heat: { head: 0.75, cervical: 0.25, limb: 0 } }, // chin
    { y: 0.024, rx: 0.056, rzFront: 0.082, rzBack: 0.056, offsetZ: 0.026, squareness: 2.1, faceSculpt: 0.35, heat: { head: 0.85, cervical: 0.15, limb: 0 } }, // mandible/lips
    { y: 0.068, rx: 0.072, rzFront: 0.092, rzBack: 0.086, offsetZ: 0.014, squareness: 2.08, faceSculpt: 0.65, heat: { head: 1, limb: 0 } }, // cheekbones/nose tip
    { y: 0.104, rx: 0.078, rzFront: 0.091, rzBack: 0.095, offsetZ: 0.008, squareness: 2.05, faceSculpt: 0.95, heat: { head: 1, limb: 0 } }, // orbital sockets & bridge
    { y: 0.136, rx: 0.079, rzFront: 0.093, rzBack: 0.098, offsetZ: 0.005, squareness: 2.02, faceSculpt: 0.2, heat: { head: 1, limb: 0 } }, // brow/forehead
    { y: 0.178, rx: 0.072, rzFront: 0.083, rzBack: 0.089, offsetZ: 0.002, squareness: 2.0, heat: { head: 1, limb: 0 } }, // upper cranium
    { y: 0.214, rx: 0.043, rzFront: 0.047, rzBack: 0.051, offsetZ: 0.000, squareness: 2.0, heat: { head: 1, limb: 0 } }, // crown
  ], 36);

  // Upper Arm (origin at shoulder joint, hangs along -Y)
  const upperArm = createSculptedLoftGeometry([
    { y: -0.295, rx: 0.036, rzFront: 0.036, rzBack: 0.038, heat: { limb: 1 } }, // elbow
    { y: -0.215, rx: 0.043, rzFront: 0.045, rzBack: 0.046, heat: { limb: 1 } }, // distal biceps/triceps
    { y: -0.115, rx: 0.048, rzFront: 0.050, rzBack: 0.052, heat: { limb: 0.85, trapezius: 0.15 } }, // mid arm
    { y: -0.025, rx: 0.052, rzFront: 0.052, rzBack: 0.055, heat: { trapezius: 0.45, limb: 0.55 } }, // deltoid
    { y: 0.032, rx: 0.038, rzFront: 0.040, rzBack: 0.042, heat: { trapezius: 0.65, limb: 0.35 } }, // acromion cap
  ], 20);

  // Forearm (origin at elbow joint, along -Y)
  const forearm = createSculptedLoftGeometry([
    { y: -0.25, rx: 0.026, rzFront: 0.022, rzBack: 0.022, heat: { limb: 1 } }, // wrist
    { y: -0.16, rx: 0.031, rzFront: 0.030, rzBack: 0.030, heat: { limb: 1 } },
    { y: -0.06, rx: 0.039, rzFront: 0.037, rzBack: 0.038, heat: { limb: 1 } },
    { y: 0.0, rx: 0.036, rzFront: 0.035, rzBack: 0.036, heat: { limb: 1 } },
  ], 18);

  // Hand (sculpted mitten silhouette)
  const hand = createSculptedLoftGeometry([
    { y: -0.15, rx: 0.024, rzFront: 0.011, rzBack: 0.011, heat: { limb: 1 } },
    { y: -0.08, rx: 0.038, rzFront: 0.015, rzBack: 0.015, squareness: 2.4, heat: { limb: 1 } },
    { y: -0.01, rx: 0.028, rzFront: 0.018, rzBack: 0.018, heat: { limb: 1 } },
  ], 16);

  // Thigh (origin at hip joint, along -Y)
  const thigh = createSculptedLoftGeometry([
    { y: -0.43, rx: 0.056, rzFront: 0.058, rzBack: 0.056, heat: { limb: 1 } }, // knee
    { y: -0.32, rx: 0.068, rzFront: 0.072, rzBack: 0.068, heat: { limb: 1 } },
    { y: -0.16, rx: 0.082 * hipScale, rzFront: 0.086, rzBack: 0.088, heat: { limb: 0.85, pelvis: 0.15 } },
    { y: -0.02, rx: 0.086 * hipScale, rzFront: 0.086, rzBack: 0.092, heat: { pelvis: 0.45, limb: 0.55 } },
    { y: 0.04, rx: 0.064 * hipScale, rzFront: 0.066, rzBack: 0.070, heat: { pelvis: 0.65, limb: 0.35 } },
  ], 22);

  // Lower leg / Calf (origin at knee joint, along -Y)
  const calf = createSculptedLoftGeometry([
    { y: -0.42, rx: 0.036, rzFront: 0.038, rzBack: 0.036, heat: { limb: 1 } }, // ankle
    { y: -0.29, rx: 0.045, rzFront: 0.045, rzBack: 0.048, heat: { limb: 1 } },
    { y: -0.14, rx: 0.058, rzFront: 0.052, rzBack: 0.066, offsetZ: -0.005, heat: { limb: 1 } }, // gastrocnemius
    { y: -0.02, rx: 0.053, rzFront: 0.052, rzBack: 0.054, heat: { limb: 1 } },
  ], 20);

  // Foot (along +Z)
  const foot = createSculptedLoftGeometry([
    { y: -0.035, rx: 0.042, rzFront: 0.135, rzBack: 0.055, offsetZ: 0.042, squareness: 2.35, heat: { limb: 1 } },
    { y: 0.0, rx: 0.040, rzFront: 0.115, rzBack: 0.048, offsetZ: 0.036, squareness: 2.2, heat: { limb: 1 } },
    { y: 0.032, rx: 0.035, rzFront: 0.055, rzBack: 0.038, offsetZ: 0.005, heat: { limb: 1 } },
  ], 18);

  return {
    pelvis,
    lumbar,
    thorax,
    neck,
    head,
    upperArm,
    forearm,
    hand,
    thigh,
    calf,
    foot,
  };
}

export type AnatomyMeshBank = ReturnType<typeof buildAnatomyMeshBank>;

export function disposeAnatomyMeshBank(bank: AnatomyMeshBank) {
  Object.values(bank).forEach((entry) => entry.geometry.dispose());
}
