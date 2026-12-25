import * as THREE from 'three';

export interface ProceduralTissueTextures {
  serosaBumpMap: THREE.CanvasTexture;
  muscleFiberMap: THREE.CanvasTexture;
}

let cachedTextures: ProceduralTissueTextures | null = null;

/**
 * Generates seamless procedural offscreen canvas bump textures once (zero network fetches).
 * - serosaBumpMap: subtle lobular tissue + micro-capillary veins for wet visceral organs
 * - muscleFiberMap: fine striated fibers for heart, trapezius & SCM
 */
export function getProceduralTissueTextures(): ProceduralTissueTextures {
  if (cachedTextures) return cachedTextures;
  if (typeof document === 'undefined') {
    const empty = new THREE.CanvasTexture(
      { width: 2, height: 2 } as unknown as HTMLCanvasElement,
    );
    cachedTextures = { serosaBumpMap: empty, muscleFiberMap: empty };
    return cachedTextures;
  }

  // 1. Serosa micro-bump & capillary texture
  const sCanvas = document.createElement('canvas');
  sCanvas.width = 256;
  sCanvas.height = 256;
  const sCtx = sCanvas.getContext('2d')!;
  sCtx.fillStyle = '#808080';
  sCtx.fillRect(0, 0, 256, 256);

  // Lobular soft mottling
  for (let i = 0; i < 240; i++) {
    const x = (i * 97) % 256;
    const y = (i * 53 + Math.floor(i / 6) * 29) % 256;
    const r = 8 + (i % 18);
    const g = sCtx.createRadialGradient(x, y, 0, x, y, r);
    const lum = i % 2 === 0 ? 158 : 102;
    g.addColorStop(0, `rgba(${lum},${lum},${lum},0.28)`);
    g.addColorStop(1, 'rgba(128,128,128,0)');
    sCtx.fillStyle = g;
    sCtx.beginPath();
    sCtx.arc(x, y, r, 0, Math.PI * 2);
    sCtx.fill();
  }

  // Fine branching capillaries
  sCtx.strokeStyle = 'rgba(210,210,210,0.22)';
  for (let v = 0; v < 26; v++) {
    let x = (v * 37) % 256;
    let y = (v * 61) % 256;
    sCtx.lineWidth = v % 3 === 0 ? 1.4 : 0.8;
    sCtx.beginPath();
    sCtx.moveTo(x, y);
    for (let s = 0; s < 7; s++) {
      x += Math.sin(v * 1.7 + s * 1.3) * 14 + 6;
      y += Math.cos(v * 2.1 + s * 0.9) * 12 + 4;
      sCtx.lineTo(x, y);
    }
    sCtx.stroke();
  }

  const serosaBumpMap = new THREE.CanvasTexture(sCanvas);
  serosaBumpMap.wrapS = THREE.RepeatWrapping;
  serosaBumpMap.wrapT = THREE.RepeatWrapping;
  serosaBumpMap.repeat.set(2, 2);

  // 2. Striated muscle fiber map
  const mCanvas = document.createElement('canvas');
  mCanvas.width = 256;
  mCanvas.height = 256;
  const mCtx = mCanvas.getContext('2d')!;
  mCtx.fillStyle = '#808080';
  mCtx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y += 3) {
    const shade = 108 + Math.sin(y * 0.45) * 32 + Math.cos(y * 1.2) * 16;
    mCtx.strokeStyle = `rgba(${shade},${shade},${shade},0.42)`;
    mCtx.lineWidth = 1.6;
    mCtx.beginPath();
    mCtx.moveTo(0, y);
    for (let x = 0; x <= 256; x += 32) {
      mCtx.lineTo(x, y + Math.sin(x * 0.05 + y * 0.08) * 1.8);
    }
    mCtx.stroke();
  }

  const muscleFiberMap = new THREE.CanvasTexture(mCanvas);
  muscleFiberMap.wrapS = THREE.RepeatWrapping;
  muscleFiberMap.wrapT = THREE.RepeatWrapping;
  muscleFiberMap.repeat.set(2, 3);

  cachedTextures = { serosaBumpMap, muscleFiberMap };
  return cachedTextures;
}

/**
 * Medical-atlas Fresnel rim ShaderMaterial:
 * Clear glass center reveals internal organs effortlessly while silhouette rims remain crisp.
 * Supports smooth facial/neck thermal flush (alcohol / capsaicin / elevated TEF).
 */
