import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import {
  createBloodFlowMaterial,
  createPeristalticTubeData,
  getProceduralTissueTextures,
  updatePeristalticTube,
} from '../../lib/organShaders';
import type { InspectableOrganId, OrganMetricsState } from '../../types/simulator';

interface VisceralProps {
  organs: OrganMetricsState;
  opacity: number;
  selectedOrgan: InspectableOrganId | null;
  onSelectOrgan: (id: InspectableOrganId) => void;
  onHoverOrgan: (id: InspectableOrganId | null) => void;
}

const COLOR_STOMACH_CALM = new THREE.Color('#cf7682');
const COLOR_STOMACH_ACID = new THREE.Color('#ef3f2a');
const COLOR_LIVER_CALM = new THREE.Color('#7c3834');
const COLOR_LIVER_LOAD = new THREE.Color('#df5426');
const COLOR_GB_CALM = new THREE.Color('#278c70');
const COLOR_GB_ACTIVE = new THREE.Color('#34e89e');
const COLOR_PANCREAS_CALM = new THREE.Color('#b68c44');
const COLOR_PANCREAS_ACTIVE = new THREE.Color('#f7be34');
const COLOR_HEART_BASE = new THREE.Color('#b02c3e');
const COLOR_HEART_PULSE = new THREE.Color('#ff4c65');
const COLOR_KIDNEY_CALM = new THREE.Color('#7c3e46');
const COLOR_KIDNEY_LOAD = new THREE.Color('#ec7728');
const COLOR_SI_CALM = new THREE.Color('#cb8872');
const COLOR_SI_ACTIVE = new THREE.Color('#f18e4f');
const COLOR_COLON_CALM = new THREE.Color('#8e6c65');
const COLOR_COLON_ACTIVE = new THREE.Color('#d28d54');
const COLOR_GERD = new THREE.Color('#ff5d22');
const SCRATCH = new THREE.Color();

function makePickHandlers(
  id: InspectableOrganId,
  onSelect: (id: InspectableOrganId) => void,
  onHover: (id: InspectableOrganId | null) => void,
) {
  return {
    onClick: (e: ThreeEvent<MouseEvent>) => {
      e.stopPropagation();
      onSelect(id);
    },
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      onHover(id);
      if (typeof document !== 'undefined') document.body.style.cursor = 'pointer';
    },
    onPointerOut: () => {
      onHover(null);
      if (typeof document !== 'undefined') document.body.style.cursor = '';
    },
  };
}

/**
 * Mounted inside `thoracicLowRef` so upper visceral organs, lungs, diaphragm & aorta
 * stay anatomically locked to the ribcage during posture bending.
 */
