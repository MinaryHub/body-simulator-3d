/**
 * Musculoskeletal loading, muscle fatigue and viscoelastic disc behaviour.
 *
 * Joint loads come from static equilibrium of the segment above the joint:
 *   M_external = m_segment · g · d(θ)        (d = horizontal CoM offset, grows with flexion)
 *   F_muscle   = M_external / d_muscle       (extensor moment arm ≈ 5 cm at L4/L5, 5.2 cm at C7)
 *   F_compress = m_segment · g · cos(θ) + F_muscle
 * which reproduces the classic in-vivo disc-pressure ladder (Nachemson 1976, Wilke 1999):
 * standing ≈ 0.5 MPa, upright sitting ≈ 0.46 MPa, slouched sitting ≈ 0.85-1.1 MPa.
 *
 * Fatigue uses the three-compartment motor-unit model of Xia & Frey Law (2008): motor units
 * flow Rest → Active → Fatigued at rate F and recover at rate R, so a long low-level
 * "Cinderella fibre" contraction fatigues the shoulder even though the force is small.
 */

import { GRAVITY, clamp01, clampNum } from './body';

/** Lumbar disc cross-sectional area (m²) used to convert force to pressure. */
const DISC_AREA_M2 = 0.0018;
const DISC_PRESSURE_GAIN = 1.25;
const DISC_PRESSURE_PRELOAD_MPA = 0.09;

/**
 * Scales a joint-moment demand expressed as %MVC of a reference 27-year-old by the person's
 * own strength. Maximal voluntary contraction falls roughly 6-8% per decade past the late
 * twenties, so the *same* posture is a materially heavier relative load for an older body.
 */
export function scaleDemand(pctMvc: number, strength01: number): number {
  return clampNum(pctMvc / clampNum(strength01, 0.5, 1.2), 0.3, 95);
}

export interface MotorUnitPool {
  rest: number; // % of muscle
  active: number;
  fatigued: number;
}

export interface BiomechState {
  trapezius: MotorUnitPool;
  cervicalExtensor: MotorUnitPool;
  erectorSpinae: MotorUnitPool;
  staturalLossMm: number;
  tissueCreepPct: number;
  microdamage: number;
  ischemiaMinutes: number;
}

export function createBiomechState(): BiomechState {
  return {
    trapezius: { rest: 100, active: 0, fatigued: 0 },
    cervicalExtensor: { rest: 100, active: 0, fatigued: 0 },
    erectorSpinae: { rest: 100, active: 0, fatigued: 0 },
    staturalLossMm: 0,
    tissueCreepPct: 0,
    microdamage: 0,
    ischemiaMinutes: 0,
  };
}

export interface SpineLoads {
  cervicalMomentNm: number;
  cervicalExtensorForceN: number;
  c7CompressiveN: number;
  /** Hansraj-style "effective head weight" in kg, kept for continuity with the v1/v2 readout. */
  effectiveHeadWeightKg: number;
  l4l5CompressiveN: number;
  l4l5ShearN: number;
  discPressureMPa: number;
  trapeziusDemandPctMvc: number;
  cervicalDemandPctMvc: number;
  erectorDemandPctMvc: number;
}

export function createSpineLoads(): SpineLoads {
  return {
    cervicalMomentNm: 0,
    cervicalExtensorForceN: 0,
    c7CompressiveN: 0,
    effectiveHeadWeightKg: 0,
    l4l5CompressiveN: 0,
    l4l5ShearN: 0,
    discPressureMPa: 0,
    trapeziusDemandPctMvc: 0,
    cervicalDemandPctMvc: 0,
    erectorDemandPctMvc: 0,
  };
}

/**
 * Static-equilibrium joint loads for the current posture. Pass `out` to write into an existing
 * record — the day solve calls this 1440 times and must not allocate in the hot loop.
 */
