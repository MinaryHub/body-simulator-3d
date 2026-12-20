import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { OrganMetricsState } from '../../types/simulator';

interface VisceralProps {
  organs: OrganMetricsState;
  opacity: number;
}

const COLOR_STOMACH_CALM = new THREE.Color('#cf7b84');
const COLOR_STOMACH_ACID = new THREE.Color('#ef432c');
const COLOR_LIVER_CALM = new THREE.Color('#7f3f3a');
const COLOR_LIVER_LOAD = new THREE.Color('#df5426');
const COLOR_GB_CALM = new THREE.Color('#2c8c72');
const COLOR_GB_ACTIVE = new THREE.Color('#3ee09c');
const COLOR_PANCREAS_CALM = new THREE.Color('#b58f48');
const COLOR_PANCREAS_ACTIVE = new THREE.Color('#f5b832');
const COLOR_HEART_BASE = new THREE.Color('#b83244');
const COLOR_HEART_PULSE = new THREE.Color('#ff4d63');
const COLOR_KIDNEY_CALM = new THREE.Color('#7f4149');
const COLOR_KIDNEY_LOAD = new THREE.Color('#e8782b');
const COLOR_SI_CALM = new THREE.Color('#c88b76');
const COLOR_SI_ACTIVE = new THREE.Color('#ef8e50');
const COLOR_COLON_CALM = new THREE.Color('#8e6e68');
const COLOR_COLON_ACTIVE = new THREE.Color('#d29058');

const SCRATCH = new THREE.Color();

/**
 * Mounted inside `thoracicLowRef` so upper visceral organs bend naturally with the ribcage.
 * Coordinates are in meters relative to `thoracicLowRef` origin (approx T12 level).
 */