export const UpperVisceralOrgans: React.FC<VisceralProps> = ({
  organs,
  opacity,
  selectedOrgan,
  onSelectOrgan,
  onHoverOrgan,
}) => {
  const textures = useMemo(() => getProceduralTissueTextures(), []);

  const heartGroupRef = useRef<THREE.Group>(null);
  const heartMatRef = useRef<THREE.MeshPhysicalMaterial>(null);
  const lungsGroupRef = useRef<THREE.Group>(null);
  const diaphragmRef = useRef<THREE.Mesh>(null);

  const stomachGroupRef = useRef<THREE.Group>(null);
  const stomachMatRef = useRef<THREE.MeshPhysicalMaterial>(null);

  const liverMatRef = useRef<THREE.MeshPhysicalMaterial>(null);
  const liverGroupRef = useRef<THREE.Group>(null);
  const gbGroupRef = useRef<THREE.Group>(null);
  const gbMatRef = useRef<THREE.MeshPhysicalMaterial>(null);
  const pancreasMatRef = useRef<THREE.MeshPhysicalMaterial>(null);
  const pancreasGroupRef = useRef<THREE.Group>(null);
  const esoBolusRef = useRef<THREE.Mesh>(null);
  const gerdRingRef = useRef<THREE.Mesh>(null);
  const gerdMatRef = useRef<THREE.MeshStandardMaterial>(null);

  const phaseRef = useRef({
    heart: 0,
    breath: 0,
    stomach: 0,
    eso: 0,
    gb: 0,
    gerd: 0,
    vesselTime: 0,
  });

  const {
    esoCurve,
    esoGeo,
    stomachData,
    carotidGeo,
    aortaGeo,
    portalGeo,
    arteryMat,
    carotidMat,
    portalMat,
  } = useMemo(() => {
    const esoC = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.0, 0.34, -0.025),
      new THREE.Vector3(0.0, 0.23, -0.018),
      new THREE.Vector3(0.008, 0.14, 0.005),
      new THREE.Vector3(0.022, 0.075, 0.024),
    ]);
    const esoG = new THREE.TubeGeometry(esoC, 22, 0.0105, 10, false);

    // Anatomical J-shaped stomach with realistic variable diameter (wide fundus -> narrow pylorus)
    const stC = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.020, 0.078, 0.024), // cardia
      new THREE.Vector3(0.056, 0.094, 0.028), // fundus dome
      new THREE.Vector3(0.074, 0.052, 0.036), // greater curvature body
      new THREE.Vector3(0.058, 0.002, 0.042), // lower body
      new THREE.Vector3(0.016, -0.009, 0.038), // antrum
      new THREE.Vector3(-0.018, 0.012, 0.028), // pylorus -> duodenum
    ]);
    const stData = createPeristalticTubeData(stC, 36, 16, (u) => {
      if (u < 0.22) return 0.018 + (u / 0.22) * 0.018;
      if (u < 0.65) return 0.036 - (u - 0.22) * 0.014;
      return Math.max(0.012, 0.030 - ((u - 0.65) / 0.35) * 0.018);
    });

    // Major vascular tree
    const aortaC = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.022, 0.195, 0.030),
      new THREE.Vector3(0.008, 0.232, 0.012),
      new THREE.Vector3(-0.008, 0.205, -0.016),
      new THREE.Vector3(-0.006, 0.090, -0.022),
      new THREE.Vector3(-0.006, -0.020, -0.020),
    ]);
    const aoG = new THREE.TubeGeometry(aortaC, 26, 0.0072, 8, false);

    // Carotid upward branch (brain perfusion)
    const carC = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.008, 0.232, 0.012),
      new THREE.Vector3(0.020, 0.295, 0.004),
      new THREE.Vector3(0.022, 0.375, 0.002),
    ]);
    const carG = new THREE.TubeGeometry(carC, 14, 0.0048, 8, false);

    // Portal vein -> Liver (intensifies sharply after meal!)
    const porC = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.004, -0.025, 0.022),
      new THREE.Vector3(-0.018, 0.018, 0.030),
      new THREE.Vector3(-0.044, 0.062, 0.034),
    ]);
    const porG = new THREE.TubeGeometry(porC, 16, 0.0062, 8, false);

    const artM = createBloodFlowMaterial('#8f2432', '#ff5264');
    const carM = createBloodFlowMaterial('#7d2434', '#ff7080');
    const porM = createBloodFlowMaterial('#3f3b6e', '#d95848');

    return {
      esoCurve: esoC,
      esoGeo: esoG,
      stomachData: stData,
      carotidGeo: carG,
      aortaGeo: aoG,
      portalGeo: porG,
      arteryMat: artM,
      carotidMat: carM,
      portalMat: porM,
    };
  }, []);

  useEffect(() => {
    return () => {
      esoGeo.dispose();
      stomachData.geometry.dispose();
      carotidGeo.dispose();
      aortaGeo.dispose();
      portalGeo.dispose();
      arteryMat.dispose();
      carotidMat.dispose();
      portalMat.dispose();
    };
  }, [esoGeo, stomachData, carotidGeo, aortaGeo, portalGeo, arteryMat, carotidMat, portalMat]);

  const tmpPos = useMemo(() => new THREE.Vector3(), []);

  useFrame((_, delta) => {
    const dt = Math.min(0.05, delta);
    const ph = phaseRef.current;
    const splanchnicNorm = Math.min(1, Math.max(0, (organs.splanchnicBloodFlowPct - 18) / 22));

    // 1. Heart lub-dub beat
    const bps = Math.max(0.7, organs.heartRateBpm / 60);
    ph.heart = (ph.heart + dt * bps) % 1;
    const lub = Math.exp(-Math.pow((ph.heart - 0.14) / 0.055, 2));
    const dub = 0.62 * Math.exp(-Math.pow((ph.heart - 0.34) / 0.05, 2));
    const beat = lub + dub;
    if (heartGroupRef.current) {
      const s = 1 + beat * 0.11;
      heartGroupRef.current.scale.set(s, s, s);
    }
    if (heartMatRef.current) {
      const selBoost = selectedOrgan === 'heart' ? 0.35 : 0;
      heartMatRef.current.color.copy(COLOR_HEART_BASE).lerp(COLOR_HEART_PULSE, beat * 0.7);
      heartMatRef.current.emissive.copy(COLOR_HEART_PULSE);
      heartMatRef.current.emissiveIntensity = 0.14 + beat * 0.62 + selBoost;
    }

    // 2. Lungs & Diaphragm breathing excursion (restricted when stomach/IAP are high!)
    const respHz = Math.max(0.14, organs.respiratoryRateBpm / 60);
    ph.breath = (ph.breath + dt * respHz) % 1;
    const breathWave = 0.5 + 0.5 * Math.sin(ph.breath * Math.PI * 2);
    const excNorm = organs.diaphragmExcursionPct / 100;
    if (lungsGroupRef.current) {
      const lx = 1 + breathWave * 0.055 * excNorm;
      const ly = 1 + breathWave * 0.045 * excNorm;
      lungsGroupRef.current.scale.set(lx, ly, lx);
    }
    if (diaphragmRef.current) {
      diaphragmRef.current.position.y = 0.105 - breathWave * 0.018 * excNorm;
    }

    // 3. Blood flow shaders (shift intensity toward portal/splanchnic after eating)
    ph.vesselTime += dt;
    const flowSpeed = 3.2 + (organs.heartRateBpm - 55) * 0.065;
    arteryMat.uniforms.uTime.value = ph.vesselTime;
    arteryMat.uniforms.uSpeed.value = flowSpeed;
    arteryMat.uniforms.uIntensity.value = 0.55 + splanchnicNorm * 0.55;
    arteryMat.uniforms.uOpacity.value = Math.min(0.95, opacity * 0.9);

    carotidMat.uniforms.uTime.value = ph.vesselTime;
    carotidMat.uniforms.uSpeed.value = flowSpeed;
    // Slight relative dip in carotid brilliance when splanchnic bed steals blood postprandially
    carotidMat.uniforms.uIntensity.value = Math.max(0.28, 0.72 - splanchnicNorm * 0.34);
    carotidMat.uniforms.uOpacity.value = Math.min(0.9, opacity * 0.72);

    portalMat.uniforms.uTime.value = ph.vesselTime;
    portalMat.uniforms.uSpeed.value = 2.4 + splanchnicNorm * 3.8;
    portalMat.uniforms.uIntensity.value = 0.35 + splanchnicNorm * 0.9;
    portalMat.uniforms.uOpacity.value = Math.min(0.95, opacity * 0.92);

    // 4. Esophagus bolus drop
    const esoActive = organs.bolusStage === 'esophagus' || organs.stomachFillPct > 8;
    ph.eso = (ph.eso + dt * (organs.bolusStage === 'esophagus' ? 0.85 : 0.38)) % 1;
    if (esoBolusRef.current) {
      esoBolusRef.current.visible = esoActive;
      esoCurve.getPointAt(ph.eso, tmpPos);
      esoBolusRef.current.position.copy(tmpPos);
      esoBolusRef.current.scale.setScalar(organs.bolusStage === 'esophagus' ? 1.2 : 0.68);
    }

    // 5. Real vertex-level Stomach peristalsis (tube walls pinch & propagate!)
    const stFreq = Math.max(0.28, (organs.stomachMotilityCpm / 60) * 14);
    ph.stomach = (ph.stomach + dt * stFreq) % 1;
    const fillScale = 0.85 + (organs.stomachFillPct / 100) * 0.38;
    const waveAmp = 0.04 + (organs.stomachFillPct / 100) * 0.16;
    updatePeristalticTube(stomachData, ph.stomach, waveAmp, 2.2, 0, fillScale);

    if (stomachMatRef.current) {
      const acidNorm = Math.min(1, organs.stomachAcidLoad / 100);
      const selBoost = selectedOrgan === 'stomach' ? 0.32 : 0;
      SCRATCH.copy(COLOR_STOMACH_CALM).lerp(COLOR_STOMACH_ACID, acidNorm);
      stomachMatRef.current.color.copy(SCRATCH);
      stomachMatRef.current.emissive.copy(SCRATCH);
      stomachMatRef.current.emissiveIntensity = 0.1 + acidNorm * 0.58 + selBoost;
    }

    // 6. GERD acid reflux warning glow at LES (lower esophageal sphincter)
    const gerdActive = organs.gerdRefluxRisk > 32;
    ph.gerd = (ph.gerd + dt * 1.15) % 1;
    if (gerdRingRef.current && gerdMatRef.current) {
      gerdRingRef.current.visible = gerdActive;
      if (gerdActive) {
        const u = 0.96 - ph.gerd * 0.42; // travels UPWARD into esophagus
        esoCurve.getPointAt(u, tmpPos);
        gerdRingRef.current.position.copy(tmpPos);
        const strength = Math.min(1, (organs.gerdRefluxRisk - 32) / 55);
        gerdRingRef.current.scale.setScalar(0.8 + strength * 0.65);
        gerdMatRef.current.color.copy(COLOR_GERD);
        gerdMatRef.current.opacity = opacity * strength * (1 - ph.gerd * 0.65);
      }
    }

    // 7. Liver glow & slight engorgement
    const liverNorm = Math.min(1, organs.liverMetabolicLoad / 100);
    if (liverMatRef.current) {
      const selBoost = selectedOrgan === 'liver' ? 0.3 : 0;
      SCRATCH.copy(COLOR_LIVER_CALM).lerp(COLOR_LIVER_LOAD, liverNorm);
      liverMatRef.current.color.copy(SCRATCH);
      liverMatRef.current.emissive.copy(SCRATCH);
      liverMatRef.current.emissiveIntensity =
        0.08 + liverNorm * 0.52 + (liverNorm > 0.55 ? Math.sin(ph.heart * Math.PI * 2) * 0.1 : 0) + selBoost;
    }
    if (liverGroupRef.current) {
      const ls = 1 + liverNorm * 0.075;
      liverGroupRef.current.scale.set(ls, ls, ls);
    }

    // 8. Gallbladder CCK contraction squeeze
    const gbNorm = Math.min(1, organs.gallbladderContraction / 100);
    ph.gb = (ph.gb + dt * (0.6 + gbNorm * 1.4)) % 1;
    if (gbGroupRef.current) {
      const squeeze = 1 - gbNorm * (0.28 + 0.18 * Math.sin(ph.gb * Math.PI * 2));
      gbGroupRef.current.scale.set(squeeze, 1 + (1 - squeeze) * 0.35, squeeze);
    }
    if (gbMatRef.current) {
      const selBoost = selectedOrgan === 'gallbladder' ? 0.35 : 0;
      SCRATCH.copy(COLOR_GB_CALM).lerp(COLOR_GB_ACTIVE, gbNorm);
      gbMatRef.current.color.copy(SCRATCH);
      gbMatRef.current.emissive.copy(SCRATCH);
      gbMatRef.current.emissiveIntensity = 0.14 + gbNorm * 0.72 + selBoost;
    }

    // 9. Pancreas enzyme/insulin secretion pulse
    const pancNorm = Math.min(1, organs.pancreasSecretion / 100);
    if (pancreasMatRef.current) {
      const selBoost = selectedOrgan === 'pancreas' ? 0.35 : 0;
      SCRATCH.copy(COLOR_PANCREAS_CALM).lerp(COLOR_PANCREAS_ACTIVE, pancNorm);
      pancreasMatRef.current.color.copy(SCRATCH);
      pancreasMatRef.current.emissive.copy(SCRATCH);
      pancreasMatRef.current.emissiveIntensity =
        0.12 + pancNorm * 0.68 * (0.82 + 0.18 * Math.sin(ph.stomach * Math.PI * 4)) + selBoost;
    }
    if (pancreasGroupRef.current) {
      const ps = 1 + pancNorm * 0.08;
      pancreasGroupRef.current.scale.set(ps, ps, ps);
    }
  });

  const lungHighlight = selectedOrgan === 'lungs' ? 0.32 : 0;

  return (
    <group>
      {/* Animated Major Vascular Tree */}
      <mesh geometry={aortaGeo} material={arteryMat} />
      <mesh geometry={carotidGeo} material={carotidMat} />
      <mesh geometry={portalGeo} material={portalMat} />

      {/* Lungs (translucent rose-slate flanking heart) */}
      <group ref={lungsGroupRef} {...makePickHandlers('lungs', onSelectOrgan, onHoverOrgan)}>
        {/* Right Lung (patient right = -X, 3 lobes impression) */}
        <mesh position={[-0.072, 0.185, 0.01]} scale={[0.92, 1.25, 0.85]}>
          <sphereGeometry args={[0.056, 20, 16]} />
          <meshPhysicalMaterial
            color="#a97b84"
            emissive="#d98998"
            emissiveIntensity={0.08 + lungHighlight}
            roughness={0.55}
            bumpMap={textures.serosaBumpMap}
            bumpScale={0.002}
            transparent
            opacity={opacity * (selectedOrgan === 'lungs' ? 0.56 : 0.28)}
            depthWrite={false}
          />
        </mesh>
        {/* Left Lung (patient left = +X, slightly indented for heart) */}
        <mesh position={[0.076, 0.188, 0.006]} scale={[0.84, 1.22, 0.82]}>
          <sphereGeometry args={[0.054, 20, 16]} />
          <meshPhysicalMaterial
            color="#a97b84"
            emissive="#d98998"
            emissiveIntensity={0.08 + lungHighlight}
            roughness={0.55}
            bumpMap={textures.serosaBumpMap}
            bumpScale={0.002}
            transparent
            opacity={opacity * (selectedOrgan === 'lungs' ? 0.56 : 0.28)}
            depthWrite={false}
          />
        </mesh>
      </group>

      {/* Breathing Dome Diaphragm */}
      <mesh ref={diaphragmRef} position={[0, 0.105, 0.012]} scale={[1.38, 0.34, 0.86]}>
        <sphereGeometry args={[0.082, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshPhysicalMaterial
          color="#a85f66"
          roughness={0.48}
          transparent
          opacity={opacity * 0.26}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Esophagus & descending food bolus + GERD reflux indicator */}
      <mesh geometry={esoGeo}>
        <meshPhysicalMaterial
          color="#d9a1a4"
          roughness={0.42}
          clearcoat={0.4}
          transparent
          opacity={opacity * 0.68}
        />
      </mesh>
      <mesh ref={esoBolusRef}>
        <sphereGeometry args={[0.013, 12, 12]} />
        <meshStandardMaterial
          color="#ffd166"
          emissive="#ff9f1c"
          emissiveIntensity={0.95}
          transparent
          opacity={opacity}
        />
      </mesh>
      <mesh ref={gerdRingRef} visible={false}>
        <sphereGeometry args={[0.016, 12, 12]} />
        <meshStandardMaterial
          ref={gerdMatRef}
          color="#ff5d22"
          emissive="#ff3b14"
          emissiveIntensity={1.2}
          transparent
          opacity={0}
          depthWrite={false}
        />
      </mesh>

      {/* Heart (patient's left = +X) */}
      <group
        ref={heartGroupRef}
        position={[0.032, 0.178, 0.036]}
        {...makePickHandlers('heart', onSelectOrgan, onHoverOrgan)}
      >
        <mesh rotation={[0.18, 0.1, -0.32]}>
          <capsuleGeometry args={[0.029, 0.024, 12, 18]} />
          <meshPhysicalMaterial
            ref={heartMatRef}
            color="#b02c3e"
            emissive="#ff4c65"
            emissiveIntensity={0.28}
            roughness={0.28}
            clearcoat={0.75}
            clearcoatRoughness={0.18}
            bumpMap={textures.muscleFiberMap}
            bumpScale={0.0025}
            transparent
            opacity={opacity}
          />
        </mesh>
      </group>

      {/* Liver (patient's right = -X) */}
      <group
        ref={liverGroupRef}
        position={[-0.044, 0.068, 0.032]}
        {...makePickHandlers('liver', onSelectOrgan, onHoverOrgan)}
      >
        <mesh rotation={[0.08, 0.18, -0.18]} scale={[1.38, 0.72, 0.95]}>
          <sphereGeometry args={[0.048, 22, 18]} />
          <meshPhysicalMaterial
            ref={liverMatRef}
            color="#7c3834"
            emissive="#df5426"
            emissiveIntensity={0.12}
            roughness={0.26}
            clearcoat={0.72}
            clearcoatRoughness={0.16}
            bumpMap={textures.serosaBumpMap}
            bumpScale={0.0022}
            transparent
            opacity={opacity * 0.94}
          />
        </mesh>
        <mesh position={[0.042, 0.012, 0.006]} rotation={[0, 0, -0.25]} scale={[0.92, 0.56, 0.78]}>
          <sphereGeometry args={[0.034, 18, 14]} />
          <meshPhysicalMaterial
            color="#8a4038"
            roughness={0.28}
            clearcoat={0.68}
            bumpMap={textures.serosaBumpMap}
            bumpScale={0.002}
            transparent
            opacity={opacity * 0.9}
          />
        </mesh>
      </group>

      {/* Gallbladder */}
      <group
        ref={gbGroupRef}
        position={[-0.046, 0.025, 0.056]}
        {...makePickHandlers('gallbladder', onSelectOrgan, onHoverOrgan)}
      >
        <mesh rotation={[0.25, 0, 0.25]}>
          <capsuleGeometry args={[0.0115, 0.019, 10, 14]} />
          <meshPhysicalMaterial
            ref={gbMatRef}
            color="#278c70"
            emissive="#34e89e"
            emissiveIntensity={0.3}
            roughness={0.24}
            clearcoat={0.75}
            transparent
            opacity={opacity}
          />
        </mesh>
      </group>

      {/* Stomach with live vertex-deforming peristalsis */}
      <group ref={stomachGroupRef} {...makePickHandlers('stomach', onSelectOrgan, onHoverOrgan)}>
        <mesh geometry={stomachData.geometry}>
          <meshPhysicalMaterial
            ref={stomachMatRef}
            color="#cf7682"
            emissive="#ef3f2a"
            emissiveIntensity={0.18}
            roughness={0.28}
            clearcoat={0.65}
            clearcoatRoughness={0.18}
            bumpMap={textures.serosaBumpMap}
            bumpScale={0.0025}
            transparent
            opacity={opacity * 0.96}
          />
        </mesh>
      </group>

      {/* Pancreas */}
      <group
        ref={pancreasGroupRef}
        position={[0.016, 0.008, 0.004]}
        rotation={[0, 0.1, 0.14]}
        {...makePickHandlers('pancreas', onSelectOrgan, onHoverOrgan)}
      >
        <mesh>
          <capsuleGeometry args={[0.014, 0.088, 10, 14]} />
          <meshPhysicalMaterial
            ref={pancreasMatRef}
            color="#b68c44"
            emissive="#f7be34"
            emissiveIntensity={0.24}
            roughness={0.36}
            clearcoat={0.48}
            bumpMap={textures.serosaBumpMap}
            bumpScale={0.003}
            transparent
            opacity={opacity * 0.94}
          />
        </mesh>
      </group>
    </group>
  );
};