export function computeSpineLoads(
  neckAngleDeg: number,
  slouchFactor: number,
  seated: boolean,
  headMassKg: number,
  trunkMassKg: number,
  movement01: number,
  armsSupported: boolean,
  out?: SpineLoads,
): SpineLoads {
  const neckDeg = clampNum(neckAngleDeg, 0, 60);
  const theta = clampNum(neckAngleDeg, 0, 70) * (Math.PI / 180);
  const headWeightN = headMassKg * GRAVITY;

  // --- Cervical spine ---
  const cervicalArm = 0.025 + 0.115 * Math.sin(theta);
  const cervicalMomentNm = headWeightN * cervicalArm;
  const cervicalExtensorForceN = cervicalMomentNm / 0.052;
  const c7CompressiveN = headWeightN * Math.cos(theta) + cervicalExtensorForceN;
  // Published Hansraj equivalent-weight curve (5 kg neutral → ~27 kg at 60°)
  const effectiveHeadWeightKg =
    (4.9 + 0.54 * neckDeg - 0.0028 * neckDeg * neckDeg) *
    clampNum(headMassKg / 4.68, 0.76, 1.34);

  // --- Lumbar spine (L4/L5) ---
  const trunkFlexionRad = clampNum(slouchFactor, 0, 1) * 38 * (Math.PI / 180);
  const trunkWeightN = trunkMassKg * GRAVITY;
  const seatedPelvicArm = seated ? 0.03 : 0;
  const comArm = 0.02 + 0.19 * Math.sin(trunkFlexionRad) + seatedPelvicArm;
  const lumbarMomentNm = trunkWeightN * comArm + (armsSupported ? 0 : 3.5);
  const erectorForceN = lumbarMomentNm / 0.05;
  const l4l5CompressiveN = clampNum(
    trunkWeightN * Math.cos(trunkFlexionRad) + erectorForceN + movement01 * 120,
    220,
    4200,
  );
  const l4l5ShearN = clampNum(trunkWeightN * Math.sin(trunkFlexionRad) + erectorForceN * 0.12, 10, 900);
  const discPressureMPa =
    (l4l5CompressiveN / DISC_AREA_M2 / 1e6) * DISC_PRESSURE_GAIN + DISC_PRESSURE_PRELOAD_MPA;

  // --- Muscle demand as %MVC (trapezius MVC ≈ 380 N, cervical extensors ≈ 500 N, erectors ≈ 2600 N) ---
  const trapeziusDemandPctMvc = clampNum(
    (cervicalExtensorForceN * 0.42 + slouchFactor * 68 + (seated && !armsSupported ? 22 : 8)) / 3.8,
    0.5,
    85,
  );
  const cervicalDemandPctMvc = clampNum((cervicalExtensorForceN / 500) * 100, 0.5, 90);
  const erectorDemandPctMvc = clampNum((erectorForceN / 2600) * 100, 0.5, 85);

  const r = out ?? createSpineLoads();
  r.cervicalMomentNm = cervicalMomentNm;
  r.cervicalExtensorForceN = cervicalExtensorForceN;
  r.c7CompressiveN = c7CompressiveN;
  r.effectiveHeadWeightKg = Math.round(effectiveHeadWeightKg * 10) / 10;
  r.l4l5CompressiveN = l4l5CompressiveN;
  r.l4l5ShearN = l4l5ShearN;
  r.discPressureMPa = discPressureMPa;
  r.trapeziusDemandPctMvc = trapeziusDemandPctMvc;
  r.cervicalDemandPctMvc = cervicalDemandPctMvc;
  r.erectorDemandPctMvc = erectorDemandPctMvc;
  return r;
}

/**
 * Three-compartment motor-unit fatigue (Xia & Frey Law).
 * `targetLoadPct` is the required force as % MVC; recovery accelerates when the muscle is unloaded
 * (restored perfusion), which is why micro-breaks work so well against trapezius myalgia.
 */
export function stepMusclePool(
  pool: MotorUnitPool,
  targetLoadPct: number,
  dtMin: number,
  fatigueRate: number,
  recoveryRate: number,
): void {
  const TL = clampNum(targetLoadPct, 0, 100);

  // Recruitment in Xia & Frey Law runs at LD = LR = 10 %MVC/min, two orders of magnitude
  // faster than the fatigue and recovery terms. Integrating that stiff term explicitly at a
  // one-minute step oscillates instead of converging, so it is solved as the equilibrium it
  // reaches within seconds: the muscle recruits exactly the units the task needs, capped by
  // what is still unfatigued. Only the slow compartment exchange is then stepped.
  const available = pool.rest + pool.active;
  const active = TL < available ? TL : available;
  pool.active = active;
  pool.rest = available - active;

  // Unloaded muscle recovers far faster — the hyperaemic flush that makes micro-breaks work.
  const rEff = recoveryRate * (1 + 12 * clamp01((8 - TL) / 8));
  const net = (fatigueRate * pool.active - rEff * pool.fatigued) * dtMin;
  const fatigued = clampNum(pool.fatigued + net, 0, 100);
  const moved = fatigued - pool.fatigued;
  pool.fatigued = fatigued;
  if (moved >= 0) {
    pool.active = Math.max(0, pool.active - moved);
  } else {
    pool.rest = Math.min(100, pool.rest - moved);
  }
}