export const UpperVisceralOrgans: React.FC<VisceralProps> = ({ organs, opacity }) => {
  const heartGroupRef = useRef<THREE.Group>(null);
  const heartMatRef = useRef<THREE.MeshStandardMaterial>(null);

  const stomachGroupRef = useRef<THREE.Group>(null);
  const stomachMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const ring1Ref = useRef<THREE.Mesh>(null);
  const ring2Ref = useRef<THREE.Mesh>(null);
  const ring3Ref = useRef<THREE.Mesh>(null);

  const liverMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const liverGroupRef = useRef<THREE.Group>(null);
  const gbGroupRef = useRef<THREE.Group>(null);
  const gbMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const pancreasMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const pancreasGroupRef = useRef<THREE.Group>(null);
  const esoBolusRef = useRef<THREE.Mesh>(null);

  const phaseRef = useRef({
    heart: 0,
    stomach: 0,
    eso: 0,
    gb: 0,
  });

  // Procedural curves & tubes
  const { esoCurve, esoGeo, stomachCurve, stomachGeo } = useMemo(() => {
    const esoC = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.0, 0.34, -0.025),
      new THREE.Vector3(0.0, 0.23, -0.018),
      new THREE.Vector3(0.008, 0.14, 0.005),
      new THREE.Vector3(0.022, 0.075, 0.024),
    ]);
    const esoG = new THREE.TubeGeometry(esoC, 20, 0.011, 10, false);

    // Anatomical J-shaped stomach (viewer's right = patient's left = +X)
    const stC = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.022, 0.078, 0.024), // cardia
      new THREE.Vector3(0.056, 0.092, 0.028), // fundus bulge
      new THREE.Vector3(0.074, 0.050, 0.036), // greater body
      new THREE.Vector3(0.058, 0.002, 0.042), // lower body
      new THREE.Vector3(0.016, -0.008, 0.038), // antrum
      new THREE.Vector3(-0.016, 0.012, 0.028), // pylorus -> duodenum
    ]);
    const stG = new THREE.TubeGeometry(stC, 28, 0.028, 14, false);

    return { esoCurve: esoC, esoGeo: esoG, stomachCurve: stC, stomachGeo: stG };
  }, []);

  useEffect(() => {
    return () => {
      esoGeo.dispose();
      stomachGeo.dispose();
    };
  }, [esoGeo, stomachGeo]);

  const tmpPos = useMemo(() => new THREE.Vector3(), []);

  useFrame((_, delta) => {
    const dt = Math.min(0.05, delta);
    const ph = phaseRef.current;

    // 1. Heart lub-dub double-peak beat driven by live BPM
    const bps = Math.max(0.7, organs.heartRateBpm / 60);
    ph.heart = (ph.heart + dt * bps) % 1;
    const lub = Math.exp(-Math.pow((ph.heart - 0.14) / 0.055, 2));
    const dub = 0.62 * Math.exp(-Math.pow((ph.heart - 0.34) / 0.05, 2));
    const beat = lub + dub;
    if (heartGroupRef.current) {
      const s = 1 + beat * 0.115;
      heartGroupRef.current.scale.set(s, s, s);
    }
    if (heartMatRef.current) {
      heartMatRef.current.color.copy(COLOR_HEART_BASE).lerp(COLOR_HEART_PULSE, beat * 0.72);
      heartMatRef.current.emissive.copy(COLOR_HEART_PULSE);
      heartMatRef.current.emissiveIntensity = 0.16 + beat * 0.65;
    }

    // 2. Esophagus bolus drop when eating / stomach actively filling
    const esoActive = organs.bolusStage === 'esophagus' || organs.stomachFillPct > 8;
    const esoSpeed = organs.bolusStage === 'esophagus' ? 0.85 : 0.42;
    ph.eso = (ph.eso + dt * esoSpeed) % 1;
    if (esoBolusRef.current) {
      esoBolusRef.current.visible = esoActive;
      esoCurve.getPointAt(ph.eso, tmpPos);
      esoBolusRef.current.position.copy(tmpPos);
      const pulse = organs.bolusStage === 'esophagus' ? 1.25 : 0.72;
      esoBolusRef.current.scale.setScalar(pulse);
    }

    // 3. Stomach volume inflation + peristaltic wave rings (cpm -> visual speed)
    const stFreq = Math.max(0.35, (organs.stomachMotilityCpm / 60) * 14);
    ph.stomach = (ph.stomach + dt * stFreq) % 1;
    const fillScale = 0.82 + (organs.stomachFillPct / 100) * 0.46;
    if (stomachGroupRef.current) {
      const breatheWave = 1 + Math.sin(ph.stomach * Math.PI * 2) * (0.025 + (organs.stomachFillPct / 100) * 0.045);
      stomachGroupRef.current.scale.set(fillScale * breatheWave, fillScale, fillScale * breatheWave);
    }
    if (stomachMatRef.current) {
      const acidNorm = Math.min(1, organs.stomachAcidLoad / 100);
      SCRATCH.copy(COLOR_STOMACH_CALM).lerp(COLOR_STOMACH_ACID, acidNorm);
      stomachMatRef.current.color.copy(SCRATCH);
      stomachMatRef.current.emissive.copy(SCRATCH);
      stomachMatRef.current.emissiveIntensity = 0.14 + acidNorm * 0.65;
    }

    // Animate 3 peristaltic constriction rings traveling along stomach curve
    const rings = [ring1Ref.current, ring2Ref.current, ring3Ref.current];
    rings.forEach((mesh, idx) => {
      if (!mesh) return;
      const u = (ph.stomach + idx / 3) % 1;
      const active = organs.stomachFillPct > 6;
      mesh.visible = active;
      if (active) {
        stomachCurve.getPointAt(u, tmpPos);
        mesh.position.copy(tmpPos);
        const waveAmp = 0.75 + Math.sin(u * Math.PI) * 0.45;
        mesh.scale.setScalar(waveAmp);
      }
    });

    // 4. Liver metabolic load glow & subtle pulse
    const liverNorm = Math.min(1, organs.liverMetabolicLoad / 100);
    if (liverMatRef.current) {
      SCRATCH.copy(COLOR_LIVER_CALM).lerp(COLOR_LIVER_LOAD, liverNorm);
      liverMatRef.current.color.copy(SCRATCH);
      liverMatRef.current.emissive.copy(SCRATCH);
      liverMatRef.current.emissiveIntensity =
        0.08 + liverNorm * 0.62 + (liverNorm > 0.55 ? Math.sin(ph.heart * Math.PI * 2) * 0.12 : 0);
    }
    if (liverGroupRef.current) {
      const ls = 1 + liverNorm * 0.08;
      liverGroupRef.current.scale.set(ls, ls, ls);
    }

    // 5. Gallbladder contraction (squeezes tightly on high-fat CCK signal)
    const gbNorm = Math.min(1, organs.gallbladderContraction / 100);
    ph.gb = (ph.gb + dt * (0.6 + gbNorm * 1.4)) % 1;
    if (gbGroupRef.current) {
      const squeeze = 1 - gbNorm * (0.28 + 0.18 * Math.sin(ph.gb * Math.PI * 2));
      gbGroupRef.current.scale.set(squeeze, 1 + (1 - squeeze) * 0.35, squeeze);
    }
    if (gbMatRef.current) {
      SCRATCH.copy(COLOR_GB_CALM).lerp(COLOR_GB_ACTIVE, gbNorm);
      gbMatRef.current.color.copy(SCRATCH);
      gbMatRef.current.emissive.copy(SCRATCH);
      gbMatRef.current.emissiveIntensity = 0.15 + gbNorm * 0.85;
    }

    // 6. Pancreas secretion pulse
    const pancNorm = Math.min(1, organs.pancreasSecretion / 100);
    if (pancreasMatRef.current) {
      SCRATCH.copy(COLOR_PANCREAS_CALM).lerp(COLOR_PANCREAS_ACTIVE, pancNorm);
      pancreasMatRef.current.color.copy(SCRATCH);
      pancreasMatRef.current.emissive.copy(SCRATCH);
      pancreasMatRef.current.emissiveIntensity =
        0.12 + pancNorm * 0.78 * (0.8 + 0.2 * Math.sin(ph.stomach * Math.PI * 4));
    }
    if (pancreasGroupRef.current) {
      const ps = 1 + pancNorm * 0.1;
      pancreasGroupRef.current.scale.set(ps, ps, ps);
    }
  });

  return (
    <group>
      {/* Esophagus */}
      <mesh geometry={esoGeo}>
        <meshStandardMaterial
          color="#d9a1a4"
          roughness={0.5}
          transparent
          opacity={opacity * 0.65}
        />
      </mesh>
      <mesh ref={esoBolusRef}>
        <sphereGeometry args={[0.014, 10, 10]} />
        <meshStandardMaterial
          color="#ffd166"
          emissive="#ff9f1c"
          emissiveIntensity={0.9}
          transparent
          opacity={opacity}
        />
      </mesh>

      {/* Heart (patient's left = +X) */}
      <group ref={heartGroupRef} position={[0.032, 0.178, 0.036]}>
        <mesh rotation={[0.18, 0.1, -0.32]}>
          <capsuleGeometry args={[0.029, 0.024, 10, 14]} />
          <meshStandardMaterial
            ref={heartMatRef}
            color="#b83244"
            emissive="#ff4d63"
            emissiveIntensity={0.28}
            roughness={0.32}
            transparent
            opacity={opacity}
          />
        </mesh>
        {/* Aortic arch accent */}
        <mesh position={[-0.008, 0.032, -0.006]} rotation={[0, 0.3, 0.4]}>
          <torusGeometry args={[0.016, 0.0065, 8, 16, Math.PI]} />
          <meshStandardMaterial color="#d44d5c" roughness={0.4} transparent opacity={opacity * 0.9} />
        </mesh>
      </group>

      {/* Liver (patient's right = -X) */}
      <group ref={liverGroupRef} position={[-0.044, 0.068, 0.032]}>
        <mesh rotation={[0.08, 0.18, -0.18]} scale={[1.38, 0.72, 0.95]}>
          <sphereGeometry args={[0.048, 18, 14]} />
          <meshStandardMaterial
            ref={liverMatRef}
            color="#7f3f3a"
            emissive="#df5426"
            emissiveIntensity={0.14}
            roughness={0.38}
            transparent
            opacity={opacity * 0.92}
          />
        </mesh>
        <mesh position={[0.042, 0.012, 0.006]} rotation={[0, 0, -0.25]} scale={[0.92, 0.56, 0.78]}>
          <sphereGeometry args={[0.034, 14, 12]} />
          <meshStandardMaterial
            color="#8a443c"
            roughness={0.4}
            transparent
            opacity={opacity * 0.88}
          />
        </mesh>
      </group>

      {/* Gallbladder (emerald pear tucked under liver) */}
      <group ref={gbGroupRef} position={[-0.046, 0.025, 0.056]}>
        <mesh rotation={[0.25, 0, 0.25]}>
          <capsuleGeometry args={[0.011, 0.018, 8, 12]} />
          <meshStandardMaterial
            ref={gbMatRef}
            color="#2c8c72"
            emissive="#3ee09c"
            emissiveIntensity={0.3}
            roughness={0.3}
            transparent
            opacity={opacity}
          />
        </mesh>
      </group>

      {/* Stomach J-curve & traveling peristaltic rings */}
      <group ref={stomachGroupRef}>
        <mesh geometry={stomachGeo}>
          <meshStandardMaterial
            ref={stomachMatRef}
            color="#cf7b84"
            emissive="#e45728"
            emissiveIntensity={0.2}
            roughness={0.38}
            transparent
            opacity={opacity * 0.95}
          />
        </mesh>
        <mesh ref={ring1Ref}>
          <sphereGeometry args={[0.021, 12, 12]} />
          <meshStandardMaterial color="#ffd89b" emissive="#f4a261" emissiveIntensity={0.75} transparent opacity={opacity * 0.78} />
        </mesh>
        <mesh ref={ring2Ref}>
          <sphereGeometry args={[0.018, 12, 12]} />
          <meshStandardMaterial color="#ffd89b" emissive="#f4a261" emissiveIntensity={0.75} transparent opacity={opacity * 0.7} />
        </mesh>
        <mesh ref={ring3Ref}>
          <sphereGeometry args={[0.016, 12, 12]} />
          <meshStandardMaterial color="#ffd89b" emissive="#f4a261" emissiveIntensity={0.7} transparent opacity={opacity * 0.65} />
        </mesh>
      </group>

      {/* Pancreas (retroperitoneal behind stomach) */}
      <group ref={pancreasGroupRef} position={[0.016, 0.008, 0.004]} rotation={[0, 0.1, 0.14]}>
        <mesh>
          <capsuleGeometry args={[0.014, 0.088, 8, 12]} />
          <meshStandardMaterial
            ref={pancreasMatRef}
            color="#b58f48"
            emissive="#f5b832"
            emissiveIntensity={0.24}
            roughness={0.42}
            transparent
            opacity={opacity * 0.94}
          />
        </mesh>
      </group>
    </group>
  );
};