/**
 * Mounted inside `lumbarLowRef`: vertex-deforming coiled small intestine,
 * haustral colon, chyme pulses, and paired retroperitoneal kidneys.
 */
export const LowerVisceralOrgans: React.FC<VisceralProps> = ({
  organs,
  opacity,
  selectedOrgan,
  onSelectOrgan,
  onHoverOrgan,
}) => {
  const textures = useMemo(() => getProceduralTissueTextures(), []);

  const siGroupRef = useRef<THREE.Group>(null);
  const siMatRef = useRef<THREE.MeshPhysicalMaterial>(null);
  const colonGroupRef = useRef<THREE.Group>(null);
  const colonMatRef = useRef<THREE.MeshPhysicalMaterial>(null);
  const lKidneyMatRef = useRef<THREE.MeshPhysicalMaterial>(null);
  const rKidneyMatRef = useRef<THREE.MeshPhysicalMaterial>(null);

  const chymeRefs = useRef<(THREE.Mesh | null)[]>([]);
  const phaseRef = useRef({ si: 0, colon: 0 });
  const tmpPos = useMemo(() => new THREE.Vector3(), []);

  const { siCurve, siData, colonData } = useMemo(() => {
    const sPts: THREE.Vector3[] = [
      new THREE.Vector3(-0.025, 0.132, 0.036),
      new THREE.Vector3(0.042, 0.118, 0.048),
      new THREE.Vector3(-0.048, 0.098, 0.052),
      new THREE.Vector3(0.048, 0.076, 0.054),
      new THREE.Vector3(-0.046, 0.056, 0.050),
      new THREE.Vector3(0.042, 0.038, 0.048),
      new THREE.Vector3(-0.036, 0.022, 0.044),
      new THREE.Vector3(-0.058, 0.012, 0.034),
    ];
    const sC = new THREE.CatmullRomCurve3(sPts);
    const sData = createPeristalticTubeData(sC, 76, 10, () => 0.0132);

    const cPts: THREE.Vector3[] = [
      new THREE.Vector3(-0.074, 0.004, 0.026),
      new THREE.Vector3(-0.082, 0.075, 0.032),
      new THREE.Vector3(-0.076, 0.136, 0.038),
      new THREE.Vector3(-0.018, 0.128, 0.052),
      new THREE.Vector3(0.068, 0.144, 0.040),
      new THREE.Vector3(0.082, 0.082, 0.032),
      new THREE.Vector3(0.066, 0.018, 0.028),
      new THREE.Vector3(0.012, -0.004, 0.016),
    ];
    const cC = new THREE.CatmullRomCurve3(cPts);
    const cData = createPeristalticTubeData(cC, 84, 12, () => 0.0215);

    return { siCurve: sC, siData: sData, colonData: cData };
  }, []);

  useEffect(() => {
    return () => {
      siData.geometry.dispose();
      colonData.geometry.dispose();
    };
  }, [siData, colonData]);

  useFrame((_, delta) => {
    const dt = Math.min(0.05, delta);
    const ph = phaseRef.current;

    const siNorm = Math.min(1, organs.smallIntestinePeristalsis / 100);
    const colNorm = Math.min(1, organs.colonMotility / 100);
    const kidNorm = Math.min(1, organs.kidneyFiltrationLoad / 100);

    ph.si = (ph.si + dt * (0.14 + siNorm * 0.42)) % 1;
    ph.colon = (ph.colon + dt * (0.045 + colNorm * 0.18)) % 1;

    // Live vertex peristalsis on coiled small intestine
    updatePeristalticTube(siData, ph.si, 0.05 + siNorm * 0.14, 4.5, 0, 1 + (organs.abdominalBloatingPct / 100) * 0.12);

    // Live haustral pouches + slow segmentation waves on large intestine / colon
    updatePeristalticTube(colonData, ph.colon, 0.03 + colNorm * 0.09, 2.5, 0.14, 1 + (organs.colonFillPct / 100) * 0.1);

    if (siMatRef.current) {
      const selBoost = selectedOrgan === 'small_intestine' ? 0.34 : 0;
      SCRATCH.copy(COLOR_SI_CALM).lerp(COLOR_SI_ACTIVE, siNorm);
      siMatRef.current.color.copy(SCRATCH);
      siMatRef.current.emissive.copy(SCRATCH);
      siMatRef.current.emissiveIntensity = 0.08 + siNorm * 0.42 + selBoost;
    }

    chymeRefs.current.forEach((mesh, idx) => {
      if (!mesh) return;
      const active = organs.smallIntestineFillPct > 5;
      mesh.visible = active;
      if (active) {
        const u = (ph.si * 0.5 + idx / 4) % 1;
        siCurve.getPointAt(u, tmpPos);
        mesh.position.copy(tmpPos);
        mesh.scale.setScalar(0.66 + (organs.smallIntestineFillPct / 100) * 0.48);
      }
    });

    if (colonMatRef.current) {
      const selBoost = selectedOrgan === 'colon' ? 0.34 : 0;
      SCRATCH.copy(COLOR_COLON_CALM).lerp(COLOR_COLON_ACTIVE, colNorm);
      colonMatRef.current.color.copy(SCRATCH);
      colonMatRef.current.emissive.copy(SCRATCH);
      colonMatRef.current.emissiveIntensity = 0.06 + colNorm * 0.38 + selBoost;
    }

    [lKidneyMatRef.current, rKidneyMatRef.current].forEach((mat) => {
      if (!mat) return;
      const selBoost = selectedOrgan === 'kidneys' ? 0.35 : 0;
      SCRATCH.copy(COLOR_KIDNEY_CALM).lerp(COLOR_KIDNEY_LOAD, kidNorm);
      mat.color.copy(SCRATCH);
      mat.emissive.copy(SCRATCH);
      mat.emissiveIntensity = 0.08 + kidNorm * 0.62 + selBoost;
    });
  });

  return (
    <group>
      {/* Small Intestine */}
      <group ref={siGroupRef} {...makePickHandlers('small_intestine', onSelectOrgan, onHoverOrgan)}>
        <mesh geometry={siData.geometry}>
          <meshPhysicalMaterial
            ref={siMatRef}
            color="#cb8872"
            emissive="#f18e4f"
            emissiveIntensity={0.16}
            roughness={0.32}
            clearcoat={0.58}
            clearcoatRoughness={0.22}
            bumpMap={textures.serosaBumpMap}
            bumpScale={0.002}
            transparent
            opacity={opacity * 0.92}
          />
        </mesh>
        {[0, 1, 2, 3].map((i) => (
          <mesh
            key={`chyme-${i}`}
            ref={(el) => {
              chymeRefs.current[i] = el;
            }}
          >
            <sphereGeometry args={[0.0105, 10, 10]} />
            <meshStandardMaterial
              color="#ffe082"
              emissive="#ff9f1c"
              emissiveIntensity={0.95}
              transparent
              opacity={opacity * 0.9}
            />
          </mesh>
        ))}
      </group>

      {/* Large Intestine / Colon with sculpted Haustral folds */}
      <group ref={colonGroupRef} {...makePickHandlers('colon', onSelectOrgan, onHoverOrgan)}>
        <mesh geometry={colonData.geometry}>
          <meshPhysicalMaterial
            ref={colonMatRef}
            color="#8e6c65"
            emissive="#d28d54"
            emissiveIntensity={0.12}
            roughness={0.36}
            clearcoat={0.5}
            clearcoatRoughness={0.24}
            bumpMap={textures.serosaBumpMap}
            bumpScale={0.0025}
            transparent
            opacity={opacity * 0.9}
          />
        </mesh>
      </group>

      {/* Left & Right Kidneys */}
      <group {...makePickHandlers('kidneys', onSelectOrgan, onHoverOrgan)}>
        <mesh position={[0.056, 0.118, -0.024]} rotation={[0.06, -0.18, -0.14]}>
          <capsuleGeometry args={[0.018, 0.028, 10, 14]} />
          <meshPhysicalMaterial
            ref={lKidneyMatRef}
            color="#7c3e46"
            emissive="#ec7728"
            emissiveIntensity={0.15}
            roughness={0.28}
            clearcoat={0.68}
            bumpMap={textures.serosaBumpMap}
            bumpScale={0.002}
            transparent
            opacity={opacity * 0.95}
          />
        </mesh>
        <mesh position={[-0.056, 0.130, -0.024]} rotation={[0.06, 0.18, 0.14]}>
          <capsuleGeometry args={[0.018, 0.028, 10, 14]} />
          <meshPhysicalMaterial
            ref={rKidneyMatRef}
            color="#7c3e46"
            emissive="#ec7728"
            emissiveIntensity={0.15}
            roughness={0.28}
            clearcoat={0.68}
            bumpMap={textures.serosaBumpMap}
            bumpScale={0.002}
            transparent
            opacity={opacity * 0.95}
          />
        </mesh>
      </group>
    </group>
  );
};