/**
 * Perceived fatigue as a 0-100 index. Two things make a muscle feel tired: how much of its
 * force capacity has been shifted into the fatigued compartment, and how hard the *remaining*
 * capacity has to work to keep meeting the demand (relative effort rises hyperbolically as
 * capacity falls, which is why the last part of a long static hold feels disproportionately bad).
 */
export function poolFatigueIndex(pool: MotorUnitPool, targetLoadPct: number): number {
  const capacityLeft = Math.max(4, 100 - pool.fatigued);
  const relativeEffort = clampNum(targetLoadPct, 0, 100) / capacityLeft;
  return clampNum(pool.fatigued * 1.6 + relativeEffort * 120, 0, 100);
}

export interface BiomechDrivers {
  loads: SpineLoads;
  movement01: number;
  isSleeping: boolean;
  recoveryMult: number;
  /** Relative maximal voluntary strength, 1.0 = reference young adult. */
  strength01: number;
  /** 0 = lying, 1 = fully upright axial loading. */
  axialLoad01: number;
}

export function stepBiomech(st: BiomechState, d: BiomechDrivers, dtMin: number): void {
  const fatigueRate = 0.0098;
  const recoveryRate = 0.0062 * d.recoveryMult;

  // A movement break does not just lower the angle, it unloads the muscle almost completely.
  const relief = 1 - 0.92 * d.movement01;
  stepMusclePool(
    st.trapezius,
    scaleDemand(d.loads.trapeziusDemandPctMvc, d.strength01) * relief,
    dtMin,
    fatigueRate,
    recoveryRate,
  );
  stepMusclePool(
    st.cervicalExtensor,
    scaleDemand(d.loads.cervicalDemandPctMvc, d.strength01) * relief,
    dtMin,
    fatigueRate * 1.1,
    recoveryRate,
  );
  stepMusclePool(
    st.erectorSpinae,
    scaleDemand(d.loads.erectorDemandPctMvc, d.strength01) * relief,
    dtMin,
    fatigueRate * 0.85,
    recoveryRate * 1.15,
  );

  // --- Sustained low-level contraction without pauses -> capillary occlusion (Cinderella fibres) ---
  const sustained = d.loads.trapeziusDemandPctMvc > 4 && d.movement01 < 0.15 && !d.isSleeping;
  st.ischemiaMinutes = sustained
    ? st.ischemiaMinutes + dtMin
    : Math.max(0, st.ischemiaMinutes - dtMin * 3.5);

  // --- Viscoelastic disc creep: ~19 mm diurnal stature loss, recovered lying down ---
  const maxLossMm = 19;
  if (d.isSleeping || d.axialLoad01 < 0.2) {
    st.staturalLossMm = Math.max(0, st.staturalLossMm - (st.staturalLossMm / 240) * dtMin);
  } else {
    const loadRatio = clampNum(d.loads.l4l5CompressiveN / 900, 0.3, 2.6) * d.axialLoad01;
    st.staturalLossMm = Math.min(
      maxLossMm,
      st.staturalLossMm + ((maxLossMm * loadRatio - st.staturalLossMm) / 190) * dtMin,
    );
  }
  st.tissueCreepPct = clampNum((st.staturalLossMm / maxLossMm) * 100, 0, 100);

  // --- Cumulative compressive dose (damage accumulates super-linearly above ~1200 N) ---
  const overload = Math.max(0, d.loads.l4l5CompressiveN - 1200) / 1000;
  st.microdamage += overload * overload * dtMin * 0.012;
}

export function ischemiaRiskPct(st: BiomechState): number {
  return clampNum((st.ischemiaMinutes / 55) * 100, 0, 100);
}

/** Composite 0-100 posture quality (100 = textbook neutral alignment). */
export function postureQuality(neckDeg: number, slouch: number, movement01: number): number {
  return clampNum(
    100 - clampNum(neckDeg - 8, 0, 52) * 1.25 - clamp01(slouch) * 48 + movement01 * 10,
    0,
    100,
  );
}