/**
 * Mounted inside `lumbarLowRef` so intestines and kidneys stay anatomically locked to lower spine.
 */
export const LowerVisceralOrgans: React.FC<VisceralProps> = ({ organs, opacity }) => {
  const siGroupRef = useRef<THREE.Group>(null);
  const siMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const colonGroupRef = useRef<THREE.Group>(null);
  const colonMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const lKidneyMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const rKidneyMatRef = useRef<THREE.MeshStandardMaterial>(null);

  const chymeRefs = useRef<(THREE.Mesh | null)[]>([]);
  const colonPulseRefs = useRef<(THREE.Mesh | null)[]>([]);

  const phaseRef = useRef({ si: 0, colon: 0 });
  const tmpPos = useMemo(() => new THREE.Vector3(), []);

  const { siCurve, siGeo, colonCurve, colonGeo } = useMemo(() => {
    // Coiled small intestine loops inside central abdomen
    const sPts: THREE.Vector3[] = [
      new THREE.Vector3(-0.025, 0.132, 0.036),
      new THREE.Vector3(0.042, 0.118, 0.048),
      new THREE.Vector3(-0.048, 0.098, 0.052),
      new THREE.Vector3(0.048, 0.076, 0.054),
      new THREE.Vector3(-0.046, 0.056, 0.050),
      new THREE.Vector3(0.042, 0.038, 0.048),
      new THREE.Vector3(-0.036, 0.022, 0.044),
      new THREE.Vector3(-0.058, 0.012, 0.034), // ileocecal junction
    ];
    const sC = new THREE.CatmullRomCurve3(sPts);
    const sG = new THREE.TubeGeometry(sC, 64, 0.0135, 10, false);

    // Inverted-U large intestine / colon framing the small intestine
    const cPts: THREE.Vector3[] = [
      new THREE.Vector3(-0.074, 0.004, 0.026), // cecum
      new THREE.Vector3(-0.082, 0.075, 0.032), // ascending
      new THREE.Vector3(-0.076, 0.136, 0.038), // hepatic flexure
      new THREE.Vector3(-0.018, 0.128, 0.052), // transverse mid
      new THREE.Vector3(0.068, 0.144, 0.040), // splenic flexure
      new THREE.Vector3(0.082, 0.082, 0.032), // descending
      new THREE.Vector3(0.066, 0.018, 0.028), // sigmoid start
      new THREE.Vector3(0.012, -0.004, 0.016), // rectum
    ];
    const cC = new THREE.CatmullRomCurve3(cPts);
    const cG = new THREE.TubeGeometry(cC, 54, 0.0215, 12, false);

    return { siCurve: sC, siGeo: sG, colonCurve: cC, colonGeo: cG };
  }, []);

  useEffect(() => {
    return () => {
      siGeo.dispose();
      colonGeo.dispose();
    };
  }, [siGeo, colonGeo]);

  useFrame((_, delta) => {
    const dt = Math.min(0.05, delta);
    const ph = phaseRef.current;

    const siNorm = Math.min(1, organs.smallIntestinePeristalsis / 100);
    const colNorm = Math.min(1, organs.colonMotility / 100);
    const kidNorm = Math.min(1, organs.kidneyFiltrationLoad / 100);

    // Chyme moves faster as peristalsis rises
    ph.si = (ph.si + dt * (0.06 + siNorm * 0.28)) % 1;
    ph.colon = (ph.colon + dt * (0.035 + colNorm * 0.16)) % 1;

    if (siMatRef.current) {
      SCRATCH.copy(COLOR_SI_CALM).lerp(COLOR_SI_ACTIVE, siNorm);
      siMatRef.current.color.copy(SCRATCH);
      siMatRef.current.emissive.copy(SCRATCH);
      siMatRef.current.emissiveIntensity = 0.08 + siNorm * 0.45;
    }
    if (siGroupRef.current) {
      const bloat = 1 + (organs.abdominalBloatingPct / 100) * 0.12;
      const wave = 1 + Math.sin(ph.si * Math.PI * 6) * (0.015 + siNorm * 0.03);
      siGroupRef.current.scale.set(bloat * wave, 1, bloat * wave);
    }

    chymeRefs.current.forEach((mesh, idx) => {
      if (!mesh) return;
      const active = organs.smallIntestineFillPct > 5;
      mesh.visible = active;
      if (active) {
        const u = (ph.si + idx / 4) % 1;
        siCurve.getPointAt(u, tmpPos);
        mesh.position.copy(tmpPos);
        const sz = 0.72 + (organs.smallIntestineFillPct / 100) * 0.55;
        mesh.scale.setScalar(sz);
      }
    });

    if (colonMatRef.current) {
      SCRATCH.copy(COLOR_COLON_CALM).lerp(COLOR_COLON_ACTIVE, colNorm);
      colonMatRef.current.color.copy(SCRATCH);
      colonMatRef.current.emissive.copy(SCRATCH);
      colonMatRef.current.emissiveIntensity = 0.06 + colNorm * 0.42;
    }
    if (colonGroupRef.current) {
      const cBloat = 1 + (organs.colonFillPct / 100) * 0.1;
      const cWave = 1 + Math.sin(ph.colon * Math.PI * 4) * (0.01 + colNorm * 0.025);
      colonGroupRef.current.scale.set(cBloat * cWave, 1, cBloat * cWave);
    }

    colonPulseRefs.current.forEach((mesh, idx) => {
      if (!mesh) return;
      const active = organs.colonFillPct > 10;
      mesh.visible = active;
      if (active) {
        const u = (ph.colon + idx / 3) % 1;
        colonCurve.getPointAt(u, tmpPos);
        mesh.position.copy(tmpPos);
      }
    });

    // Kidneys glow warmer under sodium/alcohol/dehydration filtration load
    [lKidneyMatRef.current, rKidneyMatRef.current].forEach((mat) => {
      if (!mat) return;
      SCRATCH.copy(COLOR_KIDNEY_CALM).lerp(COLOR_KIDNEY_LOAD, kidNorm);
      mat.color.copy(SCRATCH);
      mat.emissive.copy(SCRATCH);
      mat.emissiveIntensity = 0.08 + kidNorm * 0.72;
    });
  });

  return (
    <group>
      {/* Small Intestine + 4 flowing chyme pulses */}
      <group ref={siGroupRef}>
        <mesh geometry={siGeo}>
          <meshStandardMaterial
            ref={siMatRef}
            color="#c88b76"
            emissive="#ef8e50"
            emissiveIntensity={0.18}
            roughness={0.44}
            transparent
            opacity={opacity * 0.9}
          />
        </mesh>
        {[0, 1, 2, 3].map((i) => (
          <mesh
            key={`chyme-${i}`}
            ref={(el) => {
              chymeRefs.current[i] = el;
            }}
          >
            <sphereGeometry args={[0.012, 10, 10]} />
            <meshStandardMaterial
              color="#ffe082"
              emissive="#ff9f1c"
              emissiveIntensity={0.95}
              transparent
              opacity={opacity}
            />
          </mesh>
        ))}
      </group>

      {/* Large Intestine / Colon + 3 haustral residue pulses */}
      <group ref={colonGroupRef}>
        <mesh geometry={colonGeo}>
          <meshStandardMaterial
            ref={colonMatRef}
            color="#8e6e68"
            emissive="#d29058"
            emissiveIntensity={0.12}
            roughness={0.5}
            transparent
            opacity={opacity * 0.88}
          />
        </mesh>
        {[0, 1, 2].map((i) => (
          <mesh
            key={`col-p-${i}`}
            ref={(el) => {
              colonPulseRefs.current[i] = el;
            }}
          >
            <sphereGeometry args={[0.017, 10, 10]} />
            <meshStandardMaterial
              color="#95d5b2"
              emissive="#40c080"
              emissiveIntensity={0.7}
              transparent
              opacity={opacity * 0.82}
            />
          </mesh>
        ))}
      </group>

      {/* Left & Right Kidneys (retroperitoneal flanking lumbar spine) */}
      <mesh position={[0.056, 0.118, -0.024]} rotation={[0.06, -0.18, -0.14]}>
        <capsuleGeometry args={[0.018, 0.028, 8, 12]} />
        <meshStandardMaterial
          ref={lKidneyMatRef}
          color="#7f4149"
          emissive="#e8782b"
          emissiveIntensity={0.15}
          roughness={0.38}
          transparent
          opacity={opacity * 0.94}
        />
      </mesh>
      <mesh position={[-0.056, 0.130, -0.024]} rotation={[0.06, 0.18, 0.14]}>
        <capsuleGeometry args={[0.018, 0.028, 8, 12]} />
        <meshStandardMaterial
          ref={rKidneyMatRef}
          color="#7f4149"
          emissive="#e8782b"
          emissiveIntensity={0.15}
          roughness={0.38}
          transparent
          opacity={opacity * 0.94}
        />
      </mesh>
    </group>
  );
};