export function createFresnelSkinMaterial(options?: {
  baseColor?: string;
  rimColor?: string;
  flushColor?: string;
  centerOpacity?: number;
  rimStrength?: number;
}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    uniforms: {
      uBaseColor: { value: new THREE.Color(options?.baseColor ?? '#284558') },
      uRimColor: { value: new THREE.Color(options?.rimColor ?? '#72c2d9') },
      uFlushColor: { value: new THREE.Color(options?.flushColor ?? '#e9564e') },
      uFlushAmount: { value: 0.0 },
      uCenterOpacity: { value: options?.centerOpacity ?? 0.045 },
      uRimStrength: { value: options?.rimStrength ?? 0.82 },
      // Physiological skin channels, all 0 at rest in a warm, well-oxygenated subject.
      uCyanosis: { value: 0.0 },
      uPerfusion: { value: 0.0 },
      uSheen: { value: 0.0 },
      uPulse: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalWorld;
      varying vec3 vViewDirWorld;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        vViewDirWorld = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uBaseColor;
      uniform vec3 uRimColor;
      uniform vec3 uFlushColor;
      uniform float uFlushAmount;
      uniform float uCenterOpacity;
      uniform float uRimStrength;
      uniform float uCyanosis;
      uniform float uPerfusion;
      uniform float uSheen;
      uniform float uPulse;

      varying vec3 vNormalWorld;
      varying vec3 vViewDirWorld;

      const vec3 CYANOTIC = vec3(0.30, 0.38, 0.78);
      const vec3 PALLOR = vec3(0.62, 0.66, 0.72);

      void main() {
        float ndv = abs(dot(normalize(vNormalWorld), normalize(vViewDirWorld)));
        float fresnel = pow(clamp(1.0 - ndv, 0.0, 1.0), 2.15);

        vec3 baseCol = mix(uBaseColor, uFlushColor, uFlushAmount * 0.45);
        vec3 rimCol = mix(uRimColor, uFlushColor, uFlushAmount * 0.72);

        // Cutaneous perfusion: warm and red when the skin vessels are open, drained towards
        // a cool grey when they shut down. Desaturated haemoglobin tints the whole surface.
        vec3 warm = mix(rimCol, uFlushColor, 0.35);
        rimCol = mix(mix(rimCol, PALLOR, max(0.0, -uPerfusion)), warm, max(0.0, uPerfusion));
        baseCol = mix(baseCol, CYANOTIC, uCyanosis * 0.55);
        rimCol = mix(rimCol, CYANOTIC, uCyanosis * 0.75);

        vec3 finalColor = mix(baseCol, rimCol, fresnel);
        // A film of sweat reads as a sharper, brighter rim highlight.
        finalColor += vec3(uSheen * pow(fresnel, 3.0) * 0.55);
        // Each systole brings a brief flush of volume to the surface.
        finalColor *= 1.0 + uPulse * fresnel * 0.16;

        float alpha = clamp(
          uCenterOpacity
            + fresnel * uRimStrength
            + uFlushAmount * 0.14 * fresnel
            + uSheen * 0.08 * fresnel
            + uPulse * 0.05 * fresnel,
          0.0,
          0.94
        );
        gl_FragColor = vec4(finalColor, alpha);
      }
    `,
  });
}

/**
 * Animated directional blood-flow ShaderMaterial along TubeGeometry UV.x.
 */
export function createBloodFlowMaterial(baseHex: string, pulseHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    uniforms: {
      uBaseColor: { value: new THREE.Color(baseHex) },
      uPulseColor: { value: new THREE.Color(pulseHex) },
      uTime: { value: 0 },
      uSpeed: { value: 4.0 },
      uIntensity: { value: 0.65 },
      uOpacity: { value: 0.92 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalWorld;
      varying vec3 vViewDirWorld;
      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        vViewDirWorld = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uBaseColor;
      uniform vec3 uPulseColor;
      uniform float uTime;
      uniform float uSpeed;
      uniform float uIntensity;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalWorld;
      varying vec3 vViewDirWorld;

      void main() {
        float wave = 0.5 + 0.5 * sin(vUv.x * 24.0 - uTime * uSpeed);
        float sharpPulse = pow(wave, 3.0) * uIntensity;
        float rim = pow(1.0 - abs(dot(normalize(vNormalWorld), normalize(vViewDirWorld))), 1.6);
        vec3 col = mix(uBaseColor, uPulseColor, clamp(sharpPulse * 0.95 + rim * 0.25, 0.0, 1.0));
        gl_FragColor = vec4(col, uOpacity);
      }
    `,
  });
}

