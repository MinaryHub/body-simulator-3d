import React, { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import {
  buildAnatomyMeshBank,
  disposeAnatomyMeshBank,
  getBioThermalHex,
  updateHeatmapColors,
  writeBioThermalColor,
  type BioHeatLoads,
} from '../../lib/anatomyGeometry';
import { LowerVisceralOrgans, UpperVisceralOrgans } from './VisceralOrgans3D';
import type {
  BioStepState,
  BodyLayerMode,
  BodyPostureMode,
  CalibrationResult,
  CameraPreset,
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
  onCameraPresetChange: (p: CameraPreset) => void;
  onLayerModeChange: (m: BodyLayerMode) => void;
  onPostureModeChange: (p: BodyPostureMode) => void;
}

const CAMERA_PRESETS: Record<
  CameraPreset,
  { pos: [number, number, number]; target: [number, number, number]; label: string }
> = {
  organsFront: { pos: [0.16, 1.0, 2.1], target: [0, 0.88, 0.04], label: '정면 장기' },
  side: { pos: [2.55, 1.06, 0.2], target: [0, 0.86, 0.06], label: '측면 경추·척추' },
  threeQuarter: { pos: [2.35, 1.38, 2.75], target: [0, 0.84, 0.08], label: '3/4 입체 전신' },
  back: { pos: [0.35, 1.24, -2.55], target: [0, 0.88, 0.0], label: '후면 승모근·요추' },
};

function getCameraPose(preset: CameraPreset, postureMode: BodyPostureMode) {
  if (postureMode === 'standing') {
    if (preset === 'organsFront') {
      return { pos: [0.16, 1.40, 2.28] as [number, number, number], target: [0, 1.26, 0.04] as [number, number, number] };
    }
    if (preset === 'side') {
      return { pos: [2.6, 1.36, 0.2] as [number, number, number], target: [0, 1.24, 0.04] as [number, number, number] };
    }
    if (preset === 'back') {
      return { pos: [0.32, 1.44, -2.55] as [number, number, number], target: [0, 1.22, 0] as [number, number, number] };
    }
    return { pos: [2.35, 1.56, 2.95] as [number, number, number], target: [0, 1.08, 0.04] as [number, number, number] };
  }
  return CAMERA_PRESETS[preset];
}

const DEG = Math.PI / 180;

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
            {/* Vertebral body */}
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
            {/* Intervertebral disc */}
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
            {/* Spinous process pointing posteriorly (-Z) */}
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
}: {
  profile: UserProfile;
  calibration: CalibrationResult;
  step: BioStepState;
  layerMode: BodyLayerMode;
  postureMode: BodyPostureMode;
}) {
  const isFemale = profile.sex === 'female';
  const bank = useMemo(() => buildAnatomyMeshBank(isFemale), [isFemale]);

  useEffect(() => {
    return () => {
      disposeAnatomyMeshBank(bank);
    };
  }, [bank]);

  // Articulated bone/joint refs (23 logical joints)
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

  // Morphing factors driven by UserProfile
  const heightScale = Math.max(0.82, Math.min(1.22, profile.heightCm / 172));
  const bmi = calibration.bmi;
  const girthScale = Math.max(0.82, Math.min(1.38, 1 + (bmi - 22.2) * 0.032));
  const limbGirth = Math.max(0.86, Math.min(1.26, 1 + (bmi - 22.2) * 0.022));
  const shoulderX = isFemale ? 0.174 : 0.194;
  const hipX = isFemale ? 0.104 : 0.094;

  // Material opacity driven by layer toggle
  const shellOpacity =
    layerMode === 'surface'
      ? 0.96
      : layerMode === 'dual'
        ? 0.44
        : layerMode === 'organs'
          ? 0.22
          : 0.17;
  const shellDepthWrite = layerMode === 'surface';
  const skeletonOpacity =
    layerMode === 'surface'
      ? 0.18
      : layerMode === 'organs'
        ? 0.28
        : layerMode === 'dual'
          ? 0.85
          : 1.0;
  const organOpacity =
    layerMode === 'organs'
      ? 0.95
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

  // Smooth interpolation state to prevent jumpy slider transitions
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
    breathPhase: 0,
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

    // 3D abdominal bloating morphing (visible expansion after heavy/high-sodium meals)
    if (lumbarMeshRef.current) {
      const bloatScale = 1 + (sm.bloat / 100) * 0.14;
      lumbarMeshRef.current.scale.set(
        girthScale * (1 + (sm.bloat / 100) * 0.08),
        1,
        girthScale * bloatScale,
      );
    }

    // Breathing rhythm accelerates slightly with sympathetic arousal
    const breathFreq = 1.45 + (sm.symp / 100) * 1.4;
    sm.breathPhase += dt * breathFreq;
    const breath = Math.sin(sm.breathPhase);

    const seated = postureMode === 'seated';
    const neckRad = sm.neck * DEG;
    const slouch = sm.slouch;

    // Subtle stretching relief sway when movementPulse is high
    const stretchSway = sm.move > 0.35 ? Math.sin(sm.breathPhase * 0.9) * 0.08 * sm.move : 0;

    // Pelvis tilt & spine curve (positive rotX leans forward toward +Z)
    if (pelvisRef.current) {
      const targetPelvisY = seated ? 0.51 : 0.91;
      pelvisRef.current.position.y = targetPelvisY;
      pelvisRef.current.rotation.x = seated
        ? (0.04 + slouch * 0.14 - sm.move * 0.04)
        : ((sm.pelvic - 10) * DEG * 0.55);
    }

    // Lumbar flexion flattens lordosis under slouch
    if (lumbarLowRef.current) {
      lumbarLowRef.current.rotation.x = slouch * 0.14 - sm.move * 0.03;
    }
    if (lumbarHighRef.current) {
      lumbarHighRef.current.rotation.x = slouch * 0.16 - sm.move * 0.03;
    }

    // Thoracic kyphosis (3-segment smooth curve) + breathing micro-extension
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

    // Ribcage gentle breathing expansion
    if (ribCageRef.current) {
      const expand = 1 + breath * (0.018 + (sm.symp / 100) * 0.012);
      ribCageRef.current.scale.set(expand, 1 + breath * 0.008, expand);
    }

    // Lower/Upper cervical forward head flexion (turtle neck!)
    if (cervicalLowRef.current) {
      cervicalLowRef.current.rotation.x = neckRad * 0.58 + slouch * 0.12;
      cervicalLowRef.current.rotation.z = stretchSway * 0.7;
    }
    if (cervicalHighRef.current) {
      cervicalHighRef.current.rotation.x = neckRad * 0.34;
    }

    // Counter-extension at skull so eyes keep looking forward at monitor (classic S-curve turtle neck)
    if (headRef.current) {
      headRef.current.rotation.x = -(neckRad * 0.62 + slouch * 0.38);
      headRef.current.rotation.z = -stretchSway * 0.4;
    }

    // Shoulders protract forward (round shoulder) with slouch and shrug up with stress/sympathetic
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
        // Compensate torso forward lean so upper arm slopes forward ~31° and forearm rests horizontally on keyboard
        lUpperArmRef.current.rotation.x = -torsoPitchX - 0.54;
        rUpperArmRef.current.rotation.x = -torsoPitchX - 0.54;
        lUpperArmRef.current.rotation.z = 0.06;
        rUpperArmRef.current.rotation.z = -0.06;
        lForearmRef.current.rotation.x = -1.02;
        rForearmRef.current.rotation.x = -1.02;
        lForearmRef.current.rotation.y = -0.22;
        rForearmRef.current.rotation.y = 0.22;
      } else {
        // Anatomical standing posture with subtle round-shoulder drift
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

    // Legs (seated vs standing)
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

    // Update live vertex heatmap colors across all sculpted body shells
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

    // Trapezius muscle ribbon glow
    if (trapBandMatRef.current) {
      writeBioThermalColor(sm.trap, trapScratchColor);
      trapBandMatRef.current.color.copy(trapScratchColor);
      trapBandMatRef.current.emissive.copy(trapScratchColor);
      trapBandMatRef.current.emissiveIntensity = 0.25 + (sm.trap / 100) * 0.85;
    }

    // Biomechanical cervical load vector scaling (5kg -> short teal, 27kg -> long crimson)
    const vecLen = 0.1 + Math.max(0, (sm.headW - 4.5) / 23) * 0.26;
    if (headForceGroupRef.current) {
      // Counter-rotate cumulative pitch so force arrow points vertically down along gravity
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

  const shellMatProps = {
    vertexColors: true,
    transparent: true,
    opacity: shellOpacity,
    depthWrite: shellDepthWrite,
    roughness: 0.42,
    metalness: 0.08,
    clearcoat: 0.28,
    clearcoatRoughness: 0.35,
  };

  const headVectorHex = getBioThermalHex(step.cervicalLoad);

  return (
    <group ref={rootRef} scale={[heightScale, heightScale, heightScale]}>
      {/* === 1. Pelvis Root === */}
      <group ref={pelvisRef} position={[0, 0.51, 0]}>
        <mesh geometry={bank.pelvis.geometry} scale={[girthScale, 1, girthScale]} castShadow>
          <meshPhysicalMaterial {...shellMatProps} />
        </mesh>

        {/* Internal Sacrum & Iliac Crest hints */}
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

        {/* === Legs (Left / Right) === */}
        <group ref={lHipRef} position={[hipX, -0.06, 0]}>
          <mesh geometry={bank.thigh.geometry} scale={[limbGirth, 1, limbGirth]} castShadow>
            <meshPhysicalMaterial {...shellMatProps} />
          </mesh>
          <group ref={lKneeRef} position={[0, -0.43, 0]}>
            <mesh geometry={bank.calf.geometry} scale={[limbGirth, 1, limbGirth]} castShadow>
              <meshPhysicalMaterial {...shellMatProps} />
            </mesh>
            <mesh geometry={bank.foot.geometry} position={[0, -0.43, 0]} castShadow>
              <meshPhysicalMaterial {...shellMatProps} />
            </mesh>
          </group>
        </group>
        <group ref={rHipRef} position={[-hipX, -0.06, 0]}>
          <mesh geometry={bank.thigh.geometry} scale={[limbGirth, 1, limbGirth]} castShadow>
            <meshPhysicalMaterial {...shellMatProps} />
          </mesh>
          <group ref={rKneeRef} position={[0, -0.43, 0]}>
            <mesh geometry={bank.calf.geometry} scale={[limbGirth, 1, limbGirth]} castShadow>
              <meshPhysicalMaterial {...shellMatProps} />
            </mesh>
            <mesh geometry={bank.foot.geometry} position={[0, -0.43, 0]} castShadow>
              <meshPhysicalMaterial {...shellMatProps} />
            </mesh>
          </group>
        </group>

        {/* === 2. Lumbar Lower (L5-L3) === */}
        <group ref={lumbarLowRef} position={[0, 0.06, 0]}>
          <mesh ref={lumbarMeshRef} geometry={bank.lumbar.geometry} scale={[girthScale, 1, girthScale]} castShadow>
            <meshPhysicalMaterial {...shellMatProps} />
          </mesh>
          {organOpacity > 0.02 && (
            <LowerVisceralOrgans organs={step.organs} opacity={organOpacity} />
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
              <mesh geometry={bank.thorax.geometry} scale={[girthScale, 1, girthScale]} castShadow>
                <meshPhysicalMaterial {...shellMatProps} />
              </mesh>
              {organOpacity > 0.02 && (
                <UpperVisceralOrgans organs={step.organs} opacity={organOpacity} />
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
                    <torusGeometry args={[0.126, 0.0055, 8, 28]} />
                    <meshStandardMaterial
                      color="#d2dfec"
                      roughness={0.45}
                      transparent
                      opacity={skeletonOpacity * 0.55}
                    />
                  </mesh>
                ))}
                {/* Sternum */}
                <mesh position={[0, 0.095, 0.095 * girthScale]} rotation={[-0.08, 0, 0]}>
                  <boxGeometry args={[0.026, 0.14, 0.01]} />
                  <meshStandardMaterial
                    color="#d8e3ee"
                    roughness={0.4}
                    transparent
                    opacity={skeletonOpacity * 0.6}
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

                  {/* Subtle glowing posterior Trapezius Muscle Ribbons */}
                  <mesh
                    position={[0.072, 0.072, -0.058]}
                    rotation={[0.2, 0.25, 0.68]}
                  >
                    <capsuleGeometry args={[0.022, 0.115, 6, 12]} />
                    <meshStandardMaterial
                      ref={trapBandMatRef}
                      color={getBioThermalHex(step.trapeziusLoad)}
                      emissive={getBioThermalHex(step.trapeziusLoad)}
                      emissiveIntensity={0.45}
                      roughness={0.35}
                      transparent
                      opacity={Math.min(0.92, skeletonOpacity * 0.78)}
                    />
                  </mesh>
                  <mesh
                    position={[-0.072, 0.072, -0.058]}
                    rotation={[0.2, -0.25, -0.68]}
                  >
                    <capsuleGeometry args={[0.022, 0.115, 6, 12]} />
                    <meshStandardMaterial
                      color={getBioThermalHex(step.trapeziusLoad)}
                      emissive={getBioThermalHex(step.trapeziusLoad)}
                      emissiveIntensity={0.45}
                      roughness={0.35}
                      transparent
                      opacity={Math.min(0.92, skeletonOpacity * 0.78)}
                    />
                  </mesh>

                  {/* Left / Right Clavicle -> Shoulder -> Arm */}
                  <group ref={lClavicleRef} position={[0.025, 0.035, 0.01]}>
                    {/* Clavicle bone */}
                    <mesh position={[shoulderX * 0.45, 0.02, 0.02]} rotation={[0, 0, Math.PI / 2 - 0.06]}>
                      <cylinderGeometry args={[0.007, 0.008, shoulderX * 0.9, 8]} />
                      <meshStandardMaterial color="#dce5ef" transparent opacity={skeletonOpacity * 0.85} />
                    </mesh>
                    <group ref={lUpperArmRef} position={[shoulderX - 0.025, 0, -0.01]}>
                      <mesh geometry={bank.upperArm.geometry} scale={[limbGirth, 1, limbGirth]} castShadow>
                        <meshPhysicalMaterial {...shellMatProps} />
                      </mesh>
                      <group ref={lForearmRef} position={[0, -0.29, 0]}>
                        <mesh geometry={bank.forearm.geometry} scale={[limbGirth, 1, limbGirth]} castShadow>
                          <meshPhysicalMaterial {...shellMatProps} />
                        </mesh>
                        <mesh geometry={bank.hand.geometry} position={[0, -0.245, 0]}>
                          <meshPhysicalMaterial {...shellMatProps} />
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
                      <mesh geometry={bank.upperArm.geometry} scale={[limbGirth, 1, limbGirth]} castShadow>
                        <meshPhysicalMaterial {...shellMatProps} />
                      </mesh>
                      <group ref={rForearmRef} position={[0, -0.29, 0]}>
                        <mesh geometry={bank.forearm.geometry} scale={[limbGirth, 1, limbGirth]} castShadow>
                          <meshPhysicalMaterial {...shellMatProps} />
                        </mesh>
                        <mesh geometry={bank.hand.geometry} position={[0, -0.245, 0]}>
                          <meshPhysicalMaterial {...shellMatProps} />
                        </mesh>
                      </group>
                    </group>
                  </group>

                  {/* === 7. Cervical Lower (C7-C4) === */}
                  <group ref={cervicalLowRef} position={[0, 0.095, -0.01]}>
                    <mesh geometry={bank.neck.geometry} castShadow>
                      <meshPhysicalMaterial {...shellMatProps} />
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

                      {/* === 9. Head Node === */}
                      <group ref={headRef} position={[0, 0.056, 0.008]}>
                        <mesh geometry={bank.head.geometry} castShadow>
                          <meshPhysicalMaterial {...shellMatProps} />
                        </mesh>
                        {/* Subtle visor/eye plane for clear forward gaze orientation */}
                        <mesh position={[0, 0.106, 0.088]} rotation={[0, 0, 0]}>
                          <boxGeometry args={[0.078, 0.012, 0.010]} />
                          <meshStandardMaterial
                            color="#e2eef8"
                            emissive={step.drowsiness > 50 ? '#df9e28' : '#3ca48f'}
                            emissiveIntensity={0.45}
                            roughness={0.2}
                            transparent
                            opacity={0.75}
                          />
                        </mesh>

                        {/* Downward Cervical Load Force Vector (aligned vertically with world gravity) */}
                        <group ref={headForceGroupRef} position={[0, 0.08, 0.11]} visible={layerMode !== 'organs'}>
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
    // Minimal anthropometric height scale column (140 ~ 210 cm)
    return (
      <group position={[-0.62, 0, -0.05]}>
        <mesh position={[0, 1.05, 0]}>
          <boxGeometry args={[0.018, 2.1, 0.018]} />
          <meshStandardMaterial color="#3b4658" metalness={0.4} roughness={0.5} />
        </mesh>
        {[1.4, 1.6, 1.8, 2.0].map((y) => (
          <mesh key={y} position={[0.045, y, 0]}>
            <boxGeometry args={[0.08, 0.004, 0.012]} />
            <meshStandardMaterial color="#58677e" />
          </mesh>
        ))}
        {/* Live crown marker synced to user heightCm */}
        <mesh position={[0.31, heightM, 0]}>
          <boxGeometry args={[0.62, 0.006, 0.016]} />
          <meshStandardMaterial color="#3ca48f" emissive="#2b8396" emissiveIntensity={0.55} />
        </mesh>
      </group>
    );
  }

  return (
    <group>
      {/* Minimal frosted ergonomic chair */}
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

      {/* Hide desk/monitor when in organs X-ray view so internal organs are never occluded */}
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
}: {
  preset: CameraPreset;
  postureMode: BodyPostureMode;
}) {
  const { camera } = useThree();
  const controlsRef = useRef<any>(null);
  const initialPose = useMemo(() => getCameraPose(preset, postureMode), []);
  const goalPos = useRef(new THREE.Vector3(...initialPose.pos));
  const goalTarget = useRef(new THREE.Vector3(...initialPose.target));
  const animating = useRef(false);
  const initializedRef = useRef(false);

  useEffect(() => {
    const p = getCameraPose(preset, postureMode);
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
  }, [preset, postureMode, camera]);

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
      minDistance={0.95}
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
  onCameraPresetChange,
  onLayerModeChange,
  onPostureModeChange,
}) => {
  const neckColor = getBioThermalHex(step.cervicalLoad);
  const trapColor = getBioThermalHex(step.trapeziusLoad);
  const lumbarColor = getBioThermalHex(step.lumbarLoad);

  return (
    <section className="viewport-stage" aria-label="3D 인체 디지털 트윈 뷰포트">
      {/* Top Overlay Toolbar */}
      <div className="vp-top-bar">
        <div className="vp-btn-group" role="group" aria-label="카메라 프리셋">
          {(Object.keys(CAMERA_PRESETS) as CameraPreset[]).map((key) => (
            <button
              key={key}
              id={`cam-preset-${key}`}
              type="button"
              className={`vp-chip ${cameraPreset === key ? 'is-active' : ''}`}
              onClick={() => onCameraPresetChange(key)}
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
            id="posture-seated"
            type="button"
            className={`vp-chip ${postureMode === 'seated' ? 'is-active' : ''}`}
            onClick={() => onPostureModeChange('seated')}
          >
            데스크 착석
          </button>
          <button
            id="posture-standing"
            type="button"
            className={`vp-chip ${postureMode === 'standing' ? 'is-active' : ''}`}
            onClick={() => onPostureModeChange('standing')}
          >
            직립 체형
          </button>
        </div>
      </div>

      {/* Mode Badge (Top Left under bar) */}
      <div className="vp-status-pill">
        <span className="vp-clock tabular">{step.clockLabel}</span>
        <span className="vp-sep" />
        <span>{isLiveOverride ? '실시간 직접 조작' : step.isSleeping ? '수면 회복 구간' : '타임라인 동기화'}</span>
      </div>

      {/* 3D Canvas */}
      <div className="vp-canvas-wrap">
        <CanvasErrorBoundary>
          <Canvas
            shadows
            dpr={[1, 2]}
            camera={{ position: getCameraPose(cameraPreset, postureMode).pos, fov: 36, near: 0.1, far: 25 }}
            gl={{ antialias: true, powerPreference: 'high-performance' }}
          >
            <color attach="background" args={['#141923']} />
            <fog attach="fog" args={['#141923', 4.8, 10.5]} />

            {/* Studio lighting rig */}
            <ambientLight intensity={0.48} color="#dce7f5" />
            <hemisphereLight args={['#c8daf2', '#1c2432', 0.65]} />
            <directionalLight
              position={[3.2, 4.4, 2.8]}
              intensity={1.75}
              color="#fff8f0"
              castShadow
              shadow-mapSize={[1024, 1024]}
            />
            <directionalLight position={[-2.8, 2.2, -2.5]} intensity={0.9} color="#79b8d4" />
            <pointLight position={[0, 1.5, -1.5]} intensity={0.55} color="#4aa6b8" distance={5} />

            {/* Minimal matte studio floor disc (no grid cliché) */}
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
              <circleGeometry args={[2.1, 64]} />
              <meshStandardMaterial color="#19202d" roughness={0.86} metalness={0.08} />
            </mesh>
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]}>
              <ringGeometry args={[1.05, 1.07, 64]} />
              <meshBasicMaterial color="#2f3b50" transparent opacity={0.55} />
            </mesh>

            <ContactShadows
              position={[0, 0.004, 0]}
              opacity={0.48}
              scale={4.2}
              blur={2.2}
              far={2.6}
              color="#070a10"
            />

            <WorkstationProps postureMode={postureMode} heightCm={profile.heightCm} layerMode={layerMode} />
            <AnatomicalRig
              profile={profile}
              calibration={calibration}
              step={step}
              layerMode={layerMode}
              postureMode={postureMode}
            />
            <CameraController preset={cameraPreset} postureMode={postureMode} />
          </Canvas>
        </CanvasErrorBoundary>
      </div>

      {/* Bottom Live Readout & Heatmap Legend */}
      <div className="vp-bottom-hud">
        {layerMode === 'organs' ? (
          <div className="vp-readout-grid">
            <div className="vp-metric">
              <span className="vp-metric-label">심박수</span>
              <strong className="vp-metric-val tabular" style={{ color: '#ff6b7a' }}>
                {step.organs.heartRateBpm}
                <small> bpm</small>
              </strong>
              <span className="vp-metric-sub tabular">체온 {step.organs.bodyTempDeltaC >= 0 ? '+' : ''}{step.organs.bodyTempDeltaC.toFixed(2)}°C</span>
            </div>
            <div className="vp-metric">
              <span className="vp-metric-label">위 팽만 / 연동</span>
              <strong className="vp-metric-val tabular" style={{ color: '#f29e61' }}>
                {Math.round(step.organs.stomachFillPct)}%
              </strong>
              <span className="vp-metric-sub tabular">{step.organs.stomachMotilityCpm.toFixed(1)} cpm · 위산 {Math.round(step.organs.stomachAcidLoad)}</span>
            </div>
            <div className="vp-metric">
              <span className="vp-metric-label">간 · 담낭 부하</span>
              <strong className="vp-metric-val tabular" style={{ color: getBioThermalHex(step.organs.liverMetabolicLoad) }}>
                {Math.round(step.organs.liverMetabolicLoad)}
              </strong>
              <span className="vp-metric-sub tabular">담낭 수축 {Math.round(step.organs.gallbladderContraction)}%</span>
            </div>
            <div className="vp-metric">
              <span className="vp-metric-label">내장 혈류 집중</span>
              <strong className="vp-metric-val tabular">
                {step.organs.splanchnicBloodFlowPct.toFixed(1)}
                <small>%</small>
              </strong>
              <span className="vp-metric-sub tabular">혈당 {Math.round(step.glucoseMgDl)} mg/dL</span>
            </div>
            <div className="vp-metric">
              <span className="vp-metric-label">복부 팽만도</span>
              <strong className="vp-metric-val tabular" style={{ color: getBioThermalHex(step.organs.abdominalBloatingPct) }}>
                {Math.round(step.organs.abdominalBloatingPct)}%
              </strong>
              <span className="vp-metric-sub tabular">신장 여과 {Math.round(step.organs.kidneyFiltrationLoad)}</span>
            </div>
          </div>
        ) : (
          <div className="vp-readout-grid">
            <div className="vp-metric">
              <span className="vp-metric-label">경추 전방 각도</span>
              <strong className="vp-metric-val tabular" style={{ color: neckColor }}>
                {step.effectiveNeckAngleDeg.toFixed(1)}°
              </strong>
              <span className="vp-metric-sub tabular">유효하중 {step.effectiveHeadWeightKg.toFixed(1)} kg</span>
            </div>
            <div className="vp-metric">
              <span className="vp-metric-label">승모근 부하</span>
              <strong className="vp-metric-val tabular" style={{ color: trapColor }}>
                {Math.round(step.trapeziusLoad)}
              </strong>
              <span className="vp-metric-sub">지수 / 100</span>
            </div>
            <div className="vp-metric">
              <span className="vp-metric-label">요추 부하</span>
              <strong className="vp-metric-val tabular" style={{ color: lumbarColor }}>
                {Math.round(step.lumbarLoad)}
              </strong>
              <span className="vp-metric-sub tabular">골반 {step.pelvicTiltDeg.toFixed(0)}°</span>
            </div>
            <div className="vp-metric">
              <span className="vp-metric-label">혈당 / 카페인</span>
              <strong className="vp-metric-val tabular">
                {Math.round(step.glucoseMgDl)}
                <small> mg/dL</small>
              </strong>
              <span className="vp-metric-sub tabular">카페인 {Math.round(step.caffeinePlasmaMg)} mg</span>
            </div>
            <div className="vp-metric">
              <span className="vp-metric-label">집중력 / 각성</span>
              <strong className="vp-metric-val tabular">
                {Math.round(step.focusScore)}
                <small> / 100</small>
              </strong>
              <span className="vp-metric-sub tabular">교감신경 {Math.round(step.sympathetic)}</span>
            </div>
          </div>
        )}

        <div className="vp-legend" aria-label="부하 히트맵 범례">
          <span>안정</span>
          <div className="vp-legend-bar" />
          <span>과부하</span>
          <span className="vp-hint">드래그 회전 · 휠 확대</span>
        </div>
      </div>
    </section>
  );
};
