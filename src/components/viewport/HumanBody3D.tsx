import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Environment, Lightformer, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import {
  buildAnatomyMeshBank,
  disposeAnatomyMeshBank,
  getBioThermalHex,
  updateHeatmapColors,
  writeBioThermalColor,
  type BioHeatLoads,
} from '../../lib/anatomyGeometry';
import { createFresnelSkinMaterial } from '../../lib/organShaders';
import { LowerVisceralOrgans, UpperVisceralOrgans } from './VisceralOrgans3D';
import type {
  BioStepState,
  BodyLayerMode,
  BodyPostureMode,
  CalibrationResult,
  CameraPreset,
  InspectableOrganId,
  UserProfile,
} from '../../types/simulator';

interface HumanBody3DProps {
  profile: UserProfile;
  calibration: CalibrationResult;
  step: BioStepState;
  cameraPreset: CameraPreset;
  layerMode: BodyLayerMode;
  postureMode: BodyPostureMode;
  isLiveOverride: boolean;
  selectedOrgan: InspectableOrganId | null;
  onSelectOrgan: (id: InspectableOrganId | null) => void;
  onCameraPresetChange: (p: CameraPreset) => void;
  onLayerModeChange: (m: BodyLayerMode) => void;
  onPostureModeChange: (p: BodyPostureMode) => void;
}

const ORGAN_LABELS: Record<InspectableOrganId, string> = {
  heart: '심장',
  lungs: '폐 · 횡격막',
  stomach: '위 · 식도(GERD)',
  liver: '간',
  gallbladder: '담낭',
  pancreas: '췌장',
  small_intestine: '소장',
  colon: '대장',
  kidneys: '신장',
  bladder: '방광',
  brain: '뇌 · 각성',
  vessels: '혈관 · 혈압',
  skin: '피부 · 체온조절',
  cervical_spine: '경추 · 승모근',
  lumbar_spine: '요추 추간판',
};

const STAGE_LABELS: Record<string, string> = {
  idle: '공복 안정',
  esophagus: '식도 통과 중',
  stomach: '위 연동 분쇄 중',
  small_intestine: '소장 흡수·연동 중',
  colon: '대장 연동 이동 중',
};

const CAMERA_PRESETS: Record<
  CameraPreset,
  { pos: [number, number, number]; target: [number, number, number]; label: string }
> = {
  organsFront: { pos: [0.16, 1.0, 2.08], target: [0, 0.88, 0.04], label: '정면 장기' },
  side: { pos: [2.5, 1.05, 0.2], target: [0, 0.86, 0.06], label: '측면 척추' },
  threeQuarter: { pos: [2.25, 1.36, 2.65], target: [0, 0.84, 0.08], label: '3/4 입체' },
  back: { pos: [0.3, 1.24, -2.5], target: [0, 0.88, 0.0], label: '후면' },
};

function getCameraPose(preset: CameraPreset, postureMode: BodyPostureMode) {
  if (postureMode === 'standing') {
    if (preset === 'organsFront') {
      return {
        pos: [0.12, 1.38, 2.32] as [number, number, number],
        target: [0, 1.24, 0.04] as [number, number, number],
      };
    }
    if (preset === 'side') {
      return {
        pos: [2.55, 1.36, 0.2] as [number, number, number],
        target: [0, 1.24, 0.04] as [number, number, number],
      };
    }
    if (preset === 'back') {
      return {
        pos: [0.3, 1.42, -2.5] as [number, number, number],
        target: [0, 1.22, 0] as [number, number, number],
      };
    }
    return {
      pos: [2.25, 1.54, 2.8] as [number, number, number],
      target: [0, 1.1, 0.04] as [number, number, number],
    };
  }
  return CAMERA_PRESETS[preset];
}

function getOrganFocusPose(
  organ: InspectableOrganId,
  postureMode: BodyPostureMode,
): { pos: [number, number, number]; target: [number, number, number] } {
  const baseY = postureMode === 'standing' ? 1.12 : 0.72;
  switch (organ) {
    case 'heart':
      return { pos: [0.22, baseY + 0.24, 0.96], target: [0.03, baseY + 0.2, 0.03] };
    case 'lungs':
      return { pos: [0.05, baseY + 0.25, 1.18], target: [0.0, baseY + 0.2, 0.01] };
    case 'stomach':
      return { pos: [0.18, baseY + 0.14, 0.95], target: [0.04, baseY + 0.08, 0.04] };
    case 'liver':
      return { pos: [-0.26, baseY + 0.15, 0.92], target: [-0.04, baseY + 0.09, 0.03] };
    case 'gallbladder':
      return { pos: [-0.2, baseY + 0.1, 0.86], target: [-0.04, baseY + 0.05, 0.05] };
    case 'pancreas':
      return { pos: [0.08, baseY + 0.1, 0.92], target: [0.01, baseY + 0.04, 0.01] };
    case 'small_intestine':
      return { pos: [0.12, baseY - 0.02, 0.96], target: [0.0, baseY - 0.06, 0.04] };
    case 'colon':
      return { pos: [0.04, baseY - 0.02, 1.08], target: [0.0, baseY - 0.06, 0.03] };
    case 'kidneys':
      return { pos: [0.18, baseY + 0.02, -1.04], target: [0.0, baseY - 0.02, -0.02] };
    case 'bladder':
      return { pos: [0.1, baseY - 0.2, 0.9], target: [0.0, baseY - 0.24, 0.03] };
    case 'brain':
      return { pos: [0.52, baseY + 0.62, 0.78], target: [0.0, baseY + 0.56, 0.0] };
    case 'vessels':
      return { pos: [0.3, baseY + 0.2, 1.3], target: [0.0, baseY + 0.12, 0.0] };
    case 'skin':
      return { pos: [0.0, baseY + 0.16, 1.9], target: [0.0, baseY + 0.1, 0.0] };
    case 'cervical_spine':
      return { pos: [1.05, baseY + 0.42, 0.18], target: [0.0, baseY + 0.36, 0.01] };
    case 'lumbar_spine':
      return { pos: [1.0, baseY - 0.08, 0.2], target: [0.0, baseY - 0.12, -0.02] };
  }
}

const DEG = Math.PI / 180;

const clamp = (v: number, lo: number, hi: number): number =>
  v < lo ? lo : v > hi ? hi : v;