export interface PeristalticTubeData {
  geometry: THREE.BufferGeometry;
  tubularSegments: number;
  radialSegments: number;
  ringCenters: Float32Array;
  baseOffsets: Float32Array; // vertex - ringCenter at rest
  vertexU: Float32Array;
  vertexCount: number;
}

/**
 * Builds a TubeGeometry with variable anatomical radius along curve `u`
 * plus pre-allocated arrays enabling zero-GC real-time vertex peristalsis & haustra deformation.
 */
export function createPeristalticTubeData(
  curve: THREE.CatmullRomCurve3,
  tubularSegments: number,
  radialSegments: number,
  baseRadiusFn: (u: number) => number,
): PeristalticTubeData {
  const frames = curve.computeFrenetFrames(tubularSegments, false);
  const ringVerts = radialSegments + 1;
  const numRings = tubularSegments + 1;
  const vertexCount = numRings * ringVerts;

  const positions = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const ringCenters = new Float32Array(numRings * 3);
  const baseOffsets = new Float32Array(vertexCount * 3);
  const vertexU = new Float32Array(vertexCount);

  const P = new THREE.Vector3();
  const N = new THREE.Vector3();
  const B = new THREE.Vector3();

  for (let i = 0; i <= tubularSegments; i++) {
    const u = i / tubularSegments;
    curve.getPointAt(u, P);
    N.copy(frames.normals[i]);
    B.copy(frames.binormals[i]);
    const r = baseRadiusFn(u);

    ringCenters[i * 3] = P.x;
    ringCenters[i * 3 + 1] = P.y;
    ringCenters[i * 3 + 2] = P.z;

    for (let j = 0; j <= radialSegments; j++) {
      const v = j / radialSegments;
      const theta = v * Math.PI * 2;
      const sin = Math.sin(theta);
      const cos = -Math.cos(theta);

      const ox = r * (cos * N.x + sin * B.x);
      const oy = r * (cos * N.y + sin * B.y);
      const oz = r * (cos * N.z + sin * B.z);

      const idx = i * ringVerts + j;
      baseOffsets[idx * 3] = ox;
      baseOffsets[idx * 3 + 1] = oy;
      baseOffsets[idx * 3 + 2] = oz;

      positions[idx * 3] = P.x + ox;
      positions[idx * 3 + 1] = P.y + oy;
      positions[idx * 3 + 2] = P.z + oz;

      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;
      vertexU[idx] = u;
    }
  }

  const indices: number[] = [];
  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * ringVerts + j;
      const b = (i + 1) * ringVerts + j;
      const c = (i + 1) * ringVerts + (j + 1);
      const d = i * ringVerts + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  return {
    geometry,
    tubularSegments,
    radialSegments,
    ringCenters,
    baseOffsets,
    vertexU,
    vertexCount,
  };
}

/**
 * Updates tube mesh vertices in-place to create authentic peristaltic constriction waves
 * and optional haustral pouches (for large intestine / colon). Zero allocations per frame.
 */
export function updatePeristalticTube(
  data: PeristalticTubeData,
  phase: number,
  waveAmp: number,
  waveFreq: number,
  haustraAmp = 0,
  inflation = 1.0,
): void {
  const posAttr = data.geometry.getAttribute('position') as THREE.BufferAttribute;
  const pos = posAttr.array as Float32Array;
  const rc = data.ringCenters;
  const off = data.baseOffsets;
  const ringVerts = data.radialSegments + 1;
  const numRings = data.tubularSegments + 1;
  const twoPi = Math.PI * 2;

  for (let i = 0; i < numRings; i++) {
    const u = i / data.tubularSegments;
    const wave = Math.sin((u * waveFreq - phase) * twoPi);
    const haustra = haustraAmp > 0 ? Math.sin(u * 16.0 * twoPi) * haustraAmp : 0;
    // Taper ends smoothly so junctions stay neat
    const edgeMask = Math.sin(Math.min(1, Math.max(0, u)) * Math.PI);
    const radialScale = inflation * (1 + (wave * waveAmp + haustra) * (0.35 + 0.65 * edgeMask));

    const cx = rc[i * 3];
    const cy = rc[i * 3 + 1];
    const cz = rc[i * 3 + 2];

    for (let j = 0; j < ringVerts; j++) {
      const idx = i * ringVerts + j;
      const b3 = idx * 3;
      pos[b3] = cx + off[b3] * radialScale;
      pos[b3 + 1] = cy + off[b3 + 1] * radialScale;
      pos[b3 + 2] = cz + off[b3 + 2] * radialScale;
    }
  }

  posAttr.needsUpdate = true;
  data.geometry.computeVertexNormals();
}