function VertebraCluster({
  count,
  stepY,
  width,
  depth,
  load,
  startZ = -0.062,
  labelType,
  opacity,
}: {
  count: number;
  stepY: number;
  width: number;
  depth: number;
  load: number;
  startZ?: number;
  labelType: 'cervical' | 'thoracic' | 'lumbar';
  opacity: number;
}) {
  const boneMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const discColor = labelType === 'cervical' ? '#67bfd1' : '#538699';
  const scratch = useMemo(() => new THREE.Color(), []);

  useFrame(() => {
    if (!boneMatRef.current) return;
    writeBioThermalColor(load, scratch);
    boneMatRef.current.color.set('#dce5ef').lerp(scratch, 0.58 + (load / 100) * 0.28);
    boneMatRef.current.emissive.copy(scratch);
    boneMatRef.current.emissiveIntensity = 0.08 + Math.pow(load / 100, 1.6) * 0.65;
  });

  return (
    <group>
      {Array.from({ length: count }).map((_, idx) => {
        const y = idx * stepY;
        const sizeScale =
          labelType === 'cervical'
            ? 1 - idx * 0.04
            : labelType === 'lumbar'
              ? 1.08 - idx * 0.04
              : 1.0 - idx * 0.025;
        return (
          <group key={idx} position={[0, y, startZ]}>
            <mesh>
              <cylinderGeometry
                args={[width * sizeScale, width * sizeScale * 1.04, stepY * 0.64, 12]}
              />
              <meshStandardMaterial
                ref={idx === 0 ? boneMatRef : undefined}
                color="#dbe4ee"
                emissive="#2b8396"
                emissiveIntensity={0.14}
                roughness={0.35}
                metalness={0.15}
                transparent
                opacity={opacity}
              />
            </mesh>
            {idx < count - 1 && (
              <mesh position={[0, stepY * 0.48, 0]}>
                <cylinderGeometry
                  args={[width * sizeScale * 0.96, width * sizeScale * 0.96, stepY * 0.24, 10]}
                />
                <meshStandardMaterial
                  color={discColor}
                  roughness={0.5}
                  transparent
                  opacity={Math.min(1, opacity * 0.92)}
                />
              </mesh>
            )}
            <mesh position={[0, -stepY * 0.08, -depth * sizeScale]} rotation={[-0.38, 0, 0]}>
              <boxGeometry args={[width * 0.34, stepY * 0.56, depth * 1.35]} />
              <meshStandardMaterial
                color={getBioThermalHex(load)}
                emissive={getBioThermalHex(load)}
                emissiveIntensity={0.1 + (load / 100) * 0.5}
                roughness={0.4}
                transparent
                opacity={opacity}
              />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

function AnatomicalRig({
  profile,
  calibration,
  step,
  layerMode,
  postureMode,
  selectedOrgan,
  onSelectOrgan,
  onHoverOrgan,
}: {
  profile: UserProfile;
  calibration: CalibrationResult;
  step: BioStepState;
  layerMode: BodyLayerMode;
  postureMode: BodyPostureMode;
  selectedOrgan: InspectableOrganId | null;
  onSelectOrgan: (id: InspectableOrganId) => void;
  onHoverOrgan: (id: InspectableOrganId | null) => void;
}) {
  const isFemale = profile.sex === 'female';
  const bank = useMemo(() => buildAnatomyMeshBank(isFemale), [isFemale]);
  const fresnelBodyMat = useMemo(
    () =>
      createFresnelSkinMaterial({
        baseColor: '#1f3646',
        rimColor: '#76c7de',
        centerOpacity: 0.045,
        rimStrength: 0.85,
      }),
    [],
  );
  const fresnelHeadMat = useMemo(
    () =>
      createFresnelSkinMaterial({
        baseColor: '#253f52',
        rimColor: '#88cfe3',
        flushColor: '#ef5350',
        centerOpacity: 0.08,
        rimStrength: 0.88,
      }),
    [],
  );

  useEffect(() => {
    return () => {
      disposeAnatomyMeshBank(bank);
      fresnelBodyMat.dispose();
      fresnelHeadMat.dispose();
    };
  }, [bank, fresnelBodyMat, fresnelHeadMat]);

  const rootRef = useRef<THREE.Group>(null);
  const pelvisRef = useRef<THREE.Group>(null);
  const lumbarLowRef = useRef<THREE.Group>(null);
  const lumbarHighRef = useRef<THREE.Group>(null);
  const thoracicLowRef = useRef<THREE.Group>(null);
  const thoracicMidRef = useRef<THREE.Group>(null);
  const thoracicHighRef = useRef<THREE.Group>(null);
  const cervicalLowRef = useRef<THREE.Group>(null);
  const cervicalHighRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const ribCageRef = useRef<THREE.Group>(null);

  const lClavicleRef = useRef<THREE.Group>(null);
  const rClavicleRef = useRef<THREE.Group>(null);
  const lUpperArmRef = useRef<THREE.Group>(null);
  const rUpperArmRef = useRef<THREE.Group>(null);
  const lForearmRef = useRef<THREE.Group>(null);
  const rForearmRef = useRef<THREE.Group>(null);

  const lHipRef = useRef<THREE.Group>(null);
  const rHipRef = useRef<THREE.Group>(null);
  const lKneeRef = useRef<THREE.Group>(null);
  const rKneeRef = useRef<THREE.Group>(null);

  const headForceGroupRef = useRef<THREE.Group>(null);
  const headForceShaftRef = useRef<THREE.Mesh>(null);
  const headForceConeRef = useRef<THREE.Mesh>(null);
  const trapBandMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const lumbarMeshRef = useRef<THREE.Mesh>(null);

  const heightScale = Math.max(0.82, Math.min(1.22, profile.heightCm / 172));
  const bmi = calibration.bmi;
  const girthScale = Math.max(0.82, Math.min(1.38, 1 + (bmi - 22.2) * 0.032));
  const limbGirth = Math.max(0.86, Math.min(1.26, 1 + (bmi - 22.2) * 0.022));
  const shoulderX = isFemale ? 0.174 : 0.194;
  const hipX = isFemale ? 0.104 : 0.094;

  const useFresnel = layerMode === 'organs' || layerMode === 'xray';
  const shellOpacity = layerMode === 'surface' ? 0.96 : 0.44;
  const shellDepthWrite = layerMode === 'surface';
  const skeletonOpacity =
    layerMode === 'surface'
      ? 0.16
      : layerMode === 'organs'
        ? 0.25
        : layerMode === 'dual'
          ? 0.85
          : 1.0;
  const organOpacity =
    layerMode === 'organs'
      ? 0.96
      : layerMode === 'dual'
        ? 0.72
        : layerMode === 'xray'
          ? 0.35
          : 0.0;

  const trapScratchColor = useMemo(() => new THREE.Color(), []);
  const heatScratch = useMemo<BioHeatLoads>(
    () => ({
      cervicalLoad: 0,
      trapeziusLoad: 0,
      lumbarLoad: 0,
      sympathetic: 0,
      gutActivity: 0,
      drowsiness: 0,
    }),
    [],
  );

  const smoothRef = useRef({
    neck: step.effectiveNeckAngleDeg,
    slouch: step.effectiveSlouchFactor,
    symp: step.sympathetic,
    cerv: step.cervicalLoad,
    trap: step.trapeziusLoad,
    lumb: step.lumbarLoad,
    headW: step.effectiveHeadWeightKg,
    pelvic: step.pelvicTiltDeg,
    move: step.movementPulse,
    bloat: step.organs.abdominalBloatingPct,
    flush: step.organs.facialFlushPct,
    breathPhase: 0,
    nodPhase: 0,
    cardiacPhase: 0,
    tidal: step.vitals.resp.tidalVolumeMl,
    perfusion: step.vitals.thermal.skinBloodFlowPct,
    sweat: step.vitals.thermal.sweatRateGMin,
    spo2: step.vitals.resp.spo2Pct,
    stature: step.vitals.msk.staturalLossMm,
  });

  useFrame((_, delta) => {
    const dt = Math.min(0.05, delta);
    const lerpRate = 1 - Math.exp(-9 * dt);
    const sm = smoothRef.current;

    sm.neck += (step.effectiveNeckAngleDeg - sm.neck) * lerpRate;
    sm.slouch += (step.effectiveSlouchFactor - sm.slouch) * lerpRate;
    sm.symp += (step.sympathetic - sm.symp) * lerpRate;
    sm.cerv += (step.cervicalLoad - sm.cerv) * lerpRate;
    sm.trap += (step.trapeziusLoad - sm.trap) * lerpRate;
    sm.lumb += (step.lumbarLoad - sm.lumb) * lerpRate;
    sm.headW += (step.effectiveHeadWeightKg - sm.headW) * lerpRate;
    sm.pelvic += (step.pelvicTiltDeg - sm.pelvic) * lerpRate;
    sm.move += (step.movementPulse - sm.move) * lerpRate;
    sm.bloat += (step.organs.abdominalBloatingPct - sm.bloat) * lerpRate;
    sm.flush += (step.organs.facialFlushPct - sm.flush) * lerpRate;
    sm.tidal += (step.vitals.resp.tidalVolumeMl - sm.tidal) * lerpRate;
    sm.perfusion += (step.vitals.thermal.skinBloodFlowPct - sm.perfusion) * lerpRate;
    sm.sweat += (step.vitals.thermal.sweatRateGMin - sm.sweat) * lerpRate;
    sm.spo2 += (step.vitals.resp.spo2Pct - sm.spo2) * lerpRate;
    sm.stature += (step.vitals.msk.staturalLossMm - sm.stature) * lerpRate;

    // ---- Cardiac cycle at the simulated heart rate ----
    // Systole is a short fraction of the cycle, so the pulse is a sharp spike rather than a
    // sine: raising a half-wave to a high power gives the shape of a real peripheral trace.
    sm.cardiacPhase += dt * (step.organs.heartRateBpm / 60) * Math.PI * 2;
    if (sm.cardiacPhase > Math.PI * 2) sm.cardiacPhase -= Math.PI * 2;
    const systole = Math.pow(Math.max(0, Math.sin(sm.cardiacPhase)), 7);

    // ---- Skin: perfusion, oxygenation and sweat ----
    // Resting cutaneous flow is around 20% of maximum, so that is the neutral point: above
    // it the skin warms and reddens, below it drains towards the grey of vasoconstriction.
    const perfusion = clamp((sm.perfusion - 20) / 55, -1, 1);
    const cyanosis = clamp((93 - sm.spo2) / 8, 0, 1);
    const sheen = clamp(sm.sweat / 6, 0, 1);
    for (const mat of [fresnelHeadMat, fresnelBodyMat]) {
      mat.uniforms.uPerfusion.value = perfusion;
      mat.uniforms.uCyanosis.value = cyanosis;
      mat.uniforms.uSheen.value = sheen;
      mat.uniforms.uPulse.value = systole;
    }

    // ---- Diurnal stature loss ----
    // The intervertebral discs lose water under axial load through the day and reabsorb it
    // overnight. It is only a centimetre or two out of 1.7 m, so it is applied as a vertical
    // scale on the whole figure rather than modelled disc by disc.
    if (rootRef.current) {
      const creep = 1 - sm.stature / (profile.heightCm * 10);
      rootRef.current.scale.set(heightScale, heightScale * creep, heightScale);
    }

    // Update Fresnel facial flush uniform (alcohol/spicy/heat)
    fresnelHeadMat.uniforms.uFlushAmount.value = Math.min(1, sm.flush / 100);
    fresnelBodyMat.uniforms.uCenterOpacity.value = layerMode === 'xray' ? 0.03 : 0.05;

    // 3D abdominal bloating morphing
    if (lumbarMeshRef.current) {
      const bloatScale = 1 + (sm.bloat / 100) * 0.14;
      lumbarMeshRef.current.scale.set(
        girthScale * (1 + (sm.bloat / 100) * 0.08),
        1,
        girthScale * bloatScale,
      );
    }

    const breathFreq = Math.max(0.85, (step.organs.respiratoryRateBpm / 60) * Math.PI * 2);
    sm.breathPhase += dt * breathFreq;
    const breath = Math.sin(sm.breathPhase);

    // Subtle drowsiness head nod when sleepy
    sm.nodPhase += dt * 1.1;
    const nodOffset =
      step.drowsiness > 45 && !step.isSleeping && sm.move < 0.2
        ? Math.max(0, Math.sin(sm.nodPhase)) * ((step.drowsiness - 45) / 55) * 0.08
        : 0;

    const seated = postureMode === 'seated';
    const neckRad = sm.neck * DEG;
    const slouch = sm.slouch;
    const stretchSway = sm.move > 0.35 ? Math.sin(sm.breathPhase * 0.5) * 0.08 * sm.move : 0;

    if (pelvisRef.current) {
      pelvisRef.current.position.y = seated ? 0.51 : 0.91;
      pelvisRef.current.rotation.x = seated
        ? 0.04 + slouch * 0.14 - sm.move * 0.04
        : (sm.pelvic - 10) * DEG * 0.55;
    }

    if (lumbarLowRef.current) {
      lumbarLowRef.current.rotation.x = slouch * 0.14 - sm.move * 0.03;
    }
    if (lumbarHighRef.current) {
      lumbarHighRef.current.rotation.x = slouch * 0.16 - sm.move * 0.03;
    }
    if (thoracicLowRef.current) {
      thoracicLowRef.current.rotation.x = slouch * 0.17 + breath * 0.008;
    }
    if (thoracicMidRef.current) {
      thoracicMidRef.current.rotation.x = slouch * 0.18 + breath * 0.008;
      thoracicMidRef.current.rotation.z = stretchSway * 0.5;
    }
    if (thoracicHighRef.current) {
      thoracicHighRef.current.rotation.x = slouch * 0.15 + neckRad * 0.14;
    }

    if (ribCageRef.current) {
      const exc = step.organs.diaphragmExcursionPct / 100;
      // Amplitude follows the actual tidal volume against a 500 mL resting breath, so a
      // panting 900 mL breath visibly moves more chest than a shallow splinted one, and a
      // splinted diaphragm shifts the movement upward into the rib cage.
      const depth = clamp(sm.tidal / 500, 0.55, 2.1);
      const expand = 1 + breath * 0.022 * exc * depth;
      ribCageRef.current.scale.set(expand, 1 + breath * 0.008 * exc * depth, expand);
    }

    if (cervicalLowRef.current) {
      cervicalLowRef.current.rotation.x = neckRad * 0.58 + slouch * 0.12 + nodOffset;
      cervicalLowRef.current.rotation.z = stretchSway * 0.7;
    }
    if (cervicalHighRef.current) {
      cervicalHighRef.current.rotation.x = neckRad * 0.34;
    }
    if (headRef.current) {
      headRef.current.rotation.x = -(neckRad * 0.62 + slouch * 0.38) + nodOffset * 0.5;
      headRef.current.rotation.z = -stretchSway * 0.4;
    }

    const shrugY = (sm.symp / 100) * 0.018 + (sm.trap / 100) * 0.012 - sm.move * 0.01;
    const protractY = slouch * 0.36;

    if (lClavicleRef.current && rClavicleRef.current) {
      lClavicleRef.current.position.y = 0.035 + shrugY;
      rClavicleRef.current.position.y = 0.035 + shrugY;
      lClavicleRef.current.rotation.y = protractY;
      rClavicleRef.current.rotation.y = -protractY;
    }

    const torsoPitchX =
      (pelvisRef.current?.rotation.x ?? 0) +
      (lumbarLowRef.current?.rotation.x ?? 0) +
      (lumbarHighRef.current?.rotation.x ?? 0) +
      (thoracicLowRef.current?.rotation.x ?? 0) +
      (thoracicMidRef.current?.rotation.x ?? 0) +
      (thoracicHighRef.current?.rotation.x ?? 0);

    if (lUpperArmRef.current && rUpperArmRef.current && lForearmRef.current && rForearmRef.current) {
      if (seated) {
        lUpperArmRef.current.rotation.x = -torsoPitchX - 0.54;
        rUpperArmRef.current.rotation.x = -torsoPitchX - 0.54;
        lUpperArmRef.current.rotation.z = 0.06;
        rUpperArmRef.current.rotation.z = -0.06;
        lForearmRef.current.rotation.x = -1.02;
        rForearmRef.current.rotation.x = -1.02;
        lForearmRef.current.rotation.y = -0.22;
        rForearmRef.current.rotation.y = 0.22;
      } else {
        lUpperArmRef.current.rotation.x = -slouch * 0.22;
        rUpperArmRef.current.rotation.x = -slouch * 0.22;
        lUpperArmRef.current.rotation.z = 0.14 + sm.move * 0.28;
        rUpperArmRef.current.rotation.z = -0.14 - sm.move * 0.28;
        lForearmRef.current.rotation.x = -0.18;
        rForearmRef.current.rotation.x = -0.18;
        lForearmRef.current.rotation.y = 0;
        rForearmRef.current.rotation.y = 0;
      }
    }

    if (lHipRef.current && rHipRef.current && lKneeRef.current && rKneeRef.current) {
      if (seated) {
        lHipRef.current.rotation.x = -1.52;
        rHipRef.current.rotation.x = -1.52;
        lKneeRef.current.rotation.x = 1.54;
        rKneeRef.current.rotation.x = 1.54;
      } else {
        lHipRef.current.rotation.x = 0;
        rHipRef.current.rotation.x = 0;
        lKneeRef.current.rotation.x = 0;
        rKneeRef.current.rotation.x = 0;
      }
    }

    if (!useFresnel) {
      heatScratch.cervicalLoad = sm.cerv;
      heatScratch.trapeziusLoad = sm.trap;
      heatScratch.lumbarLoad = sm.lumb;
      heatScratch.sympathetic = sm.symp;
      heatScratch.gutActivity = Math.min(100, step.gutGL * 1.15 + step.postprandialDip * 45);
      heatScratch.drowsiness = step.drowsiness;

      updateHeatmapColors(bank.pelvis, heatScratch);
      updateHeatmapColors(bank.lumbar, heatScratch);
      updateHeatmapColors(bank.thorax, heatScratch);
      updateHeatmapColors(bank.neck, heatScratch);
      updateHeatmapColors(bank.head, heatScratch);
      updateHeatmapColors(bank.upperArm, heatScratch);
      updateHeatmapColors(bank.forearm, heatScratch);
      updateHeatmapColors(bank.hand, heatScratch);
      updateHeatmapColors(bank.thigh, heatScratch);
      updateHeatmapColors(bank.calf, heatScratch);
      updateHeatmapColors(bank.foot, heatScratch);
    }

    if (trapBandMatRef.current) {
      writeBioThermalColor(sm.trap, trapScratchColor);
      trapBandMatRef.current.color.copy(trapScratchColor);
      trapBandMatRef.current.emissive.copy(trapScratchColor);
      trapBandMatRef.current.emissiveIntensity =
        0.22 + (sm.trap / 100) * 0.78 + (selectedOrgan === 'cervical_spine' ? 0.35 : 0);
    }

    const vecLen = 0.1 + Math.max(0, (sm.headW - 4.5) / 23) * 0.26;
    if (headForceGroupRef.current) {
      const totalPitchX =
        torsoPitchX +
        (cervicalLowRef.current?.rotation.x ?? 0) +
        (cervicalHighRef.current?.rotation.x ?? 0) +
        (headRef.current?.rotation.x ?? 0);
      headForceGroupRef.current.rotation.x = -totalPitchX;
    }
    if (headForceShaftRef.current && headForceConeRef.current) {
      headForceShaftRef.current.scale.set(1, vecLen, 1);
      headForceShaftRef.current.position.set(0, -vecLen * 0.5, 0);
      headForceConeRef.current.position.set(0, -vecLen - 0.018, 0);
    }
  });

  const renderShellMat = (isHead = false) =>
    useFresnel ? (
      <primitive object={isHead ? fresnelHeadMat : fresnelBodyMat} attach="material" />
    ) : (
      <meshPhysicalMaterial
        vertexColors
        transparent
        opacity={shellOpacity}
        depthWrite={shellDepthWrite}
        roughness={0.4}
        metalness={0.08}
        clearcoat={0.32}
        clearcoatRoughness={0.32}
      />
    );

  const headVectorHex = getBioThermalHex(step.cervicalLoad);

  return (
    <group name="body-rig" ref={rootRef} scale={[heightScale, heightScale, heightScale]}>
      {/* === 1. Pelvis Root === */}
      <group ref={pelvisRef} position={[0, 0.91, 0]}>
        <mesh geometry={bank.pelvis.geometry} scale={[girthScale, 1, girthScale]}>
          {renderShellMat()}
        </mesh>

        <group visible={layerMode !== 'surface' || skeletonOpacity > 0.2}>
          <mesh position={[0, -0.02, -0.068]} rotation={[0.15, 0, 0]}>
            <coneGeometry args={[0.045, 0.095, 6]} />
            <meshStandardMaterial color="#d2dde8" roughness={0.4} transparent opacity={skeletonOpacity} />
          </mesh>
          <mesh position={[-0.085, 0.01, -0.03]} rotation={[0.1, 0, 0.55]}>
            <torusGeometry args={[0.065, 0.013, 8, 16, Math.PI * 1.1]} />
            <meshStandardMaterial color="#c9d6e4" roughness={0.42} transparent opacity={skeletonOpacity * 0.85} />
          </mesh>
          <mesh position={[0.085, 0.01, -0.03]} rotation={[0.1, 0, -0.55]}>
            <torusGeometry args={[0.065, 0.013, 8, 16, Math.PI * 1.1]} />
            <meshStandardMaterial color="#c9d6e4" roughness={0.42} transparent opacity={skeletonOpacity * 0.85} />
          </mesh>
        </group>

        {/* === Legs === */}
        <group ref={lHipRef} position={[hipX, -0.06, 0]}>
          <mesh geometry={bank.thigh.geometry} scale={[limbGirth, 1, limbGirth]}>
            {renderShellMat()}
          </mesh>
          <group ref={lKneeRef} position={[0, -0.43, 0]}>
            <mesh geometry={bank.calf.geometry} scale={[limbGirth, 1, limbGirth]}>
              {renderShellMat()}
            </mesh>
            <mesh geometry={bank.foot.geometry} position={[0, -0.43, 0]}>
              {renderShellMat()}
            </mesh>
          </group>
        </group>
        <group ref={rHipRef} position={[-hipX, -0.06, 0]}>
          <mesh geometry={bank.thigh.geometry} scale={[limbGirth, 1, limbGirth]}>
            {renderShellMat()}
          </mesh>
          <group ref={rKneeRef} position={[0, -0.43, 0]}>
            <mesh geometry={bank.calf.geometry} scale={[limbGirth, 1, limbGirth]}>
              {renderShellMat()}
            </mesh>
            <mesh geometry={bank.foot.geometry} position={[0, -0.43, 0]}>
              {renderShellMat()}
            </mesh>
          </group>
        </group>

        {/* === 2. Lumbar Lower (L5-L3) === */}
        <group ref={lumbarLowRef} position={[0, 0.06, 0]}>
          <mesh ref={lumbarMeshRef} geometry={bank.lumbar.geometry} scale={[girthScale, 1, girthScale]}>
            {renderShellMat()}
          </mesh>
          {organOpacity > 0.02 && (
            <LowerVisceralOrgans
              organs={step.organs}
              opacity={organOpacity}
              selectedOrgan={selectedOrgan}
              onSelectOrgan={onSelectOrgan}
              onHoverOrgan={onHoverOrgan}
            />
          )}
          <VertebraCluster
            count={3}
            stepY={0.032}
            width={0.025}
            depth={0.026}
            load={step.lumbarLoad}
            startZ={-0.056}
            labelType="lumbar"
            opacity={skeletonOpacity}
          />

          {/* === 3. Lumbar Upper (L2-L1) === */}
          <group ref={lumbarHighRef} position={[0, 0.085, 0]}>
            <VertebraCluster
              count={2}
              stepY={0.031}
              width={0.023}
              depth={0.024}
              load={step.lumbarLoad}
              startZ={-0.058}
              labelType="lumbar"
              opacity={skeletonOpacity}
            />

            {/* === 4. Thoracic Lower === */}
            <group ref={thoracicLowRef} position={[0, 0.062, 0]}>
              <mesh geometry={bank.thorax.geometry} scale={[girthScale, 1, girthScale]}>
                {renderShellMat()}
              </mesh>
              {organOpacity > 0.02 && (
                <UpperVisceralOrgans
                  organs={step.organs}
                  opacity={organOpacity}
                  selectedOrgan={selectedOrgan}
                  onSelectOrgan={onSelectOrgan}
                  onHoverOrgan={onHoverOrgan}
                />
              )}
              <VertebraCluster
                count={4}
                stepY={0.026}
                width={0.020}
                depth={0.022}
                load={step.lumbarLoad * 0.45 + step.trapeziusLoad * 0.55}
                startZ={-0.064}
                labelType="thoracic"
                opacity={skeletonOpacity}
              />

              {/* Breathing Ribcage Arches */}
              <group ref={ribCageRef} position={[0, 0.06, 0]}>
                {[0, 0.038, 0.076, 0.114, 0.15].map((ry, idx) => (
                  <mesh
                    key={idx}
                    position={[0, ry, 0.002]}
                    rotation={[Math.PI / 2 - 0.12, 0, 0]}
                    scale={[girthScale * (0.94 + Math.sin(idx * 0.65) * 0.12), 0.72 * girthScale, 1]}
                  >
                    <torusGeometry args={[0.126, 0.0052, 8, 28]} />
                    <meshStandardMaterial
                      color="#d2dfec"
                      roughness={0.45}
                      transparent
                      opacity={skeletonOpacity * 0.52}
                    />
                  </mesh>
                ))}
                <mesh position={[0, 0.095, 0.095 * girthScale]} rotation={[-0.08, 0, 0]}>
                  <boxGeometry args={[0.024, 0.14, 0.009]} />
                  <meshStandardMaterial
                    color="#d8e3ee"
                    roughness={0.4}
                    transparent
                    opacity={skeletonOpacity * 0.52}
                  />
                </mesh>
              </group>

              {/* === 5. Thoracic Mid === */}
              <group ref={thoracicMidRef} position={[0, 0.105, 0]}>
                <VertebraCluster
                  count={4}
                  stepY={0.025}
                  width={0.018}
                  depth={0.020}
                  load={step.trapeziusLoad}
                  startZ={-0.068}
                  labelType="thoracic"
                  opacity={skeletonOpacity}
                />

                {/* === 6. Thoracic Upper + Shoulder Girdle === */}
                <group ref={thoracicHighRef} position={[0, 0.098, 0]}>
                  <VertebraCluster
                    count={4}
                    stepY={0.023}
                    width={0.017}
                    depth={0.019}
                    load={step.trapeziusLoad * 0.75 + step.cervicalLoad * 0.25}
                    startZ={-0.066}
                    labelType="thoracic"
                    opacity={skeletonOpacity}
                  />

                  {/* Posterior Trapezius Muscle Ribbons */}
                  <mesh position={[0.072, 0.072, -0.058]} rotation={[0.2, 0.25, 0.68]}>
                    <capsuleGeometry args={[0.021, 0.115, 6, 12]} />
                    <meshStandardMaterial
                      ref={trapBandMatRef}
                      color={getBioThermalHex(step.trapeziusLoad)}
                      emissive={getBioThermalHex(step.trapeziusLoad)}
                      emissiveIntensity={0.42}
                      roughness={0.35}
                      transparent
                      opacity={Math.min(0.92, skeletonOpacity * 0.78)}
                    />
                  </mesh>
                  <mesh position={[-0.072, 0.072, -0.058]} rotation={[0.2, -0.25, -0.68]}>
                    <capsuleGeometry args={[0.021, 0.115, 6, 12]} />
                    <meshStandardMaterial
                      color={getBioThermalHex(step.trapeziusLoad)}
                      emissive={getBioThermalHex(step.trapeziusLoad)}
                      emissiveIntensity={0.42}
                      roughness={0.35}
                      transparent
                      opacity={Math.min(0.92, skeletonOpacity * 0.78)}
                    />
                  </mesh>

                  {/* Left / Right Clavicle -> Arm */}
                  <group ref={lClavicleRef} position={[0.025, 0.035, 0.01]}>
                    <mesh position={[shoulderX * 0.45, 0.02, 0.02]} rotation={[0, 0, Math.PI / 2 - 0.06]}>
                      <cylinderGeometry args={[0.007, 0.008, shoulderX * 0.9, 8]} />
                      <meshStandardMaterial color="#dce5ef" transparent opacity={skeletonOpacity * 0.85} />
                    </mesh>
                    <group ref={lUpperArmRef} position={[shoulderX - 0.025, 0, -0.01]}>
                      <mesh geometry={bank.upperArm.geometry} scale={[limbGirth, 1, limbGirth]}>
                        {renderShellMat()}
                      </mesh>
                      <group ref={lForearmRef} position={[0, -0.29, 0]}>
                        <mesh geometry={bank.forearm.geometry} scale={[limbGirth, 1, limbGirth]}>
                          {renderShellMat()}
                        </mesh>
                        <mesh geometry={bank.hand.geometry} position={[0, -0.245, 0]}>
                          {renderShellMat()}
                        </mesh>
                      </group>
                    </group>
                  </group>

                  <group ref={rClavicleRef} position={[-0.025, 0.035, 0.01]}>
                    <mesh position={[-shoulderX * 0.45, 0.02, 0.02]} rotation={[0, 0, -Math.PI / 2 + 0.06]}>
                      <cylinderGeometry args={[0.007, 0.008, shoulderX * 0.9, 8]} />
                      <meshStandardMaterial color="#dce5ef" transparent opacity={skeletonOpacity * 0.85} />
                    </mesh>
                    <group ref={rUpperArmRef} position={[-(shoulderX - 0.025), 0, -0.01]}>
                      <mesh geometry={bank.upperArm.geometry} scale={[limbGirth, 1, limbGirth]}>
                        {renderShellMat()}
                      </mesh>
                      <group ref={rForearmRef} position={[0, -0.29, 0]}>
                        <mesh geometry={bank.forearm.geometry} scale={[limbGirth, 1, limbGirth]}>
                          {renderShellMat()}
                        </mesh>
                        <mesh geometry={bank.hand.geometry} position={[0, -0.245, 0]}>
                          {renderShellMat()}
                        </mesh>
                      </group>
                    </group>
                  </group>

                  {/* === 7. Cervical Lower (C7-C4) === */}
                  <group
                    ref={cervicalLowRef}
                    position={[0, 0.095, -0.01]}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectOrgan('cervical_spine');
                    }}
                    onPointerOver={() => {
                      onHoverOrgan('cervical_spine');
                      if (typeof document !== 'undefined') document.body.style.cursor = 'pointer';
                    }}
                    onPointerOut={() => {
                      onHoverOrgan(null);
                      if (typeof document !== 'undefined') document.body.style.cursor = '';
                    }}
                  >
                    <mesh geometry={bank.neck.geometry}>{renderShellMat(true)}</mesh>

                    {/* Anterior SCM (sternocleidomastoid) neck muscle ribbons */}
                    <mesh position={[0.030, 0.062, 0.026]} rotation={[-0.14, 0, 0.24]}>
                      <capsuleGeometry args={[0.0075, 0.085, 6, 8]} />
                      <meshStandardMaterial
                        color={getBioThermalHex(step.cervicalLoad * 0.85)}
                        transparent
                        opacity={Math.min(0.65, skeletonOpacity * 0.6)}
                      />
                    </mesh>
                    <mesh position={[-0.030, 0.062, 0.026]} rotation={[-0.14, 0, -0.24]}>
                      <capsuleGeometry args={[0.0075, 0.085, 6, 8]} />
                      <meshStandardMaterial
                        color={getBioThermalHex(step.cervicalLoad * 0.85)}
                        transparent
                        opacity={Math.min(0.65, skeletonOpacity * 0.6)}
                      />
                    </mesh>

                    <VertebraCluster
                      count={4}
                      stepY={0.019}
                      width={0.014}
                      depth={0.015}
                      load={step.cervicalLoad}
                      startZ={-0.018}
                      labelType="cervical"
                      opacity={skeletonOpacity}
                    />

                    {/* === 8. Cervical Upper (C3-C1) === */}
                    <group ref={cervicalHighRef} position={[0, 0.074, 0]}>
                      <VertebraCluster
                        count={3}
                        stepY={0.018}
                        width={0.013}
                        depth={0.013}
                        load={step.cervicalLoad}
                        startZ={-0.016}
                        labelType="cervical"
                        opacity={skeletonOpacity}
                      />

                      {/* === 9. Sculpted Head (no robotic visor bar!) === */}
                      <group ref={headRef} position={[0, 0.056, 0.008]}>
                        <mesh name="head-shell" geometry={bank.head.geometry}>
                          {renderShellMat(true)}
                        </mesh>
                        {/* Sculpted Ears */}
                        <mesh position={[0.078, 0.095, 0.002]} scale={[0.45, 1.0, 0.68]}>
                          <sphereGeometry args={[0.019, 10, 10]} />
                          {renderShellMat(true)}
                        </mesh>
                        <mesh position={[-0.078, 0.095, 0.002]} scale={[0.45, 1.0, 0.68]}>
                          <sphereGeometry args={[0.019, 10, 10]} />
                          {renderShellMat(true)}
                        </mesh>

                        {/* Downward Cervical Load Force Vector (hidden in organs view) */}
                        <group
                          ref={headForceGroupRef}
                          position={[0, 0.08, 0.11]}
                          visible={layerMode !== 'organs'}
                        >
                          <mesh ref={headForceShaftRef}>
                            <cylinderGeometry args={[0.0065, 0.0065, 1, 10]} />
                            <meshStandardMaterial
                              color={headVectorHex}
                              emissive={headVectorHex}
                              emissiveIntensity={0.75}
                            />
                          </mesh>
                          <mesh ref={headForceConeRef} rotation={[Math.PI, 0, 0]}>
                            <coneGeometry args={[0.019, 0.044, 12]} />
                            <meshStandardMaterial
                              color={headVectorHex}
                              emissive={headVectorHex}
                              emissiveIntensity={0.85}
                            />
                          </mesh>
                        </group>
                      </group>
                    </group>
                  </group>
                </group>
              </group>
            </group>
          </group>
        </group>
      </group>
    </group>
  );
}

/**
 * Headboard of the stadiometer. Rather than trusting the rig to be exactly as tall as the
 * profile says, it measures the figure and rests on the actual crown — so it descends
 * visibly through the day as the intervertebral discs lose height under load.
 */
function StadiometerHeadboard({ heightM }: { heightM: number }) {
  const barRef = useRef<THREE.Mesh>(null);
  const scene = useThree((s) => s.scene);
  const box = useMemo(() => new THREE.Box3(), []);
  const tick = useRef(0);
  const crown = useRef(heightM);

  useFrame(() => {
    const bar = barRef.current;
    if (!bar) return;
    // Walking the whole rig is not free, and stature changes over hours, so it is remeasured
    // a few times a second and the bar eased towards the result in between.
    if (tick.current++ % 12 === 0) {
      // Only the head shell: the rig also carries hidden force-vector helpers that would
      // otherwise pull the bounding box metres above the scalp.
      const head = scene.getObjectByName('head-shell');
      if (head) {
        box.setFromObject(head);
        if (Number.isFinite(box.max.y)) crown.current = box.max.y;
      }
    }
    bar.position.y += (crown.current - bar.position.y) * 0.08;
  });

  return (
    <mesh ref={barRef} position={[0.29, heightM, 0]}>
      <boxGeometry args={[0.58, 0.005, 0.012]} />
      <meshStandardMaterial color="#3ca48f" emissive="#2b8396" emissiveIntensity={0.48} />
    </mesh>
  );
}

function WorkstationProps({
  postureMode,
  heightCm,
  layerMode,
}: {
  postureMode: BodyPostureMode;
  heightCm: number;
  layerMode: BodyLayerMode;
}) {
  const heightM = heightCm / 100;
  if (postureMode === 'standing') {
    return (
      <group position={[-0.62, 0, -0.05]}>
        <mesh position={[0, 1.05, 0]}>
          <boxGeometry args={[0.014, 2.1, 0.014]} />
          <meshStandardMaterial color="#2f3a4b" metalness={0.4} roughness={0.5} />
        </mesh>
        {[1.4, 1.6, 1.8, 2.0].map((y) => (
          <mesh key={y} position={[0.04, y, 0]}>
            <boxGeometry args={[0.07, 0.003, 0.01]} />
            <meshStandardMaterial color="#4b5a70" />
          </mesh>
        ))}
        <StadiometerHeadboard heightM={heightM} />
      </group>
    );
  }

  return (
    <group>
      <group position={[0, 0, -0.02]}>
        <mesh position={[0, 0.41, 0]} receiveShadow>
          <boxGeometry args={[0.42, 0.045, 0.42]} />
          <meshStandardMaterial color="#252d3c" roughness={0.6} transparent opacity={0.82} />
        </mesh>
        <mesh position={[0, 0.21, -0.02]}>
          <cylinderGeometry args={[0.026, 0.032, 0.38, 12]} />
          <meshStandardMaterial color="#384355" metalness={0.65} roughness={0.35} />
        </mesh>
        <mesh position={[0, 0.025, -0.02]}>
          <cylinderGeometry args={[0.28, 0.3, 0.03, 5]} />
          <meshStandardMaterial color="#242c3b" metalness={0.4} roughness={0.5} />
        </mesh>
        <mesh position={[0, 0.68, -0.22]} rotation={[-0.08, 0, 0]}>
          <boxGeometry args={[0.34, 0.46, 0.024]} />
          <meshStandardMaterial color="#2b3547" roughness={0.5} transparent opacity={0.32} />
        </mesh>
      </group>

      {layerMode !== 'organs' && (
        <group position={[0, 0, 0.56]}>
          <mesh position={[0, 0.65, 0]} receiveShadow>
            <boxGeometry args={[1.05, 0.028, 0.56]} />
            <meshStandardMaterial color="#283244" roughness={0.55} transparent opacity={0.68} />
          </mesh>
          <mesh position={[0.46, 0.325, 0.14]}>
            <boxGeometry args={[0.03, 0.65, 0.03]} />
            <meshStandardMaterial color="#313c4f" metalness={0.5} roughness={0.4} />
          </mesh>
          <mesh position={[-0.46, 0.325, 0.14]}>
            <boxGeometry args={[0.03, 0.65, 0.03]} />
            <meshStandardMaterial color="#313c4f" metalness={0.5} roughness={0.4} />
          </mesh>
          <mesh position={[0, 0.78, 0.17]}>
            <boxGeometry args={[0.04, 0.24, 0.025]} />
            <meshStandardMaterial color="#404d63" metalness={0.5} roughness={0.35} />
          </mesh>
          <mesh position={[0, 1.0, 0.15]}>
            <boxGeometry args={[0.52, 0.31, 0.018]} />
            <meshStandardMaterial color="#1f2836" roughness={0.3} metalness={0.2} />
          </mesh>
          <mesh position={[0, 1.0, 0.139]}>
            <planeGeometry args={[0.49, 0.28]} />
            <meshStandardMaterial
              color="#1b3a4b"
              emissive="#1e6f88"
              emissiveIntensity={0.35}
              roughness={0.2}
            />
          </mesh>
          <mesh position={[0, 0.668, -0.13]}>
            <boxGeometry args={[0.32, 0.008, 0.12]} />
            <meshStandardMaterial color="#3b4658" roughness={0.5} />
          </mesh>
        </group>
      )}
    </group>
  );
}

function CameraController({
  preset,
  postureMode,
  selectedOrgan,
}: {
  preset: CameraPreset;
  postureMode: BodyPostureMode;
  selectedOrgan: InspectableOrganId | null;
}) {
  const { camera } = useThree();
  const controlsRef = useRef<any>(null);
  const initialPose = useMemo(() => getCameraPose(preset, postureMode), []);
  const goalPos = useRef(new THREE.Vector3(...initialPose.pos));
  const goalTarget = useRef(new THREE.Vector3(...initialPose.target));
  const animating = useRef(false);
  const initializedRef = useRef(false);

  useEffect(() => {
    const p = selectedOrgan
      ? getOrganFocusPose(selectedOrgan, postureMode)
      : getCameraPose(preset, postureMode);
    goalPos.current.set(...p.pos);
    goalTarget.current.set(...p.target);
    if (!initializedRef.current) {
      initializedRef.current = true;
      camera.position.copy(goalPos.current);
      if (controlsRef.current) {
        controlsRef.current.target.copy(goalTarget.current);
        controlsRef.current.update();
      }
      animating.current = false;
    } else {
      animating.current = true;
    }
  }, [preset, postureMode, selectedOrgan, camera]);

  useFrame((_, delta) => {
    if (!animating.current) return;
    const t = 1 - Math.exp(-6.5 * Math.min(0.05, delta));
    camera.position.lerp(goalPos.current, t);
    let targetDone = true;
    if (controlsRef.current) {
      controlsRef.current.target.lerp(goalTarget.current, t);
      controlsRef.current.update();
      targetDone = controlsRef.current.target.distanceTo(goalTarget.current) < 0.012;
    }
    if (camera.position.distanceTo(goalPos.current) < 0.012 && targetDone) {
      animating.current = false;
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      target={initialPose.target}
      enableDamping
      dampingFactor={0.07}
      minDistance={0.55}
      maxDistance={5.8}
      maxPolarAngle={Math.PI * 0.495}
      onStart={() => {
        animating.current = false;
      }}
    />
  );
}

class CanvasErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="viewport-fallback">
          <p>WebGL 3D 뷰포트를 초기화할 수 없습니다.</p>
          <span>브라우저의 하드웨어 가속/WebGL 지원 상태를 확인해주세요.</span>
        </div>
      );
    }
    return this.props.children;
  }
}

export const HumanBody3D: React.FC<HumanBody3DProps> = ({
  profile,
  calibration,
  step,
  cameraPreset,
  layerMode,
  postureMode,
  isLiveOverride,
  selectedOrgan,
  onSelectOrgan,
  onCameraPresetChange,
  onLayerModeChange,
  onPostureModeChange,
}) => {
  const [hoveredOrgan, setHoveredOrgan] = useState<InspectableOrganId | null>(null);

  return (
    <section className="studio-viewport" aria-label="3D 인체 디지털 트윈 뷰포트">
      {/* Compact Single-Row Top Overlay Bar */}
      <div className="vp-top-bar">
        <div className="vp-btn-group" role="group" aria-label="카메라 프리셋">
          {(Object.keys(CAMERA_PRESETS) as CameraPreset[]).map((key) => (
            <button
              key={key}
              id={`cam-preset-${key}`}
              type="button"
              className={`vp-chip ${!selectedOrgan && cameraPreset === key ? 'is-active' : ''}`}
              onClick={() => {
                onSelectOrgan(null);
                onCameraPresetChange(key);
              }}
            >
              {CAMERA_PRESETS[key].label}
            </button>
          ))}
        </div>

        <div className="vp-btn-group" role="group" aria-label="해부학 레이어 모드">
          <button
            id="layer-organs"
            type="button"
            className={`vp-chip ${layerMode === 'organs' ? 'is-active' : ''}`}
            onClick={() => onLayerModeChange('organs')}
          >
            장기 투시
          </button>
          <button
            id="layer-dual"
            type="button"
            className={`vp-chip ${layerMode === 'dual' ? 'is-active' : ''}`}
            onClick={() => onLayerModeChange('dual')}
          >
            듀얼 트윈
          </button>
          <button
            id="layer-surface"
            type="button"
            className={`vp-chip ${layerMode === 'surface' ? 'is-active' : ''}`}
            onClick={() => onLayerModeChange('surface')}
          >
            표면 히트맵
          </button>
          <button
            id="layer-xray"
            type="button"
            className={`vp-chip ${layerMode === 'xray' ? 'is-active' : ''}`}
            onClick={() => onLayerModeChange('xray')}
          >
            X-Ray 척추
          </button>
        </div>

        <div className="vp-btn-group" role="group" aria-label="자세 모드">
          <button
            id="posture-standing"
            type="button"
            className={`vp-chip ${postureMode === 'standing' ? 'is-active' : ''}`}
            onClick={() => onPostureModeChange('standing')}
          >
            직립
          </button>
          <button
            id="posture-seated"
            type="button"
            className={`vp-chip ${postureMode === 'seated' ? 'is-active' : ''}`}
            onClick={() => onPostureModeChange('seated')}
          >
            착석
          </button>
        </div>
      </div>

      {/* Hover / Focus Pill */}
      {(hoveredOrgan || selectedOrgan) && (
        <div className="vp-focus-pill">
          <span>
            {hoveredOrgan ? `클릭하여 확대: ${ORGAN_LABELS[hoveredOrgan]}` : `포커스: ${ORGAN_LABELS[selectedOrgan!]}`}
          </span>
          {selectedOrgan && (
            <button
              id="btn-reset-camera-zoom"
              type="button"
              onClick={() => onSelectOrgan(null)}
            >
              전체 보기
            </button>
          )}
        </div>
      )}

      {/* 3D Canvas */}
      <div className="vp-canvas-wrap">
        <CanvasErrorBoundary>
          <Canvas
            dpr={[1, 2]}
            camera={{ position: getCameraPose(cameraPreset, postureMode).pos, fov: 35, near: 0.08, far: 25 }}
            gl={{ antialias: true, powerPreference: 'high-performance' }}
            onPointerMissed={() => onSelectOrgan(null)}
          >
            <color attach="background" args={['#11161f']} />
            <fog attach="fog" args={['#11161f', 4.6, 10.5]} />

            {/* Procedural Studio Reflection Environment (100% local, zero CDN fetch) */}
            <Environment resolution={128} frames={1}>
              <Lightformer
                form="rect"
                intensity={2.4}
                color="#e8f3ff"
                scale={[6, 6, 1]}
                position={[3, 4, 4]}
                target={[0, 1, 0]}
              />
              <Lightformer
                form="rect"
                intensity={1.6}
                color="#84cde4"
                scale={[5, 4, 1]}
                position={[-4, 2, -2]}
                target={[0, 1, 0]}
              />
              <Lightformer
                form="ring"
                intensity={1.2}
                color="#ffede0"
                scale={[3, 3, 1]}
                position={[0, 5, 0]}
                rotation={[Math.PI / 2, 0, 0]}
              />
            </Environment>

            <ambientLight intensity={0.42} color="#d6e4f2" />
            <hemisphereLight args={['#c8daf2', '#18202c', 0.6]} />
            <directionalLight position={[3.2, 4.4, 2.8]} intensity={1.6} color="#fff7ef" />
            <directionalLight position={[-2.8, 2.2, -2.5]} intensity={0.85} color="#74b9d6" />

            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
              <circleGeometry args={[2.1, 64]} />
              <meshStandardMaterial color="#161c27" roughness={0.88} metalness={0.08} />
            </mesh>
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]}>
              <ringGeometry args={[0.92, 0.94, 64]} />
              <meshBasicMaterial color="#2a384c" transparent opacity={0.55} />
            </mesh>

            <ContactShadows
              position={[0, 0.004, 0]}
              opacity={0.46}
              scale={4.0}
              blur={2.2}
              far={2.6}
              color="#06090e"
            />

            <WorkstationProps postureMode={postureMode} heightCm={profile.heightCm} layerMode={layerMode} />
            <AnatomicalRig
              profile={profile}
              calibration={calibration}
              step={step}
              layerMode={layerMode}
              postureMode={postureMode}
              selectedOrgan={selectedOrgan}
              onSelectOrgan={(id) => onSelectOrgan(id)}
              onHoverOrgan={setHoveredOrgan}
            />
            <CameraController
              preset={cameraPreset}
              postureMode={postureMode}
              selectedOrgan={selectedOrgan}
            />
          </Canvas>
        </CanvasErrorBoundary>
      </div>

      {/* Minimal Bottom Status Strip (no duplicate metric cards!) */}
      <div className="vp-minimal-footer">
        <div className="vp-footer-left">
          <span className="vp-clock tabular">{step.clockLabel}</span>
          <span className="vp-sep" />
          <span>
            {isLiveOverride
              ? '실시간 직접 조작'
              : step.isSleeping
                ? '수면 회복 구간'
                : STAGE_LABELS[step.organs.bolusStage]}
          </span>
          {step.organs.gerdRefluxRisk >= 45 && (
            <span className="vp-gerd-alert">
              역류 위험 {Math.round(step.organs.gerdRefluxRisk)}%
            </span>
          )}
        </div>

        <div className="vp-footer-right">
          <span>안정</span>
          <div className="vp-legend-bar" />
          <span>과부하</span>
          <span className="vp-hint">장기 클릭: 확대 · 드래그: 회전</span>
        </div>
      </div>
    </section>
  );
};
