/**
 * v3.0 "Physiome Core" — whole-body digital-twin integrator.
 *
 * The simulator advances eight coupled physiological systems at a **1-minute internal
 * resolution** (1440 integration steps per simulated day) and emits the familiar 289-point,
 * 5-minute timeline for the UI. Nothing in the model is a standalone curve fit: every output
 * is the consequence of a flux balance, so the cross-domain cascades the product is built
 * around (slouch -> reflux, high-GI lunch -> afternoon collapse, soju -> wrecked HRV and sleep)
 * emerge from the equations instead of being scripted.
 *
 *   food  ->  GI tract  ->  portal nutrients  ->  metabolism  ->  heat & CO2
 *                |                  |                  |             |
 *                v                  v                  v             v
 *          mechanics (IAP)     neuro/arousal      cardiovascular   respiratory
 *                |                  |                  |             |
 *                +------> posture & muscle fatigue <----+-------------+
 *
 * Integration order inside one minute is fixed so that every system sees the freshest
 * upstream value and at most a one-minute lag on downstream feedback.
 */

import { calibrateProfile, clamp, formatSimTime } from './calibrator';
import { resolveMealMacros } from './foodCatalog';
import {
  aldh2ClearanceFactor,
  clamp01,
  clampNum,
  computeBodyComposition,
  defaultAldh2,
  severinghausSpo2,
} from './physiology/body';
import {
  createGiState,
  gastricSlowWaveCpm,
  ingest,
  lesPressure,
  stepGi,
  type GiDrivers,
} from './physiology/gi';
import {
  createMetabolismState,
  hoursToSober,
  stepMetabolism,
  type MetabolismDrivers,
  type MetabolismParams,
} from './physiology/metabolism';
import {
  createCardioState,
  createRenalState,
  createRespState,
  createThermalState,
  sodiumConcentration,
  stepCardio,
  stepRenal,
  stepResp,
  stepThermal,
  urineColorIndex,
  voidBladder,
  type CardioDrivers,
  type CardioParams,
  type RenalDrivers,
  type RenalParams,
  type RespDrivers,
  type RespParams,
  type ThermalDrivers,
  type ThermalParams,
} from './physiology/homeostasis';
import {
  createElectrolyteState,
  stepElectrolytes,
  type ElectrolyteDrivers,
} from './physiology/electrolytes';
import {
  createCerebralState,
  stepCerebral,
  type CerebralDrivers,
} from './physiology/cerebral';
import {
  createReproductiveState,
  stepReproductive,
  lutealTempOffsetC,
  progesteroneVentilatoryDrive,
  cycleInsulinSensitivity,
  lutealFluidRetention,
  lutealSleepPenalty,
  type ReproductiveParams,
} from './physiology/reproductive';
import {
  createThyroidState,
  stepThyroid,
  metabolicRateFactor,
  thyroidChronotropy,
  type ThyroidDrivers,
} from './physiology/thyroid';
import { sleepDipFor,
  circadianTempOffset,
  createNeuroState,
  drowsinessFromNeuro,
  stepNeuro,
  type NeuroDrivers,
  type NeuroParams,
} from './physiology/neuro';
import {
  MET_ML_KG_MIN,
  createExerciseState,
  effortReserve,
  exerciseGlucoseDisposal,
  stepExercise,
  type ExerciseDrivers,
  type ExerciseParams,
} from './physiology/exercise';
import {
  createImmuneState,
  insulinSensitivityFactor,
  stepImmune,
  tissueRepairFactor,
  type ImmuneDrivers,
} from './physiology/immune';
import {
  computeSpineLoads,
  createBiomechState,
  createSpineLoads,
  ischemiaRiskPct,
  poolFatigueIndex,
  postureQuality,
  scaleDemand,
  stepBiomech,
  type SpineLoads,
} from './physiology/biomech';
import type {
  BioStepState,
  BolusStage,
  CascadeLogItem,
  LongTermProjection,
  ScenarioConfig,
  SimulationResult,
  UserProfile,
  VitalsState,
} from '../types/simulator';

export const STEP_MINUTES = 5;
export const TOTAL_MINUTES = 1440; // 06:00 -> next day 06:00
export const STEP_COUNT = TOTAL_MINUTES / STEP_MINUTES + 1; // 289 emitted steps
/** Internal integration resolution. The timeline is emitted every 5 min, solved every 1 min. */
export const SUBSTEP_MINUTES = 1;
export const SLEEP_START_MIN = 1020; // 23:00
export const GLUCOSE_BASELINE = 90;

/**
 * Continuous Hansraj-inspired effective cervical head load (kg) as neck flexion increases 0 -> 60 deg.
 * 0 deg ~ 5.0kg, 15 deg ~ 12.2kg, 30 deg ~ 18.1kg, 45 deg ~ 22.3kg, 60 deg ~ 27.2kg.
 */
export function computeEffectiveHeadWeightKg(neckAngleDeg: number, weightKg = 70): number {
  const angle = clamp(neckAngleDeg, 0, 60);
  const headMassRatio = clamp(weightKg / 70, 0.72, 1.38);
  const baseLoad = 4.9 + 0.54 * angle - 0.0028 * angle * angle;
  const scaled = baseLoad * (0.78 + 0.22 * headMassRatio);
  return Math.round(scaled * 10) / 10;
}

// ====================================================================================
//  Event pre-indexing (1-minute input grid)
// ====================================================================================

interface MinuteInputs {
  carbG: Float64Array;
  giWeighted: Float64Array;
  fatG: Float64Array;
  proteinG: Float64Array;
  fiberG: Float64Array;
  sodiumMg: Float64Array;
  alcoholG: Float64Array;
  spice: Float64Array;
  waterMl: Float64Array;
  bulkMl: Float64Array;
  orderMod: Float64Array;
  speedMod: Float64Array;
  caffeineMg: Float64Array;
  drinkMl: Float64Array;
  neck: Float64Array;
  slouch: Float64Array;
  seated: Uint8Array;
  movement: Float64Array;
  exerciseMets: Float64Array;
  stress: Float64Array;
  /**
   * Per emitted step: 1 when nothing is ingested anywhere in that five-minute block and
   * posture, movement and stress hold steady across it. Such a block can be integrated in
   * one coarse stride instead of five, because its inputs are literally constant.
   */
  blockUniform: Uint8Array;
  totalCaffeineMg: number;
  totalWaterMl: number;
  mealKcal: number;
}

function buildMinuteInputs(scenario: ScenarioConfig): MinuteInputs {
  const n = TOTAL_MINUTES + 1;
  const mk = () => new Float64Array(n);
  const inp: MinuteInputs = {
    carbG: mk(),
    giWeighted: mk(),
    fatG: mk(),
    proteinG: mk(),
    fiberG: mk(),
    sodiumMg: mk(),
    alcoholG: mk(),
    spice: mk(),
    waterMl: mk(),
    bulkMl: mk(),
    orderMod: mk(),
    speedMod: mk(),
    caffeineMg: mk(),
    drinkMl: mk(),
    neck: mk(),
    slouch: mk(),
    seated: new Uint8Array(n),
    movement: mk(),
    exerciseMets: mk(),
    stress: mk(),
    blockUniform: new Uint8Array(STEP_COUNT),
    totalCaffeineMg: 0,
    totalWaterMl: 0,
    mealKcal: 0,
  };
  inp.neck.fill(10);
  inp.slouch.fill(0.18);
  inp.orderMod.fill(1);
  inp.speedMod.fill(1);

  for (const ev of scenario.events) {
    const start = clamp(Math.round(ev.timeMin), 0, TOTAL_MINUTES);
    const dur = Math.max(1, Math.round(ev.durationMin || 15));
    const end = Math.min(TOTAL_MINUTES, start + dur - 1);
    const span = end - start + 1;

    if (ev.type === 'meal') {
      const m = resolveMealMacros(ev);
      inp.mealKcal += m.kcal;
      const orderMod =
        ev.foodOrder === 'veggies_protein_first' ? 0.78 : ev.foodOrder === 'carbs_first' ? 1.14 : 1.0;
      const speedMod = ev.eatingSpeed === 'fast' ? 1.12 : ev.eatingSpeed === 'slow' ? 0.9 : 1.0;
      for (let i = start; i <= end; i++) {
        inp.carbG[i] += m.carbG / span;
        inp.giWeighted[i] += (m.carbG / span) * m.glycemicIndex;
        inp.fatG[i] += m.fatG / span;
        inp.proteinG[i] += m.proteinG / span;
        inp.fiberG[i] += m.fiberG / span;
        inp.sodiumMg[i] += m.sodiumMg / span;
        inp.alcoholG[i] += m.alcoholG / span;
        inp.spice[i] += m.spiciness / span;
        inp.waterMl[i] += m.waterMl / span;
        inp.bulkMl[i] += m.bulkMl / span;
        inp.orderMod[i] = orderMod;
        inp.speedMod[i] = speedMod;
      }
    } else if (ev.type === 'caffeine') {
      const mg = clamp(ev.caffeineMg ?? 0, 0, 400);
      inp.totalCaffeineMg += mg;
      for (let i = start; i <= end; i++) {
        inp.caffeineMg[i] += mg / span;
        inp.drinkMl[i] += 180 / span; // the cup itself
      }
    } else if (ev.type === 'water') {
      const ml = clamp(ev.waterMl ?? 0, 0, 1000);
      inp.totalWaterMl += ml;
      for (let i = start; i <= end; i++) inp.drinkMl[i] += ml / span;
    } else if (ev.type === 'posture') {
      const neck = clamp(ev.neckAngleDeg ?? 18, 0, 60);
      const slouch = clamp(ev.slouchFactor ?? 0.3, 0, 1);
      for (let i = start; i <= end; i++) {
        inp.neck[i] = neck;
        inp.slouch[i] = slouch;
        inp.seated[i] = 1;
      }
    } else if (ev.type === 'movement') {
      const pulse = clamp(ev.movementPulse ?? 0.8, 0, 1);
      for (let i = start; i <= end; i++) inp.movement[i] = Math.max(inp.movement[i], pulse);
    } else if (ev.type === 'exercise') {
      // A session is a demand in METs held for its duration; it also counts as movement,
      // because the postural and musculoskeletal models care that the body is not at a desk.
      const met = clamp(ev.exerciseMets ?? 7, 2, 16);
      for (let i = start; i <= end; i++) {
        inp.exerciseMets[i] = Math.max(inp.exerciseMets[i], met);
        inp.movement[i] = Math.max(inp.movement[i], 1);
      }
    } else if (ev.type === 'stress') {
      const stress = clamp(ev.stressLevel ?? 0.5, 0, 1);
      for (let i = start; i <= end; i++) inp.stress[i] = Math.max(inp.stress[i], stress);
    }
  }

  // Mark the blocks whose inputs never move, so the solver can stride through them.
  for (let step = 1; step < STEP_COUNT; step++) {
    const end = step * STEP_MINUTES;
    const start = end - STEP_MINUTES + 1;
    let uniform = 1;
    for (let m = start; m <= end; m++) {
      if (
        inp.carbG[m] > 0 ||
        inp.fatG[m] > 0 ||
        inp.proteinG[m] > 0 ||
        inp.fiberG[m] > 0 ||
        inp.sodiumMg[m] > 0 ||
        inp.alcoholG[m] > 0 ||
        inp.caffeineMg[m] > 0 ||
        inp.drinkMl[m] > 0 ||
        inp.waterMl[m] > 0 ||
        inp.neck[m] !== inp.neck[end] ||
        inp.slouch[m] !== inp.slouch[end] ||
        inp.seated[m] !== inp.seated[end] ||
        inp.movement[m] !== inp.movement[end] ||
        inp.exerciseMets[m] !== inp.exerciseMets[end] ||
        inp.stress[m] !== inp.stress[end] ||
        inp.spice[m] > 0
      ) {
        uniform = 0;
        break;
      }
    }
    inp.blockUniform[step] = uniform;
  }

  return inp;
}

// ====================================================================================
//  Main integration
// ====================================================================================

export function runSimulation(profile: UserProfile, scenario: ScenarioConfig): SimulationResult {
  const tStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const cal = calibrateProfile(profile);
  const body = cal.body ?? computeBodyComposition(profile);
  const inp = buildMinuteInputs(scenario);

  const sleepQuality = clamp(scenario.sleepQualityPrev, 0, 1);
  const sleepDebtFrac = 1 - sleepQuality;
  const sleepHoursPrev = clamp(scenario.sleepHoursPrev ?? 4.6 + sleepQuality * 3.4, 3, 10);
  const ambientTempC = scenario.ambientTempC ?? 23;
  const humidityPct = scenario.relativeHumidityPct ?? 50;
  const altitudeM = scenario.altitudeM ?? 40;
  const clothingClo = scenario.clothingClo ?? 0.8;

  // ---- System states ----
  // Maximal voluntary strength relative to a reference young adult: MVC falls with age and
  // rises with training, so the same desk posture is a heavier relative load for an older body.
  const strengthFactor = clampNum(0.35 + 0.65 * cal.recoveryMult, 0.6, 1.15);

  const gi = createGiState();
  const metabParams: MetabolismParams = {
    weightKg: profile.weightKg,
    glucoseSpaceDl: body.glucoseSpaceDl,
    insulinSpaceMl: body.insulinSpaceMl,
    totalBodyWaterL: body.totalBodyWaterL,
    fatMassKg: body.fatMassKg,
    liverGlycogenCapacityG: body.liverGlycogenCapacityG,
    muscleGlycogenCapacityG: body.muscleGlycogenCapacityG,
    bmrKcalMin: body.bmrKcalMin,
    insulinSensitivity: cal.insulinSensitivity,
    glucoseSensitivity: cal.glucoseSensitivity,
    betaCellFunction: clampNum(
      (0.86 + 0.16 / Math.max(0.5, cal.insulinSensitivity)) *
        clampNum(1 - 0.0042 * Math.max(0, profile.age - 30), 0.68, 1.06),
      0.6,
      1.3,
    ),
    aldh2Factor: aldh2ClearanceFactor(profile.aldh2 ?? defaultAldh2(profile.ethnicityGroup)),
  };
  const metab = createMetabolismState(metabParams);

  const cardioParams: CardioParams = {
    hrIntrinsic: body.hrIntrinsicBpm,
    hrMax: body.hrMaxBpm,
    strokeVolumeRest: body.strokeVolumeRestMl,
    svBoost: body.strokeVolumeBoost,
    hemoglobinGdL: body.hemoglobinGdL,
    arterialCompliance: body.arterialComplianceMlPerMmHg,
    mapSetpoint: body.mapSetpointMmHg,
    vo2MaxMlKgMin: body.vo2MaxMlKgMin,
    age: profile.age,
  };
  const cardio = createCardioState(cardioParams);

  const respParams: RespParams = {
    tidalVolumeRestMl: body.tidalVolumeRestMl,
    deadSpaceMl: body.deadSpaceMl,
    vitalCapacityL: body.vitalCapacityL,
    altitudeM,
    age: profile.age,
  };
  const resp = createRespState(respParams);

  // The cycle runs for female bodies below the usual age of menopause. Day 1 is the first
  // day of bleeding and is the default, so a profile that says nothing about it behaves as
  // it did before: both hormones are at their floor in the early follicular phase.
  const cycleParams: ReproductiveParams = {
    cycleLengthDays: profile.cycleLengthDays ?? 28,
    startDay: profile.cycleDay ?? 1,
  };
  const reproductive = createReproductiveState(
    profile.sex === 'female' && profile.age < 52,
    cycleParams,
  );

  const thermalParams: ThermalParams = {
    bsaM2: body.bsaM2,
    heatCapacityKjPerC: body.heatCapacityKjPerC,
    bodyFatPct: body.bodyFatPct,
  };
  const thermal = createThermalState(lutealTempOffsetC(reproductive));

  const renalParams: RenalParams = {
    baselineBodyWaterL: body.totalBodyWaterL,
    baselinePlasmaL: body.plasmaVolumeL,
    weightKg: profile.weightKg,
    gfrBaseline: body.gfrMlMin,
    bladderCapacityMl: body.bladderCapacityMl,
  };
  const renal = createRenalState(renalParams);

  const neuroParams: NeuroParams = {
    caffeineHalfLifeHours: cal.caffeineHalfLifeHours,
    caffeineVdL: 0.6 * profile.weightKg,
    age: profile.age,
    sleepNeedMin: 465,
  };
  const neuro = createNeuroState(sleepQuality, sleepHoursPrev);
  const immune = createImmuneState(neuro.sleepDebtMin, body.visceralFatKg);
  const exercise = createExerciseState();
  const exerciseParams: ExerciseParams = {
    vo2MaxMlKgMin: body.vo2MaxMlKgMin,
    // Training raises the fraction of maximum that can be held aerobically far more than it
    // raises the maximum itself, which is why the threshold is the trainable variable.
    lactateThresholdFrac: clamp(0.52 + 0.0055 * body.vo2MaxMlKgMin, 0.55, 0.88),
    tauOnSec: clamp(62 - 0.55 * body.vo2MaxMlKgMin, 26, 55),
  };
  const exerciseDrivers: ExerciseDrivers = {
    mets: 1.3,
    glycogen01: 0.72,
    coreTempC: 36.8,
    dehydration01: 0,
    isSleeping: false,
  };
  const biomech = createBiomechState();

  // ---- Working variables ----
  let intraAbdominalPressure = 12;
  let gerdRisk = 0;
  let painLoad = 8;
  let hypoxia01 = 0;
  let speedStressPool = 0;
  let activeSpeedMod = 1;
  let peakGlucoseTracker = GLUCOSE_BASELINE;
  let prevGlucose = GLUCOSE_BASELINE;
  let cervicalLoad = clamp(8 + sleepDebtFrac * 10, 5, 45);
  let trapeziusLoad = clamp(8 + sleepDebtFrac * 9, 5, 45);
  let lumbarLoad = clamp(6 + sleepDebtFrac * 8, 5, 40);
  const loads: SpineLoads = computeSpineLoads(
    10,
    0.18,
    false,
    body.headMassKg,
    body.trunkAboveL5Kg,
    0,
    false,
    createSpineLoads(),
  );
  let bloating = 8;
  let voidCount = 0;
  let nocturiaCount = 0;

  const steps: BioStepState[] = new Array(STEP_COUNT);
  const cascadeLogs: CascadeLogItem[] = [];

  // Cascade de-duplication flags
  let loggedFastingCaf = false;
  let loggedGlucoseSpike = false;
  let loggedReactiveDip = false;
  let loggedPostureCollapse = false;
  let loggedCervicalAlert = false;
  let loggedStretchRelief = false;
  let loggedFatAlcohol = false;
  let loggedHighSodium = false;
  let loggedSplanchnic = false;
  let loggedFiberMotility = false;
  let loggedGerdAlert = false;
  let loggedBac = false;
  let loggedDehydration = false;
  let loggedSpineOverload = false;
  let loggedHypoventilation = false;
  let loggedSleepPressure = false;
  let loggedPressureSurge = false;
  let stretchEventsSeen = 0;

  // Summary accumulators
  let peakGlucose = GLUCOSE_BASELINE;
  let minGlucose = GLUCOSE_BASELINE;
  let peakCervical = cervicalLoad;
  let sumCervical = 0;
  let awakeSamples = 0;
  let peakTrapezius = trapeziusLoad;
  let peakLumbar = lumbarLoad;
  let sumFocusAwake = 0;
  let awakeCount = 0;
  let peakSymp = neuro.sympathetic;
  let sumSittingMinutes = 0;
  let sumNeckEffective = 0;
  let sumSlouchEffective = 0;
  let highSpikeMinutes = 0;
  let dipMinutes = 0;
  let peakHeartRateBpm = 0;
  let peakStomachFillPct = 0;
  let peakLiverLoad = 0;
  let peakGallbladder = 0;
  let peakKidneyLoad = 0;
  let peakBloating = 0;
  let peakGerd = 0;
  let minHrv = 999;
  let peakSystolic = 0;
  let minSystolic = 999;
  let sumMap = 0;
  let peakCo = 0;
  let minSpo2 = 100;
  let peakCore = 0;
  let peakBac = 0;
  let minHydration = 100;
  let peakSleepPressure = 0;
  let sumAlertness = 0;
  let peakL4L5 = 0;
  let peakTrapFatigue = 0;
  let peakStaturalLossMm = 0;
  let sumRpp = 0;
  let glucoseInRange = 0;
  let glucoseSamples = 0;
  let glucoseSum = 0;
  let glucoseSumSq = 0;
  let integrationSteps = 0;

  const emit = (minute: number, index: number) => {
    const isSleeping = minute >= SLEEP_START_MIN;
    const stomachFillPct = clampNum((gi.stomachVolumeMl / (body.stomachCapacityMl * 0.7)) * 100, 0, 100);
    const smallFillPct = clampNum((gi.smallBowelVolumeMl / 440) * 100, 0, 100);
    const colonFillPct = clampNum((gi.colonSolidG - 70) / 3.2, 0, 100);
    const alcohol01 = clamp01(metab.bloodAlcoholGL / 1.2);
    const acidLoad = clampNum(gi.acidSecretionIndex * 0.78 + ((6.5 - gi.gastricPh) / 5.4) * 24, 0, 100);
    const hydration = clampNum(
      // Scaled so the index reads the way the clinical thresholds do: a normal day lands in
      // the high 90s, a full day without fluid (≈1.5% of body mass) in the high 80s, and the
      // 4-5% deficit where real impairment starts around 60.
      100 - dehydrationPct() * 6 - Math.max(0, renal.osmolality - 293) * 2.2,
      30,
      100,
    );
    const les = lesPressure(gi, intraAbdominalPressure);
    const sodiumConc = sodiumConcentration(renal);
    const kidneyLoad = clampNum(
      12 +
        (renal.sodiumExcessMg / 1800) * 66 +
        Math.max(0, 100 - hydration) * 0.5 +
        alcohol01 * 22 +
        Math.max(0, metab.glucose - 180) * 0.18,
      8,
      100,
    );
    // Ethanol oxidation monopolises hepatic NAD⁺ and outweighs every other substrate load,
    // so alcohol and its acetaldehyde dominate the index; portal glucose is comparatively cheap.
    const liverLoad = clampNum(
      10 +
        metab.alcoholBodyG * 2.6 +
        metab.acetaldehyde * 0.9 +
        metab.chylomicronPoolG * 1.8 +
        metab.raGutMgMin / 26 +
        metab.egpMgMin / 18 +
        gi.stomachCapsaicin * 6,
      8,
      100,
    );
    const pancreas = clampNum(
      9 + metab.insulin * 1.05 + gi.secretin * 0.25 + gi.cck * 0.12 + metab.glp1 * 0.08,
      6,
      100,
    );
    const smallPeristalsis = clampNum(
      16 +
        smallFillPct * 0.56 +
        clampNum(gi.gutFiberG * 1.4, 0, 20) +
        gi.stomachCapsaicin * 14 +
        inp.movement[minute] * 18 -
        Math.max(0, neuro.sympathetic - 65) * 0.72,
      8,
      100,
    );
    const colonMotility = clampNum(
      13 +
        colonFillPct * 0.24 +
        gi.colonFiberG * 1.45 +
        gi.gutFiberG * 1.15 +
        (hydration - 50) * 0.3 +
        gi.gastrocolicReflex * 20 +
        inp.movement[minute] * 20 +
        gi.scfaRelative * 0.12 -
        Math.max(0, neuro.sympathetic - 68) * 0.55,
      8,
      100,
    );
    const bodyTempDeltaC = clampNum(thermal.coreTempC - 36.8, -0.4, 1.2);
    const facialFlush = clampNum(
      alcohol01 * 58 +
        (metab.acetaldehyde / 30) * 55 +
        gi.stomachCapsaicin * 26 +
        Math.max(0, thermal.coreTempC - 37.0) * 55 +
        thermal.skinBloodFlow01 * 22,
      0,
      100,
    );

    let bolusStage: BolusStage = 'idle';
    let bolusProgress = 0;
    if (gi.esophagusMl > 12) {
      bolusStage = 'esophagus';
      bolusProgress = 0.08;
    } else if (stomachFillPct >= 14 && stomachFillPct >= smallFillPct * 0.85) {
      bolusStage = 'stomach';
      bolusProgress = clampNum(0.2 + (1 - stomachFillPct / 100) * 0.25, 0.2, 0.45);
    } else if (smallFillPct >= 12) {
      bolusStage = 'small_intestine';
      bolusProgress = clampNum(0.48 + (1 - smallFillPct / 100) * 0.28, 0.48, 0.76);
    } else if (colonFillPct >= 18) {
      bolusStage = 'colon';
      bolusProgress = clampNum(0.78 + (colonFillPct / 100) * 0.2, 0.78, 0.98);
    }

    const dip = postprandialDip();
    const drowsiness = drowsinessFromNeuro(neuro, isSleeping);
    const sympDev = neuro.sympathetic - 55;
    const arousalFocus = 100 * Math.exp((-sympDev * sympDev) / 1250);
    const distraction =
      dip * 0.36 +
      clampNum((cervicalLoad - 48) / 155, 0, 0.25) +
      clampNum((72 - hydration) / 160, 0, 0.16) +
      clamp01(neuro.effectiveAdenosine) * 0.22 +
      clampNum(neuro.painPerception / 420, 0, 0.2);
    const focusScore = isSleeping
      ? 0
      : clampNum(arousalFocus * (1 - distraction) + inp.movement[minute] * 6, 0, 100);

    const vitals: VitalsState = {
      cardio: {
        heartRateBpm: Math.round(cardio.heartRate),
        strokeVolumeMl: r1(cardio.strokeVolume),
        cardiacOutputLMin: r2(cardio.cardiacOutput),
        systolicBpMmHg: Math.round(cardio.systolic),
        diastolicBpMmHg: Math.round(cardio.diastolic),
        meanArterialPressureMmHg: Math.round(cardio.map),
        pulsePressureMmHg: Math.round(cardio.systolic - cardio.diastolic),
        systemicResistanceMmHgMinL: r2(cardio.svr),
        arterialO2ContentMlDl: r2(cardio.arterialO2Content),
        venousO2ContentMlDl: r2(cardio.venousO2Content),
        o2ExtractionPct: r1(cardio.o2ExtractionRatio * 100),
        ratePressureProduct: Math.round((cardio.heartRate * cardio.systolic) / 100),
        ejectionFractionPct: r1(
          clampNum(52 + (cardio.strokeVolume / body.strokeVolumeRestMl - 1) * 18, 40, 78),
        ),
        hrvRmssdMs: Math.round(cardio.rmssd),
        hrvSdnnMs: Math.round(cardio.sdnn),
        lfHfRatio: r2(cardio.lfHf),
        baroreflexSensitivityMsMmHg: r1(
          clampNum(16 - profile.age * 0.11 - neuro.sympathetic * 0.05, 2, 26),
        ),
        bloodVolumeL: r2(renal.plasmaVolumeL / (1 - body.hematocrit)),
        cerebralPerfusionIndex: Math.round(cerebral.perfusionIndex),
        cycleDay: reproductive.active ? reproductive.cycleDay : 0,
        cyclePhase: reproductive.active ? reproductive.phase : 'n/a',
        oestradiolPgMl: Math.round(reproductive.oestradiol),
        tshMIuL: r2(thyroid.tsh),
        freeT4PmolL: r1(thyroid.freeT4),
        freeT3PmolL: r2(thyroid.freeT3),
        reverseT3NmolL: r2(thyroid.reverseT3),
        metabolicRatePct: r1(metabolicRateFactor(thyroid) * 100),
        progesteroneNgMl: r1(reproductive.progesterone),
        cerebralBloodFlowMlMin100g: r1(cerebral.flowMlMin100g),
        cerebralPerfusionPressureMmHg: Math.round(cerebral.perfusionPressure),
        autoregulationReserveMmHg: Math.round(cerebral.autoregulationReserveMmHg),
        presyncopePct: Math.round(cerebral.presyncope01 * 100),
        orthostaticDropMmHg: Math.round(cardio.orthostaticDrop),
      },
      resp: {
        respiratoryRateBpm: r1(resp.respiratoryRate),
        tidalVolumeMl: Math.round(resp.tidalVolume),
        minuteVentilationLMin: r2(resp.minuteVentilation),
        alveolarVentilationLMin: r2(resp.alveolarVentilation),
        paCo2MmHg: r1(resp.paCo2),
        paO2MmHg: r1(resp.paO2),
        spo2Pct: r1(resp.spo2),
        arterialPh: r2(resp.ph * 10) / 10,
        endTidalCo2MmHg: r1(resp.paCo2 - 3),
        vo2MlMin: Math.round((metab.eeKcalMin / caloricEquivalent(metab.rq)) * 1000),
        vo2PctMax: r1((exercise.vo2MlKgMin / exerciseParams.vo2MaxMlKgMin) * 100),
        rer: r2(metab.rq),
        epocMlKg: r2(exercise.epocMlKg),
        rpe: Math.round(exercise.rpe),
        vco2MlMin: Math.round((metab.eeKcalMin / caloricEquivalent(metab.rq)) * 1000 * metab.rq),
        respiratoryExchangeRatio: r2(metab.rq),
        diaphragmExcursionPct: r1(resp.diaphragmExcursionPct),
        thoracicBreathingRatio: r2(resp.thoracicRatio),
        inspiratoryReservePct: Math.round(
          clampNum(100 - (resp.tidalVolume / (body.vitalCapacityL * 1000)) * 100 * 2.2, 5, 100),
        ),
      },
      thermal: {
        coreTempC: r2(thermal.coreTempC),
        skinTempC: r1(thermal.skinTempC),
        meanBodyTempC: r2(0.66 * thermal.coreTempC + 0.34 * thermal.skinTempC),
        heatProductionW: Math.round(thermal.heatProductionW),
        heatLossW: Math.round(thermal.heatLossW),
        sweatRateGMin: r2(thermal.sweatRateGMin),
        skinBloodFlowPct: Math.round(thermal.skinBloodFlow01 * 100),
        shiveringPct: Math.round(thermal.shivering01 * 100),
        facialFlushPct: r1(facialFlush),
        thermalComfort: r1(
          clampNum((thermal.skinTempC - 33.2) * 1.1 + (thermal.coreTempC - 36.85) * 3, -3, 3),
        ),
      },
      metab: {
        glucoseMgDl: r1(metab.glucose),
        insulinUUmL: r1(metab.insulin),
        insulinActionX: Math.round(metab.insulinAction * 1e5) / 1e5,
        glucagonPgMl: Math.round(metab.glucagon),
        glp1Pm: r1(metab.glp1),
        liverGlycogenG: r1(metab.liverGlycogenG),
        muscleGlycogenG: Math.round(metab.muscleGlycogenG),
        ffaMmolL: r2(metab.ffa),
        ketonesMmolL: r2(metab.ketones),
        lactateMmolL: r2(metab.lactate),
        triglycerideMgDl: Math.round(metab.triglyceride),
        bloodAlcoholPct: Math.round(metab.bloodAlcoholGL * 100) / 1000,
        acetaldehydeUmolL: r1(metab.acetaldehyde),
        energyExpenditureKcalMin: r2(metab.eeKcalMin),
        thermicEffectKcalMin: r2(metab.tefRateKcalMin),
        activityMets: r2(metab.mets),
        carbOxidationPct: Math.round(metab.carbOxPct),
        fatOxidationPct: Math.round(100 - metab.carbOxPct),
        intakeKcal: Math.round(metab.intakeKcal),
        expenditureKcal: Math.round(metab.expenditureKcal),
        energyBalanceKcal: Math.round(metab.intakeKcal - metab.expenditureKcal),
        ghrelinPgMl: Math.round(metab.ghrelin),
        leptinNgMl: r1(metab.leptin),
        hungerScore: Math.round(metab.hunger),
        satietyScore: Math.round(metab.satiety),
      },
      renal: {
        totalBodyWaterL: r2(renal.bodyWaterL),
        plasmaVolumeL: r2(renal.plasmaVolumeL),
        plasmaOsmolalityMOsm: r1(renal.osmolality),
        sodiumMmolL: r1(sodiumConc),
        potassiumMmolL: r2(electrolytes.potassium),
        chlorideMmolL: r1(electrolytes.chloride),
        bicarbonateMmolL: r1(electrolytes.bicarbonate),
        baseExcessMmolL: r1(electrolytes.baseExcess),
        anionGapMmolL: r1(electrolytes.anionGap),
        ionisedCalciumMmolL: r2(electrolytes.ionisedCalcium),
        gfrMlMin: Math.round(renal.gfr),
        urineFlowMlMin: r2(renal.urineFlowMlMin),
        urineOsmolalityMOsm: Math.round(renal.urineOsmolality),
        urineColorIndex: r1(urineColorIndex(renal.urineOsmolality)),
        bladderVolumeMl: Math.round(renal.bladderMl),
        bladderUrgePct: Math.round(clampNum((renal.bladderMl / body.bladderCapacityMl) * 115 - 12, 0, 100)),
        adhRelative: Math.round(renal.adh),
        aldosteroneRelative: Math.round(renal.aldosterone),
        sodiumExcessMg: Math.round(renal.sodiumExcessMg),
        waterBalanceMl: Math.round(renal.waterBalanceMl),
        dehydrationPct: r2(dehydrationPct()),
        thirstScore: Math.round(renal.thirst),
        edemaIndex: Math.round(renal.edemaIndex),
      },
      neuro: {
        sleepPressure: r2(neuro.sleepPressure * 100) / 100,
        circadianDrive: r2(neuro.circadian * 100) / 100,
        adenosineRelative: Math.round(neuro.effectiveAdenosine * 100),
        caffeineOccupancyPct: Math.round(neuro.occupancy * 100),
        melatoninPgMl: r1(neuro.melatonin),
        cortisolNmolL: Math.round(neuro.cortisol),
        adrenalineRelative: Math.round(neuro.adrenaline * 100),
        alertnessScore: Math.round(neuro.alertness),
        kssScore: r1(neuro.kss),
        reactionTimeMs: Math.round(neuro.reactionTimeMs),
        workingMemoryPct: Math.round(neuro.workingMemory),
        sympatheticIndex: r1(neuro.sympathetic),
        parasympatheticIndex: r1(neuro.vagal),
        painPerceptionIndex: Math.round(neuro.painPerception),
        moodValence: Math.round(neuro.mood),
        sleepStage: neuro.stage,
        slowWaveActivityPct: Math.round(neuro.slowWaveActivity * 100),
        minutesInDeepSleep: Math.round(neuro.minutesInN3),
        minutesInRem: Math.round(neuro.minutesInRem),
        awakenings: neuro.awakenings,
        sleepEfficiencyPct: Math.round(neuro.sleepEfficiencyPct),
        growthHormoneUgL: r2(neuro.growthHormone),
        il6PgMl: r2(immune.il6),
        crpMgL: r2(immune.crp),
        sicknessBehaviourPct: Math.round(immune.sicknessBehaviour),
      },
      msk: {
        cervicalMomentNm: r2(loads.cervicalMomentNm),
        cervicalExtensorForceN: Math.round(loads.cervicalExtensorForceN),
        c7CompressiveLoadN: Math.round(loads.c7CompressiveN),
        l4l5CompressiveLoadN: Math.round(loads.l4l5CompressiveN),
        l4l5ShearN: Math.round(loads.l4l5ShearN),
        discPressureMPa: r2(loads.discPressureMPa),
        trapeziusActivationPct: r1(loads.trapeziusDemandPctMvc),
        trapeziusFatiguePct: Math.round(
          poolFatigueIndex(biomech.trapezius, scaleDemand(loads.trapeziusDemandPctMvc, strengthFactor)),
        ),
        cervicalExtensorFatiguePct: Math.round(
          poolFatigueIndex(
            biomech.cervicalExtensor,
            scaleDemand(loads.cervicalDemandPctMvc, strengthFactor),
          ),
        ),
        erectorSpinaeActivationPct: r1(loads.erectorDemandPctMvc),
        staturalLossMm: r1(biomech.staturalLossMm),
        tissueCreepPct: Math.round(biomech.tissueCreepPct),
        ischemiaRiskPct: Math.round(ischemiaRiskPct(biomech)),
        microdamageIndex: r2(biomech.microdamage),
        postureQualityScore: Math.round(
          postureQuality(effectiveNeckDeg, effectiveSlouch, inp.movement[minute]),
        ),
      },
      gi: {
        gastricPh: r2(gi.gastricPh),
        gastricEmptyKcalPerMin: r2(gi.duodenalKcalPerMin),
        cckRelative: Math.round(gi.cck),
        gastrinRelative: Math.round(gi.gastrin),
        secretinRelative: Math.round(gi.secretin),
        bileAcidPoolPct: Math.round(gi.bilePoolPct),
        colonGasMl: Math.round(gi.colonGasMl),
        scfaRelative: Math.round(gi.scfaRelative),
        smallBowelTransitPct: Math.round(gi.transitFrontPct),
        lesPressureMmHg: r1(les),
        carbAbsorptionGMin: r2(gi.carbAbsorptionGMin),
        fatAbsorptionGMin: r2(gi.fatAbsorptionGMin),
        proteinAbsorptionGMin: r2(gi.proteinAbsorptionGMin),
      },
    };

    const step: BioStepState = {
      timeMin: minute,
      clockLabel: formatSimTime(minute),
      isSleeping,
      glucoseMgDl: r1(metab.glucose),
      insulinActivity: r1(clampNum(metab.insulin * 1.15, 0, 140)),
      gutGL: r1(((gi.stomachCarbG + gi.gutCarbG) * weightedGi()) / 100),
      postprandialDip: Math.round(dip * 1000) / 1000,
      caffeinePlasmaMg: r1(neuro.caffeinePlasmaMg),
      hydrationScore: r1(hydration),
      sympathetic: r1(neuro.sympathetic),
      cortisol: r1(clampNum((neuro.cortisol - 60) / 6.5, 0, 100)),
      focusScore: r1(focusScore),
      drowsiness: r1(drowsiness),
      activeStress: isSleeping ? 0.04 : inp.stress[minute],
      inputNeckAngleDeg: r1(isSleeping ? 4 : inp.neck[minute]),
      effectiveNeckAngleDeg: r1(effectiveNeckDeg),
      inputSlouchFactor: Math.round((isSleeping ? 0.08 : inp.slouch[minute]) * 100) / 100,
      effectiveSlouchFactor: Math.round(effectiveSlouch * 100) / 100,
      postureCollapseDeg: r1(postureCollapseDeg),
      movementPulse: isSleeping ? 0 : inp.movement[minute],
      effectiveHeadWeightKg: loads.effectiveHeadWeightKg,
      cervicalLoad: r1(cervicalLoad),
      trapeziusLoad: r1(trapeziusLoad),
      lumbarLoad: r1(lumbarLoad),
      pelvicTiltDeg: r1(clampNum(7 + effectiveSlouch * 15 - inp.movement[minute] * 3.5, 4, 24)),
      organs: {
        stomachFillPct: r1(stomachFillPct),
        stomachMotilityCpm: r2(gastricSlowWaveCpm(gi, giDrivers)),
        stomachAcidLoad: r1(acidLoad),
        liverMetabolicLoad: r1(liverLoad),
        gallbladderContraction: r1(gi.gallbladderContractionPct),
        pancreasSecretion: r1(pancreas),
        smallIntestineFillPct: r1(smallFillPct),
        smallIntestinePeristalsis: r1(smallPeristalsis),
        colonFillPct: r1(colonFillPct),
        colonMotility: r1(colonMotility),
        heartRateBpm: Math.round(cardio.heartRate),
        splanchnicBloodFlowPct: r1(cardio.splanchnicFlowPct),
        kidneyFiltrationLoad: r1(kidneyLoad),
        bodyTempDeltaC: r2(bodyTempDeltaC),
        abdominalBloatingPct: r1(bloating),
        intraAbdominalPressure: r1(intraAbdominalPressure),
        gerdRefluxRisk: r1(gerdRisk),
        respiratoryRateBpm: r1(resp.respiratoryRate),
        diaphragmExcursionPct: r1(resp.diaphragmExcursionPct),
        hrvMs: Math.round(cardio.rmssd),
        facialFlushPct: r1(facialFlush),
        bolusStage,
        bolusProgress: Math.round(bolusProgress * 100) / 100,
      },
      vitals,
    };

    steps[index] = step;

    // ---- Summary accumulation ----
    if (metab.glucose > peakGlucose) peakGlucose = metab.glucose;
    if (metab.glucose < minGlucose) minGlucose = metab.glucose;
    if (cervicalLoad > peakCervical) peakCervical = cervicalLoad;
    // Averaged over waking hours only. The neck is unloaded lying down, so folding seven
    // hours of sleep into the mean would dilute every posture difference by a third and
    // report a number that answers no question the user is asking.
    if (!isSleeping) {
      sumCervical += cervicalLoad;
      awakeSamples++;
    }
    if (trapeziusLoad > peakTrapezius) peakTrapezius = trapeziusLoad;
    if (lumbarLoad > peakLumbar) peakLumbar = lumbarLoad;
    if (neuro.sympathetic > peakSymp) peakSymp = neuro.sympathetic;
    if (cardio.heartRate > peakHeartRateBpm) peakHeartRateBpm = cardio.heartRate;
    if (stomachFillPct > peakStomachFillPct) peakStomachFillPct = stomachFillPct;
    if (liverLoad > peakLiverLoad) peakLiverLoad = liverLoad;
    if (gi.gallbladderContractionPct > peakGallbladder) peakGallbladder = gi.gallbladderContractionPct;
    if (kidneyLoad > peakKidneyLoad) peakKidneyLoad = kidneyLoad;
    if (bloating > peakBloating) peakBloating = bloating;
    if (gerdRisk > peakGerd) peakGerd = gerdRisk;
    if (cardio.rmssd < minHrv) minHrv = cardio.rmssd;
    if (cardio.systolic > peakSystolic) peakSystolic = cardio.systolic;
    if (cardio.systolic < minSystolic) minSystolic = cardio.systolic;
    sumMap += cardio.map;
    if (cardio.cardiacOutput > peakCo) peakCo = cardio.cardiacOutput;
    if (resp.spo2 < minSpo2) minSpo2 = resp.spo2;
    if (thermal.coreTempC > peakCore) peakCore = thermal.coreTempC;
    if (metab.bloodAlcoholGL > peakBac) peakBac = metab.bloodAlcoholGL;
    if (hydration < minHydration) minHydration = hydration;
    if (neuro.sleepPressure > peakSleepPressure) peakSleepPressure = neuro.sleepPressure;
    if (loads.l4l5CompressiveN > peakL4L5) peakL4L5 = loads.l4l5CompressiveN;
    if (biomech.staturalLossMm > peakStaturalLossMm) peakStaturalLossMm = biomech.staturalLossMm;
    const trapFatigueNow = poolFatigueIndex(
      biomech.trapezius,
      scaleDemand(loads.trapeziusDemandPctMvc, strengthFactor),
    );
    if (trapFatigueNow > peakTrapFatigue) peakTrapFatigue = trapFatigueNow;
    sumRpp += (cardio.heartRate * cardio.systolic) / 100;

    if (!isSleeping) {
      sumFocusAwake += focusScore;
      sumAlertness += neuro.alertness;
      awakeCount++;
      sumNeckEffective += effectiveNeckDeg;
      sumSlouchEffective += effectiveSlouch;
      if (inp.seated[minute]) sumSittingMinutes += STEP_MINUTES;
      glucoseSamples++;
      glucoseSum += metab.glucose;
      glucoseSumSq += metab.glucose * metab.glucose;
      if (metab.glucose >= 70 && metab.glucose <= 140) glucoseInRange++;
    }
    if (metab.glucose >= 145) highSpikeMinutes += STEP_MINUTES;
    if (dip >= 0.35) dipMinutes += STEP_MINUTES;

    // ---- Cascade diagnostics ----
    const log = (severity: CascadeLogItem['severity'], domainChain: string, message: string) => {
      cascadeLogs.push({ timeMin: minute, clockLabel: formatSimTime(minute), severity, domainChain, message });
    };

    if (!loggedGerdAlert && gerdRisk >= 62) {
      loggedGerdAlert = true;
      log(
        'critical',
        '구부정한 자세 + 위 팽만 → 복압 상승 · 위식도 역류 위험',
        `복압(${Math.round(intraAbdominalPressure)})이 하부식도조임근 압력(${les.toFixed(0)} mmHg)을 넘어서며 역류 위험이 ${Math.round(gerdRisk)}%에 도달했습니다. 상체를 세우고 천천히 호흡하세요.`,
      );
    }
    if (!loggedGlucoseSpike && metab.glucose >= 145) {
      loggedGlucoseSpike = true;
      log(
        'warn',
        '고탄수 식사 → 췌장 인슐린 급분비',
        `혈당이 ${Math.round(metab.glucose)} mg/dL까지 상승했고 인슐린이 ${Math.round(metab.insulin)} µU/mL로 급분비되었습니다. 약 60~120분 뒤 반응성 식곤증이 발생할 수 있습니다.`,
      );
    }
    if (!loggedReactiveDip && dip >= 0.45 && metab.glucose < GLUCOSE_BASELINE - 3) {
      loggedReactiveDip = true;
      log(
        'critical',
        '혈당 급락(식곤증) → 자세 붕괴',
        `잔류 인슐린 작용으로 혈당이 ${Math.round(metab.glucose)} mg/dL까지 떨어져 경추 전방 각도가 +${postureCollapseDeg.toFixed(1)}° 추가 붕괴되었습니다.`,
      );
    }
    if (!loggedFatAlcohol && (gi.gallbladderContractionPct >= 60 || liverLoad >= 68)) {
      loggedFatAlcohol = true;
      log(
        liverLoad >= 75 ? 'critical' : 'warn',
        '고지방·알코올 → 담낭 수축 / 간 해독 부하',
        `담낭 수축 ${Math.round(gi.gallbladderContractionPct)}% · 간 대사 부하 ${Math.round(liverLoad)}로 위 배출이 ${gi.duodenalKcalPerMin.toFixed(1)} kcal/분까지 느려졌습니다.`,
      );
    }
    if (!loggedHighSodium && kidneyLoad >= 65) {
      loggedHighSodium = true;
      log(
        'warn',
        '고나트륨 식사 → 신장 여과·체액 저류',
        `미배설 나트륨 ${Math.round(renal.sodiumExcessMg)} mg이 남아 혈장 삼투압 ${renal.osmolality.toFixed(0)} mOsm/kg, 갈증 지수 ${Math.round(renal.thirst)}로 상승했습니다.`,
      );
    }
    if (!loggedSplanchnic && cardio.splanchnicFlowPct >= 34) {
      loggedSplanchnic = true;
      log(
        'info',
        '소화 활성 → 내장 혈류 집중(식곤증 기여)',
        `내장 혈류가 ${cardio.splanchnicFlowPct.toFixed(1)}%까지 증가하며 심박수 ${Math.round(cardio.heartRate)} bpm · 심박출량 ${cardio.cardiacOutput.toFixed(1)} L/분으로 보상 상승했습니다.`,
      );
    }
    if (!loggedFiberMotility && colonMotility >= 62) {
      loggedFiberMotility = true;
      log(
        'info',
        '고섬유·수분 → 대장 연동운동 촉진',
        `장내 발효로 단쇄지방산(SCFA) 지수가 ${Math.round(gi.scfaRelative)}까지 오르며 대장 연동 지수가 ${Math.round(colonMotility)}로 활발해졌습니다.`,
      );
    }
    if (!loggedFastingCaf && neuro.caffeineAutonomicDrive >= 0.72 && stomachFillPct < 25) {
      loggedFastingCaf = true;
      log(
        neuro.caffeineAutonomicDrive >= 1 ? 'critical' : 'warn',
        '공복 → 고카페인 → 코르티솔/교감신경 과각성',
        `공복 상태에서 혈중 카페인 ${neuro.caffeineConcMgL.toFixed(1)} mg/L(수용체 점유 ${Math.round(neuro.occupancy * 100)}%)로 코르티솔 ${Math.round(neuro.cortisol)} nmol/L, 교감신경 ${Math.round(neuro.sympathetic)}까지 올라갔습니다.`,
      );
    }
    if (!loggedPostureCollapse && postureCollapseDeg >= 6 && !loggedReactiveDip) {
      loggedPostureCollapse = true;
      log(
        'warn',
        '피로 누적 → 거북목 심화',
        `졸림 지수(KSS ${neuro.kss.toFixed(1)})가 올라가며 경추 각도가 +${postureCollapseDeg.toFixed(1)}° 앞으로 기울어지고 있습니다.`,
      );
    }
    if (!loggedCervicalAlert && cervicalLoad >= 70) {
      loggedCervicalAlert = true;
      log(
        'critical',
        '경추 과부하 → 교감신경 긴장 상승',
        `C7 압축력 ${Math.round(loads.c7CompressiveN)} N(유효 하중 ${loads.effectiveHeadWeightKg.toFixed(1)} kg) · 심부굴곡근 피로 ${Math.round(poolFatigueIndex(biomech.cervicalExtensor, scaleDemand(loads.cervicalDemandPctMvc, strengthFactor)))}%로 통증 피드백이 집중력을 떨어뜨리고 있습니다.`,
      );
    }
    if (!loggedSpineOverload && loads.discPressureMPa >= 1.1) {
      loggedSpineOverload = true;
      log(
        'warn',
        '구부정한 착석 → 요추 추간판 내압 급등',
        `L4/L5 압축력 ${Math.round(loads.l4l5CompressiveN)} N · 추간판 내압 ${loads.discPressureMPa.toFixed(2)} MPa로 직립(약 0.5 MPa) 대비 2배 이상입니다.`,
      );
    }
    if (!loggedPressureSurge && cardio.systolic >= 150) {
      loggedPressureSurge = true;
      log(
        'warn',
        '교감신경 과활성 → 혈압 서지',
        `혈압이 ${Math.round(cardio.systolic)}/${Math.round(cardio.diastolic)} mmHg, 심근부담지수(RPP) ${Math.round((cardio.heartRate * cardio.systolic) / 100)}까지 올라갔습니다.`,
      );
    }
    if (!loggedHypoventilation && resp.spo2 <= 95.2 && !isSleeping) {
      loggedHypoventilation = true;
      log(
        'warn',
        '복압 상승 → 횡격막 제한 → 얕은 호흡',
        `횡격막 가동률 ${Math.round(resp.diaphragmExcursionPct)}%로 1회 호흡량이 ${Math.round(resp.tidalVolume)} ml까지 줄어 SpO₂가 ${resp.spo2.toFixed(1)}%로 내려갔습니다.`,
      );
    }
    if (!loggedBac && metab.bloodAlcoholGL >= 0.3) {
      loggedBac = true;
      log(
        metab.bloodAlcoholGL >= 0.8 ? 'critical' : 'warn',
        '알코올 → 혈중 농도 상승 · 아세트알데히드 축적',
        `혈중알코올농도 ${(metab.bloodAlcoholGL / 10).toFixed(3)}%(아세트알데히드 ${metab.acetaldehyde.toFixed(1)} µmol/L)로 완전 분해까지 약 ${hoursToSober(metab.bloodAlcoholGL).toFixed(1)}시간이 필요합니다.`,
      );
    }
    if (!loggedDehydration && dehydrationPct() >= 1.2) {
      loggedDehydration = true;
      log(
        'warn',
        '수분 손실 → 혈장량 감소 → 보상성 빈맥',
        `체수분이 체중의 ${dehydrationPct().toFixed(1)}% 감소해 혈장량 ${renal.plasmaVolumeL.toFixed(2)} L, 기립 혈압 강하 ${Math.round(cardio.orthostaticDrop)} mmHg로 심박수가 보상 상승했습니다.`,
      );
    }
    if (!loggedSleepPressure && !isSleeping && neuro.sleepPressure >= 0.82) {
      loggedSleepPressure = true;
      log(
        'info',
        '항상성 수면압(Process S) 포화',
        `수면압이 ${(neuro.sleepPressure * 100).toFixed(0)}%에 도달했고 반응속도가 ${Math.round(neuro.reactionTimeMs)} ms로 느려졌습니다. 카페인은 아데노신 수용체를 가릴 뿐 수면압 자체를 낮추지 못합니다.`,
      );
    }
    if (inp.movement[minute] >= 0.7 && !loggedStretchRelief) {
      stretchEventsSeen++;
      if (stretchEventsSeen >= 2 && cervicalLoad < 42) {
        loggedStretchRelief = true;
        log(
          'info',
          '주기적 스트레칭 → 근피로 기울기 완화',
          `반복적인 회복 활동으로 승모근 피로 운동단위가 ${Math.round(poolFatigueIndex(biomech.trapezius, scaleDemand(loads.trapeziusDemandPctMvc, strengthFactor)))}% 수준에서 안정화되고 있습니다.`,
        );
      }
    }
  };

  // --- helpers that close over the loop state -------------------------------------
  let effectiveNeckDeg = 10;
  let effectiveSlouch = 0.18;
  let postureCollapseDeg = 0;
  // Driver records are allocated once and mutated in place: the hot loop runs 1440 times and
  // must not generate garbage, or the whole-day solve misses its interactive frame budget.
  const giDrivers: GiDrivers = {
    sympathetic01: 0.28,
    movement01: 0,
    upright01: 1,
    isSleeping: false,
    intraAbdominalPressure: 12,
    coreTempC: 36.8,
  };
  const metabDrivers: MetabolismDrivers = {
    carbAbsorptionGMin: 0,
    fatAbsorptionGMin: 0,
    proteinAbsorptionGMin: 0,
    alcoholAbsorptionGMin: 0,
    mets: 1.2,
    adrenaline01: 0,
    cortisolRelative: 0.3,
    isSleeping: false,
    gastricFill01: 0,
    cck: 6,
    coreTempC: 36.8,
    inflammation01: 1,
    contractionUptake: 1,
    lactate: 1,
    workFrac: 0.1,
    muscleGlycogen01: 0.72,
    cycleInsulinFactor: 1,
    luteal01: 0,
    thyroidFactor: 1,
    clockHour: 6,
  };
  const neuroDrivers: NeuroDrivers = {
    timeMin: 0,
    isSleeping: false,
    stressInput: 0,
    caffeineAbsorbedMgMin: 0,
    gastricFill01: 0,
    glucose: GLUCOSE_BASELINE,
    glucoseFalling: false,
    splanchnicFlowPct: 22,
    alcohol01: 0,
    acetaldehyde: 0,
    coreTempC: 36.8,
    movement01: 0,
    painLoad: 8,
    hypoxia01: 0,
    upright01: 1,
    digestiveDemand01: 0,
    bladderUrge: 0,
    ambientTempC,
    effort01: 0,
    lutealSleepPenalty: 0,
  };
  const thyroid = createThyroidState();
  // The leptin this body carries when fed is what a fall is measured against, so a lean
  // person does not read as permanently starving.
  // A well-fed day's mean, which is what a fall is measured against: not the peak after a
  // meal, and not the trough of a fast.
  const leptinFed = clampNum(0.52 * body.fatMassKg * 0.72, 0.5, 60);
  const thyroidDrivers: ThyroidDrivers = {
    timeMin: 0,
    leptin: leptinFed,
    leptinFed,
    cortisol: 330,
    il6: 1,
    skinTempC: 33.2,
  };
  const cerebral = createCerebralState();
  const cerebralDrivers: CerebralDrivers = {
    map: 88,
    paCo2: 40,
    paO2: 95,
    upright01: 1,
    volumeRatio: 1,
    sympathetic01: 0,
    vagal01: 0.5,
    splanchnicFlowPct: 21,
    alcohol01: 0,
    age: profile.age,
    isSleeping: false,
    rem01: 0,
    slowWave01: 0,
  };
  // Seeded at the PaCO2 this body has been living at, which in the luteal phase is already
  // several mmHg below the textbook forty.
  const electrolytes = createElectrolyteState(40 - progesteroneVentilatoryDrive(reproductive));
  const electrolyteDrivers: ElectrolyteDrivers = {
    paCo2: 40,
    lactate: 1,
    ketones: 0.12,
    insulin: 9,
    adrenaline01: 0,
    aldosterone: 30,
    effort01: 0,
    potassiumAbsorptionMmolMin: 0,
    sodium: 140,
    albuminGDl: 4.3,
  };
  const immuneDrivers: ImmuneDrivers = {
    timeMin: 0,
    sleepDebtMin: 0,
    visceralFatKg: body.visceralFatKg,
    painLoad: 8,
    exertion01: 0,
    cortisol: 330,
    acetaldehyde: 0,
    coreTempC: 36.8,
  };
  const thermalDrivers: ThermalDrivers = {
    eeKcalMin: 1.2,
    workFrac: 0,
    ambientTempC,
    humidityPct,
    clothingClo,
    alcohol01: 0,
    capsaicin01: 0,
    sympathetic01: 0.28,
    circadianOffsetC: 0,
    movement01: 0,
    isSleeping: false,
    lutealOffsetC: 0,
  };
  const cardioDrivers: CardioDrivers = {
    sympathetic01: 0.28,
    vagal01: 0.5,
    sleepDip01: 0,
    vo2MlMin: 250,
    sao2Frac: 0.975,
    paO2: 95,
    mets: 1.2,
    volumeRatio: 1,
    coreTempC: 36.8,
    skinBloodFlow01: 0.2,
    digestiveDemand01: 0,
    alcohol01: 0,
    upright01: 1,
    movement01: 0,
    isSleeping: false,
    painDrive01: 0,
    ph: 7.4,
    thyroidChronotropyBpm: 0,
  };
  const respDrivers: RespDrivers = {
    vco2LMin: 0.2,
    vo2LMin: 0.25,
    rq: 0.82,
    sympathetic01: 0.28,
    intraAbdominalPressure: 12,
    gastricFill01: 0,
    slouch01: 0.18,
    lactate: 1,
    ketones: 0.1,
    isSleeping: false,
    alcohol01: 0,
    mets: 1.2,
    bicarbonate: 24.5,
    ph: 7.4,
    effort01: 0,
    progesteroneDrive: 0,
  };
  const renalDrivers: RenalDrivers = {
    waterAbsorptionMlMin: 0,
    gutSecretionMlMin: 0,
    sodiumAbsorptionMgMin: 0,
    sweatRateGMin: 0,
    minuteVentilationLMin: 6,
    eeKcalMin: 1.2,
    glucose: GLUCOSE_BASELINE,
    map: body.mapSetpointMmHg,
    alcohol01: 0,
    caffeinePlasmaMg: 0,
    isSleeping: false,
    ambientTempC,
    lutealRetention: 0,
  };
  const biomechDrivers = {
    loads,
    movement01: 0,
    isSleeping: false,
    recoveryMult: cal.recoveryMult,
    strength01: strengthFactor,
    axialLoad01: 1,
  };

  function dehydrationPct(): number {
    return clampNum(
      ((body.totalBodyWaterL - renal.bodyWaterL) / profile.weightKg) * 100,
      -2,
      8,
    );
  }

  function weightedGi(): number {
    return clampNum(gi.gutCarbKa > 0 ? (gi.gutCarbKa - 0.008) / 0.00052 : 60, 35, 95);
  }

  function postprandialDip(): number {
    // A fasting glucose of 85 mg/dL is normal, not a post-prandial crash: the absolute-level
    // term only counts fully while the last meal is still being absorbed.
    const fedRecently = clampNum((300 - metab.minutesSinceMeal) / 150, 0, 1);
    const rawDip = clampNum((88 - metab.glucose) / 14, 0, 1) * (0.3 + 0.7 * fedRecently);
    const dropFromPeak = peakGlucoseTracker - metab.glucose;
    const insulinOverhang = clampNum((metab.insulinAction - 0.0069) / 0.018, 0, 1);
    const reactive = clampNum(dropFromPeak / 48, 0, 1) * insulinOverhang * 0.72;
    return clampNum(Math.max(rawDip, reactive), 0, 1);
  }

  // ---- Whole-body integration step ----
  // `minute` is the clock time at the END of the stride and `dt` its length; for a coarse
  // stride the block's inputs are constant, so indexing the end minute reads the same value
  // every minute of the block would have given.
  function advance(minute: number, dt: number): void {
    integrationSteps++;
    const isSleeping = minute >= SLEEP_START_MIN;
    const stressInput = isSleeping ? 0.04 : inp.stress[minute];
    const movement01 = isSleeping ? 0 : inp.movement[minute];
    const seated = inp.seated[minute] === 1;
    const upright01 = isSleeping ? 0 : seated ? 0.85 : 1;

    // ---------- 1. Ingestion ----------
    const carbIn = inp.carbG[minute];
    const bulkIn = inp.bulkMl[minute] + inp.drinkMl[minute];
    if (
      carbIn > 0 ||
      inp.fatG[minute] > 0 ||
      inp.proteinG[minute] > 0 ||
      inp.caffeineMg[minute] > 0 ||
      inp.drinkMl[minute] > 0 ||
      inp.alcoholG[minute] > 0
    ) {
      ingest(gi, {
        carbG: carbIn,
        glycemicIndex: carbIn > 0 ? inp.giWeighted[minute] / carbIn : 60,
        fatG: inp.fatG[minute],
        proteinG: inp.proteinG[minute],
        fiberG: inp.fiberG[minute],
        sodiumMg: inp.sodiumMg[minute],
        waterMl: inp.waterMl[minute] + inp.drinkMl[minute],
        alcoholG: inp.alcoholG[minute],
        caffeineMg: inp.caffeineMg[minute],
        spiciness: inp.spice[minute],
        bulkMl: bulkIn,
        eatingSpeedMod: inp.speedMod[minute],
        foodOrderMod: inp.orderMod[minute],
      });
      if (inp.speedMod[minute] > 1.05) {
        speedStressPool = clampNum(speedStressPool + 0.09, 0, 1);
      } else if (inp.speedMod[minute] < 0.95) {
        speedStressPool = clampNum(speedStressPool - 0.04, 0, 1);
      }
      activeSpeedMod = inp.speedMod[minute];
    }
    speedStressPool *= Math.exp(-0.009 * dt);
    if (gi.stomachVolumeMl < 90) activeSpeedMod = 1;

    // ---------- 2. Gastrointestinal tract ----------
    const symp01 = clamp01(neuro.sympathetic / 100);
    giDrivers.sympathetic01 = symp01;
    giDrivers.movement01 = movement01;
    giDrivers.upright01 = upright01;
    giDrivers.isSleeping = isSleeping;
    giDrivers.intraAbdominalPressure = intraAbdominalPressure;
    giDrivers.coreTempC = thermal.coreTempC;
    stepReproductive(reproductive, cycleParams, minute);
    thyroidDrivers.timeMin = minute;
    thyroidDrivers.leptin = metab.leptin;
    thyroidDrivers.cortisol = neuro.cortisol;
    thyroidDrivers.il6 = immune.il6;
    thyroidDrivers.skinTempC = thermal.skinTempC;
    stepThyroid(thyroid, thyroidDrivers, dt);
    stepGi(gi, giDrivers, dt, body.stomachCapacityMl, profile.weightKg);
    const gastricFill01 = clamp01(gi.stomachVolumeMl / (body.stomachCapacityMl * 0.7));
    const digestiveDemand01 = clamp01(gi.duodenalKcalPerMin / 3);

    // ---------- 3. Metabolism ----------
    // A deliberate session overrides the ambient activity level rather than adding to it:
    // you are not also at your desk while you are running.
    const sessionMets = inp.exerciseMets[minute];
    const mets = isSleeping
      ? 0.95
      : sessionMets > 0
        ? sessionMets
        : clampNum((seated ? 1.3 : 1.55) + movement01 * 3.1 + stressInput * 0.1, 0.9, 11);

    // ---------- 2b. Oxygen uptake kinetics, lactate and the exercise fuel mix ----------
    exerciseDrivers.mets = mets;
    exerciseDrivers.glycogen01 = clamp01(metab.muscleGlycogenG / metabParams.muscleGlycogenCapacityG);
    exerciseDrivers.coreTempC = thermal.coreTempC;
    exerciseDrivers.dehydration01 = clamp01(dehydrationPct() / 100);
    exerciseDrivers.isSleeping = isSleeping;
    stepExercise(exercise, exerciseParams, exerciseDrivers, dt);
    // Oxygen uptake, not the nominal workload, is what the rest of the body answers: during
    // the first minute of an effort the body is still catching up with the demand.
    const effectiveMets = exercise.vo2MlKgMin / MET_ML_KG_MIN;
    // Contraction opens a glucose route that does not need insulin, and it stays open for
    // hours afterwards: the clearest acute metabolic benefit of a session.
    metabDrivers.contractionUptake = exerciseGlucoseDisposal(exercise.glut4);
    metabDrivers.lactate = exercise.lactate;
    metabDrivers.workFrac = clamp01(exercise.vo2MlKgMin / exerciseParams.vo2MaxMlKgMin);
    metabDrivers.muscleGlycogen01 = exerciseDrivers.glycogen01;
    metabDrivers.carbAbsorptionGMin = gi.carbAbsorptionGMin;
    metabDrivers.fatAbsorptionGMin = gi.fatAbsorptionGMin;
    metabDrivers.proteinAbsorptionGMin = gi.proteinAbsorptionGMin;
    metabDrivers.alcoholAbsorptionGMin = gi.alcoholAbsorptionGMin;
    metabDrivers.mets = effectiveMets;
    metabDrivers.adrenaline01 = neuro.adrenaline;
    metabDrivers.cortisolRelative = clamp01(neuro.cortisol / 600);
    metabDrivers.isSleeping = isSleeping;
    metabDrivers.gastricFill01 = gastricFill01;
    metabDrivers.cck = gi.cck;
    metabDrivers.coreTempC = thermal.coreTempC;
    prevGlucose = metab.glucose;
    metabDrivers.cycleInsulinFactor = cycleInsulinSensitivity(reproductive);
    metabDrivers.luteal01 = reproductive.luteal01;
    metabDrivers.thyroidFactor = metabolicRateFactor(thyroid);
    metabDrivers.clockHour = ((minute + 360) % 1440) / 60;
    stepMetabolism(metab, metabParams, metabDrivers, dt);

    // Rolling postprandial peak tracker for the reactive-dip detector
    if (metab.glucose > peakGlucoseTracker) peakGlucoseTracker = metab.glucose;
    else peakGlucoseTracker = Math.max(metab.glucose, peakGlucoseTracker - 0.075 * dt);

    const alcohol01 = clamp01(metab.bloodAlcoholGL / 1.2);

    // ---------- 4. Neuro / arousal ----------
    neuroDrivers.timeMin = minute;
    neuroDrivers.isSleeping = isSleeping;
    neuroDrivers.stressInput = stressInput;
    neuroDrivers.caffeineAbsorbedMgMin = gi.caffeineAbsorptionMgMin;
    neuroDrivers.gastricFill01 = gastricFill01;
    neuroDrivers.glucose = metab.glucose;
    neuroDrivers.glucoseFalling = metab.glucose < prevGlucose;
    neuroDrivers.splanchnicFlowPct = cardio.splanchnicFlowPct;
    neuroDrivers.alcohol01 = alcohol01;
    neuroDrivers.acetaldehyde = metab.acetaldehyde;
    neuroDrivers.coreTempC = thermal.coreTempC;
    neuroDrivers.movement01 = movement01;
    neuroDrivers.painLoad = painLoad;
    neuroDrivers.hypoxia01 = hypoxia01;
    neuroDrivers.upright01 = upright01;
    neuroDrivers.digestiveDemand01 = digestiveDemand01;
    neuroDrivers.bladderUrge = clampNum((renal.bladderMl / body.bladderCapacityMl) * 115 - 12, 0, 100);
    neuroDrivers.ambientTempC = ambientTempC;
    neuroDrivers.effort01 = effortReserve(exercise.vo2MlKgMin, exerciseParams.vo2MaxMlKgMin);
    neuroDrivers.lutealSleepPenalty = lutealSleepPenalty(reproductive);
    stepNeuro(neuro, neuroParams, neuroDrivers, dt);

    // ---------- 4b. Systemic inflammation ----------
    immuneDrivers.timeMin = minute;
    immuneDrivers.sleepDebtMin = neuro.sleepDebtMin;
    immuneDrivers.painLoad = painLoad;
    immuneDrivers.exertion01 = clamp01((effectiveMets - 1.6) / 7);
    immuneDrivers.cortisol = neuro.cortisol;
    immuneDrivers.acetaldehyde = metab.acetaldehyde;
    immuneDrivers.coreTempC = thermal.coreTempC;
    stepImmune(immune, immuneDrivers, dt);
    // Repair is not a constant: growth hormone from slow-wave sleep speeds it, inflammation
    // slows it, so a night without deep sleep leaves the muscle roughly where it started.
    biomechDrivers.recoveryMult =
      cal.recoveryMult * tissueRepairFactor(neuro.growthHormone, immune.il6);
    metabDrivers.inflammation01 = insulinSensitivityFactor(immune.il6);

    // ---------- 5. Posture resolution & musculoskeletal loading ----------
    const inputNeck = isSleeping ? 4 : inp.neck[minute];
    const inputSlouch = isSleeping ? 0.08 : inp.slouch[minute];
    const dip = postprandialDip();
    postureCollapseDeg =
      isSleeping || movement01 > 0.4
        ? 0
        : clampNum(
            dip * 13.5 +
              Math.max(0, cervicalLoad - 45) * 0.09 +
              Math.max(0, neuro.kss - 4.2) * 1.15 +
              sleepDebtFrac * 2.2,
            0,
            17,
          );
    const slouchCollapse =
      isSleeping || movement01 > 0.4
        ? 0
        : clampNum(dip * 0.26 + Math.max(0, trapeziusLoad - 45) * 0.0025 + Math.max(0, neuro.kss - 5) * 0.02, 0, 0.3);
    // A movement/stretch break is not a smaller desk angle, it is standing up: blend the
    // desk posture toward a neutral, unloaded one in proportion to the movement pulse.
    const postureRelief = movement01 * 0.95;
    effectiveNeckDeg = clampNum(
      (inputNeck + postureCollapseDeg) * (1 - postureRelief) + 6 * postureRelief,
      0,
      60,
    );
    effectiveSlouch = clampNum(
      (inputSlouch + slouchCollapse) * (1 - postureRelief) + 0.08 * postureRelief,
      0,
      1,
    );

    // Lying down takes gravity off the column: supine L4/L5 pressure is about a fifth of
    // standing, and the neck extensors stop holding the head up altogether. Without this the
    // model would keep the spine loaded and the postural muscles working all night, so disc
    // creep would never recover and overnight muscle recovery would be badly understated.
    const recumbent = isSleeping ? 0.12 : 1;
    computeSpineLoads(
      isSleeping ? 0 : effectiveNeckDeg,
      isSleeping ? 0 : effectiveSlouch,
      seated,
      body.headMassKg * recumbent,
      body.trunkAboveL5Kg * recumbent,
      movement01,
      seated,
      loads,
    );
    biomechDrivers.loads = loads;
    biomechDrivers.movement01 = movement01;
    biomechDrivers.isSleeping = isSleeping;
    biomechDrivers.axialLoad01 = isSleeping ? 0 : 1;
    stepBiomech(biomech, biomechDrivers, dt);

    const cervFatigue = poolFatigueIndex(
      biomech.cervicalExtensor,
      scaleDemand(loads.cervicalDemandPctMvc, strengthFactor),
    );
    const trapFatigue = poolFatigueIndex(
      biomech.trapezius,
      scaleDemand(loads.trapeziusDemandPctMvc, strengthFactor),
    );
    const erectorFatigue = poolFatigueIndex(
      biomech.erectorSpinae,
      scaleDemand(loads.erectorDemandPctMvc, strengthFactor),
    );
    const cervMechanical = clampNum(((loads.c7CompressiveN - 45) / 255) * 100, 0, 100);
    const lumbarMechanical = clampNum(((loads.l4l5CompressiveN - 420) / 1800) * 100, 0, 100);
    cervicalLoad = clampNum(0.45 * cervMechanical + 0.55 * cervFatigue, 4, 100);
    trapeziusLoad = clampNum(0.4 * (loads.trapeziusDemandPctMvc * 1.6) + 0.6 * trapFatigue, 4, 100);
    lumbarLoad = clampNum(0.5 * lumbarMechanical + 0.5 * erectorFatigue, 4, 100);
    painLoad = clampNum(cervicalLoad * 0.55 + trapeziusLoad * 0.3 + lumbarLoad * 0.15, 0, 100);

    // ---------- 6. Thermoregulation ----------
    thermalDrivers.eeKcalMin = metab.eeKcalMin;
    thermalDrivers.workFrac = effortReserve(exercise.vo2MlKgMin, exerciseParams.vo2MaxMlKgMin);
    thermalDrivers.clothingClo = isSleeping ? clothingClo + 0.9 : clothingClo;
    thermalDrivers.alcohol01 = alcohol01;
    thermalDrivers.capsaicin01 = clamp01(gi.stomachCapsaicin / 1.4);
    thermalDrivers.sympathetic01 = symp01;
    thermalDrivers.circadianOffsetC = circadianTempOffset(minute);
    thermalDrivers.movement01 = movement01;
    thermalDrivers.isSleeping = isSleeping;
    thermalDrivers.lutealOffsetC = lutealTempOffsetC(reproductive);
    stepThermal(thermal, thermalParams, thermalDrivers, dt);

    // ---------- 7. Cardiovascular ----------
    const volumeRatio = clampNum(renal.plasmaVolumeL / body.plasmaVolumeL, 0.82, 1.1);
    cardioDrivers.sympathetic01 = symp01;
    cardioDrivers.sleepDip01 = isSleeping ? sleepDipFor(neuro.stage) : 0;
    // Energy expenditure converts to oxygen consumption through the caloric equivalent of
    // oxygen at the current respiratory quotient. SpO2 and PaO2 come from the previous
    // minute's gas exchange, which is the circulation delay the body has anyway.
    cardioDrivers.vo2MlMin = (metab.eeKcalMin / caloricEquivalent(metab.rq)) * 1000;
    cardioDrivers.sao2Frac = resp.spo2 / 100;
    cardioDrivers.paO2 = resp.paO2;
    cardioDrivers.vagal01 = clamp01(neuro.vagal / 100);
    cardioDrivers.mets = effectiveMets;
    cardioDrivers.volumeRatio = volumeRatio;
    cardioDrivers.coreTempC = thermal.coreTempC;
    cardioDrivers.skinBloodFlow01 = thermal.skinBloodFlow01;
    cardioDrivers.digestiveDemand01 = digestiveDemand01;
    cardioDrivers.alcohol01 = alcohol01;
    cardioDrivers.upright01 = upright01;
    cardioDrivers.movement01 = movement01;
    cardioDrivers.isSleeping = isSleeping;
    cardioDrivers.painDrive01 = clamp01(neuro.painPerception / 100);
    cardioDrivers.ph = electrolytes.ph;
    cardioDrivers.thyroidChronotropyBpm = thyroidChronotropy(thyroid);
    stepCardio(cardio, cardioParams, cardioDrivers, dt);

    // ---------- 8. Respiration ----------
    const vo2LMin = metab.eeKcalMin / caloricEquivalent(metab.rq);
    respDrivers.vco2LMin = vo2LMin * metab.rq;
    respDrivers.vo2LMin = vo2LMin;
    respDrivers.rq = metab.rq;
    respDrivers.sympathetic01 = symp01;
    respDrivers.intraAbdominalPressure = intraAbdominalPressure;
    respDrivers.gastricFill01 = gastricFill01;
    respDrivers.slouch01 = effectiveSlouch;
    respDrivers.lactate = metab.lactate;
    respDrivers.ketones = metab.ketones;
    respDrivers.isSleeping = isSleeping;
    respDrivers.alcohol01 = alcohol01;
    respDrivers.mets = effectiveMets;
    // Bicarbonate and pH are last minute's, because the electrolyte module needs this
    // minute's PaCO2 to produce them. A minute's lag on a pool with a time constant of hours
    // is immaterial; the other way round would lag the fast half of the system instead.
    respDrivers.bicarbonate = electrolytes.bicarbonate;
    respDrivers.ph = electrolytes.ph;
    respDrivers.effort01 = effortReserve(exercise.vo2MlKgMin, exerciseParams.vo2MaxMlKgMin);
    respDrivers.progesteroneDrive = progesteroneVentilatoryDrive(reproductive);
    stepResp(resp, respParams, respDrivers, dt);
    hypoxia01 = clamp01((97 - resp.spo2) / 6);

    // ---------- 9. Renal / fluid ----------
    renalDrivers.waterAbsorptionMlMin = gi.waterAbsorptionMlMin;
    renalDrivers.gutSecretionMlMin = gi.secretionMlMin;
    renalDrivers.sodiumAbsorptionMgMin = gi.sodiumAbsorptionMgMin;
    renalDrivers.sweatRateGMin = thermal.sweatRateGMin;
    renalDrivers.minuteVentilationLMin = resp.minuteVentilation;
    renalDrivers.eeKcalMin = metab.eeKcalMin;
    renalDrivers.glucose = metab.glucose;
    renalDrivers.map = cardio.map;
    renalDrivers.alcohol01 = alcohol01;
    renalDrivers.caffeinePlasmaMg = neuro.caffeinePlasmaMg;
    renalDrivers.isSleeping = isSleeping;
    renalDrivers.lutealRetention = lutealFluidRetention(reproductive);
    stepRenal(renal, renalParams, renalDrivers, dt);

    // ---------- 9b. Acid-base and electrolytes ----------
    electrolyteDrivers.paCo2 = resp.paCo2;
    electrolyteDrivers.lactate = metab.lactate;
    electrolyteDrivers.ketones = metab.ketones;
    electrolyteDrivers.insulin = metab.insulin;
    electrolyteDrivers.adrenaline01 = clamp01(neuro.adrenaline / 100);
    electrolyteDrivers.aldosterone = renal.aldosterone;
    electrolyteDrivers.effort01 = effortReserve(exercise.vo2MlKgMin, exerciseParams.vo2MaxMlKgMin);
    // No food table carries potassium, so it is estimated from the energy being absorbed at
    // the ~20 mmol per 1000 kcal a mixed diet runs at. It sets the slow drift of the
    // whole-body level, not the minute-to-minute shifts, so the approximation is a cheap one.
    electrolyteDrivers.potassiumAbsorptionMmolMin =
      (gi.carbAbsorptionGMin * 4 + gi.proteinAbsorptionGMin * 4 + gi.fatAbsorptionGMin * 9) * 0.02;
    electrolyteDrivers.sodium = sodiumConcentration(renal);
    // Albumin concentrates and dilutes with the plasma it is dissolved in, so a dehydrated
    // subject reads a higher one. It matters here because albumin carries most of the gap.
    electrolyteDrivers.albuminGDl = clampNum(
      4.3 * (renalParams.baselinePlasmaL / Math.max(1.5, renal.plasmaVolumeL)),
      3.2,
      5.6,
    );
    stepElectrolytes(electrolytes, electrolyteDrivers, dt);

    // ---------- 9c. The cerebral circulation ----------
    cerebralDrivers.map = cardio.map;
    cerebralDrivers.paCo2 = resp.paCo2;
    cerebralDrivers.paO2 = resp.paO2;
    cerebralDrivers.upright01 = upright01;
    cerebralDrivers.volumeRatio = renal.plasmaVolumeL / renalParams.baselinePlasmaL;
    cerebralDrivers.sympathetic01 = clamp01(neuro.sympathetic / 100);
    cerebralDrivers.vagal01 = clamp01(neuro.vagal / 100);
    cerebralDrivers.splanchnicFlowPct = cardio.splanchnicFlowPct;
    cerebralDrivers.alcohol01 = alcohol01;
    cerebralDrivers.isSleeping = isSleeping;
    cerebralDrivers.rem01 = neuro.stage === 'rem' ? 1 : 0;
    cerebralDrivers.slowWave01 = clamp01(neuro.slowWaveActivity / 100);
    stepCerebral(cerebral, cerebralDrivers, dt);
    cardio.cerebralPerfusion = cerebral.perfusionIndex;
    cardio.orthostaticDrop = cerebral.orthostaticDropMmHg;
    if (renal.bladderMl >= body.bladderCapacityMl * 0.82) {
      voidBladder(renal);
      voidCount++;
      if (isSleeping) nocturiaCount++;
    }

    // ---------- 10. Mechanical & derived abdominal state ----------
    const stomachFill01 = gastricFill01;
    const smallFill01 = clamp01(gi.smallBowelVolumeMl / 440);
    // A hypertonic load (instant noodles, heavily salted stew) pulls water into the lumen
    // osmotically, so the same swallowed volume distends the gut considerably more.
    bloating = clampNum(
      stomachFill01 * 50 +
        smallFill01 * 22 +
        (gi.colonGasMl / 700) * 26 +
        clampNum(gi.gutSodiumMg / 55, 0, 15) +
        clampNum((renal.edemaIndex - 10) * 0.8, 0, 20),
      0,
      100,
    );
    const fastPenalty = speedStressPool * 14 + (activeSpeedMod > 1.05 ? 6 : activeSpeedMod < 0.95 ? -5 : 0);
    intraAbdominalPressure = clampNum(
      effectiveSlouch * 44 + stomachFill01 * 36 + bloating * 0.24 + fastPenalty + (seated ? 3 : 0),
      5,
      100,
    );
    const les = lesPressure(gi, intraAbdominalPressure);
    const gerdGate = stomachFill01 * 100 > 18 ? clampNum((stomachFill01 * 100 - 12) / 52, 0.2, 1) : 0.1;
    const stomachKcal =
      gi.stomachCarbG * 4 + gi.stomachProteinG * 4 + gi.stomachFatG * 9 + gi.stomachAlcoholG * 7;
    const fatFraction = clamp01((gi.stomachFatG * 9) / Math.max(1, stomachKcal));
    const acidLoadNow = clampNum(gi.acidSecretionIndex * 0.78 + ((6.5 - gi.gastricPh) / 5.4) * 24, 0, 100);
    gerdRisk = clampNum(
      gerdGate *
        (intraAbdominalPressure * 0.56 +
          acidLoadNow * 0.34 +
          gi.stomachCapsaicin * 22 +
          fatFraction * 18 +
          alcohol01 * 16 +
          (activeSpeedMod > 1.05 ? 12 : activeSpeedMod < 0.95 ? -8 : 0)) *
        clampNum(1.45 - les / 24, 0.6, 1.5),
      0,
      100,
    );

  }

  // ---- Adaptive solver ----
  // The body does not change at a uniform rate: a stomach emptying a 750 kcal meal needs a
  // one-minute stride to resolve, while the eighth hour of an undisturbed fast is a set of
  // slow exponentials that a five-minute stride tracks to within a rounding error. Striding
  // through the quiet stretches is what keeps a full-fidelity 24 h solve interactive.
  emit(0, 0);
  let lastGlucose = metab.glucose;
  let lastInsulin = metab.insulin;
  let lastGastric = gi.stomachVolumeMl;
  let lastStrideMin = SUBSTEP_MINUTES;
  for (let blockStart = 0; blockStart < TOTAL_MINUTES; blockStart += STEP_MINUTES) {
    const stepIndex = blockStart / STEP_MINUTES + 1;
    const blockEnd = blockStart + STEP_MINUTES;
    // What decides the stride is how fast things are *moving*, not their absolute level: a
    // chylomicron pool clearing at 1% a minute, or glucose drifting by a tenth of a mg/dL a
    // minute, is tracked just as well in five-minute strides as in one-minute ones.
    const glucoseRate = Math.abs(metab.glucose - lastGlucose) / lastStrideMin;
    const insulinRate = Math.abs(metab.insulin - lastInsulin) / lastStrideMin;
    const gastricRate = Math.abs(gi.stomachVolumeMl - lastGastric) / lastStrideMin;
    const quiescent =
      inp.blockUniform[stepIndex] === 1 &&
      glucoseRate < 0.22 &&
      gi.carbAbsorptionGMin < 0.03 &&
      // Fat and protein arrive over many hours at a nearly constant trickle. A steady
      // trickle is not something moving fast, so it does not need a one-minute step; what
      // would need one is the trickle changing, and that shows up in the glucose rate
      // above and in the gastric emptying gate below.
      gi.fatAbsorptionGMin < 0.07 &&
      gi.proteinAbsorptionGMin < 0.09 &&
      gi.alcoholAbsorptionGMin < 0.004 &&
      gi.caffeineAbsorptionMgMin < 0.05 &&
      // Likewise the stomach: a fatty meal sits in it for hours, emptying at a steady few
      // millilitres a minute. What matters is that rate, not the volume still there.
      gastricRate < 2.5 &&
      // Insulin is judged the same way as glucose, by how fast it is moving. Gating on its
      // absolute level instead kept the solver at one-minute steps for hours after a meal
      // while nothing in the state was actually changing quickly.
      insulinRate < 0.3;
    lastGlucose = metab.glucose;
    lastInsulin = metab.insulin;
    lastGastric = gi.stomachVolumeMl;
    lastStrideMin = quiescent ? STEP_MINUTES : SUBSTEP_MINUTES;
    if (quiescent) {
      advance(blockEnd, STEP_MINUTES);
    } else {
      for (let minute = blockStart + 1; minute <= blockEnd; minute++) {
        advance(minute, SUBSTEP_MINUTES);
      }
    }
    emit(blockEnd, stepIndex);
  }

  // ====================================================================================
  //  Long-term projection & summary
  // ====================================================================================
  const avgCervical = sumCervical / Math.max(1, awakeSamples);
  const avgFocus = awakeCount > 0 ? sumFocusAwake / awakeCount : 0;
  const avgAlertness = awakeCount > 0 ? sumAlertness / awakeCount : 0;
  const avgNeck = awakeCount > 0 ? sumNeckEffective / awakeCount : 12;
  const avgSlouch = awakeCount > 0 ? sumSlouchEffective / awakeCount : 0.2;
  const avgMap = sumMap / STEP_COUNT;
  const avgRpp = sumRpp / STEP_COUNT;

  const neckExcess = Math.max(0, avgNeck - 14);
  const sitHours = sumSittingMinutes / 60;
  const recoverPenalty = 1 / Math.max(0.55, cal.recoveryMult);
  const neckDriftDeg30d =
    Math.round(clamp(neckExcess * 0.08 * (sitHours / 6) * recoverPenalty, 0, 6.5) * 10) / 10;
  const neckDriftDeg90d = Math.round(clamp(neckDriftDeg30d * 2.35, 0, 14.5) * 10) / 10;

  const shoulderRiskScore = Math.round(clamp(avgSlouch * 65 + (peakTrapezius / 100) * 35, 0, 100));
  const metabolicStrainScore = Math.round(
    clamp(
      (highSpikeMinutes / 180) * 44 +
        (dipMinutes / 150) * 26 +
        (peakLiverLoad > 60 ? (peakLiverLoad - 60) * 0.45 : 0) +
        (cal.glucoseSensitivity - 1) * 40,
      0,
      100,
    ),
  );
  const recoveryDebtScore = Math.round(
    clamp(
      sleepDebtFrac * 48 +
        (peakCervical > 65 ? (peakCervical - 65) * 0.8 : 0) +
        (inp.totalCaffeineMg > 350 ? 18 : 0) +
        (peakKidneyLoad > 70 ? 8 : 0) +
        peakSleepPressure * 14,
      0,
      100,
    ),
  );

  const energyBalanceKcal = metab.intakeKcal - metab.expenditureKcal;
  const longTerm: LongTermProjection = {
    neckDriftDeg30d,
    neckDriftDeg90d,
    shoulderRiskScore,
    metabolicStrainScore,
    recoveryDebtScore,
    bmrTrendNote:
      metabolicStrainScore > 60
        ? '잦은 혈당 스파이크·간/대사 부담으로 인슐린 감수성 저하 및 피로 누적 경향'
        : shoulderRiskScore > 60
          ? '라운드 숄더 고착 및 승모근 단축 주의 구간'
          : '현재 루틴은 비교적 양호한 소화·대사·자세 균형을 유지합니다.',
    // 7700 kcal ≈ 1 kg of adipose tissue
    weightChangeKg30d: Math.round(((energyBalanceKcal * 30) / 7700) * 100) / 100,
    fatMassChangeKg90d: Math.round(((energyBalanceKcal * 90 * 0.82) / 7700) * 100) / 100,
    cardiovascularLoadIndex: Math.round(clamp((avgRpp - 70) * 1.5, 0, 100)),
    insulinResistanceDrift: Math.round(
      clamp((highSpikeMinutes / 240) * 45 + (energyBalanceKcal > 0 ? energyBalanceKcal / 22 : 0), 0, 100),
    ),
    discDegenerationIndex: Math.round(clamp(biomech.microdamage * 7 + (peakL4L5 - 900) / 22, 0, 100)),
    sleepDebtHours: Math.round((neuro.sleepDebtMin / 60) * 10) / 10,
    hepaticStrainIndex: Math.round(
      clamp((peakBac * 26) + (peakLiverLoad > 55 ? (peakLiverLoad - 55) * 1.1 : 0), 0, 100),
    ),
  };

  if (cascadeLogs.length === 0) {
    cascadeLogs.push({
      timeMin: 360,
      clockLabel: formatSimTime(360),
      severity: 'info',
      domainChain: '전 도메인 안정 루프',
      message: '혈당·장기 부하와 근골격 하중이 모두 안정 구간 내에서 유지되고 있습니다.',
    });
  }
  if (nocturiaCount > 0) {
    cascadeLogs.push({
      timeMin: SLEEP_START_MIN,
      clockLabel: formatSimTime(SLEEP_START_MIN),
      severity: 'info',
      domainChain: '야간 이뇨 → 수면 분절',
      message: `수면 중 방광이 ${nocturiaCount}회 가득 차 각성이 발생했습니다(총 배뇨 ${voidCount}회 · ${Math.round(renal.cumulativeUrineMl)} ml).`,
    });
  }

  const glucoseMean = glucoseSamples > 0 ? glucoseSum / glucoseSamples : GLUCOSE_BASELINE;
  const glucoseVar =
    glucoseSamples > 0 ? Math.max(0, glucoseSumSq / glucoseSamples - glucoseMean * glucoseMean) : 0;

  const tEnd = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    steps,
    cascadeLogs: cascadeLogs.sort((a, b) => a.timeMin - b.timeMin),
    longTerm,
    summary: {
      peakGlucoseMgDl: Math.round(peakGlucose),
      minGlucoseMgDl: Math.round(minGlucose),
      peakCervicalLoad: Math.round(peakCervical),
      avgCervicalLoad: Math.round(avgCervical),
      peakTrapeziusLoad: Math.round(peakTrapezius),
      peakLumbarLoad: Math.round(peakLumbar),
      avgFocusScore: Math.round(avgFocus),
      peakSympathetic: Math.round(peakSymp),
      totalCaffeineMg: Math.round(inp.totalCaffeineMg),
      totalWaterMl: Math.round(inp.totalWaterMl),
      peakHeartRateBpm: Math.round(peakHeartRateBpm),
      peakStomachFillPct: Math.round(peakStomachFillPct),
      peakLiverLoad: Math.round(peakLiverLoad),
      peakGallbladderContraction: Math.round(peakGallbladder),
      peakKidneyLoad: Math.round(peakKidneyLoad),
      peakBloatingPct: Math.round(peakBloating),
      peakGerdRisk: Math.round(peakGerd),
      minHrvMs: Math.round(minHrv),
      computeTimeMs: Math.round((tEnd - tStart) * 100) / 100,

      peakSystolicBpMmHg: Math.round(peakSystolic),
      minSystolicBpMmHg: Math.round(minSystolic),
      avgMeanArterialPressureMmHg: Math.round(avgMap),
      peakCardiacOutputLMin: Math.round(peakCo * 10) / 10,
      minSpo2Pct: Math.round(minSpo2 * 10) / 10,
      peakCoreTempC: Math.round(peakCore * 100) / 100,
      peakBloodAlcoholPct: Math.round((peakBac / 10) * 1000) / 1000,
      hoursToSoberH: hoursToSober(peakBac),
      urineOutputMl: Math.round(renal.cumulativeUrineMl),
      minHydrationPct: Math.round(minHydration),
      peakSleepPressure: Math.round(peakSleepPressure * 100) / 100,
      avgAlertnessScore: Math.round(avgAlertness),
      peakL4L5LoadN: Math.round(peakL4L5),
      peakTrapeziusFatiguePct: Math.round(peakTrapFatigue),
      staturalLossMm: Math.round(peakStaturalLossMm * 10) / 10,
      energyBalanceKcal: Math.round(energyBalanceKcal),
      totalIntakeKcal: Math.round(metab.intakeKcal),
      totalExpenditureKcal: Math.round(metab.expenditureKcal),
      glucoseTimeInRangePct:
        glucoseSamples > 0 ? Math.round((glucoseInRange / glucoseSamples) * 100) : 100,
      glucoseStdDevMgDl: Math.round(Math.sqrt(glucoseVar) * 10) / 10,
      integrationSteps,
    },
    calibration: cal,
  };
}

// ====================================================================================
//  Live pose override (instant 3D preview without re-running the day)
// ====================================================================================

/**
 * Recomputes the biomechanical and immediately-coupled cardiorespiratory state for a
 * hand-driven pose, leaving the slow metabolic/renal state of the timeline step intact.
 */
export function computeInstantPoseLoads(
  baseStep: BioStepState,
  neckAngleDeg: number,
  slouchFactor: number,
  movementPulse: number,
  stressLevel: number,
  weightKg: number,
  heightMomentMult: number,
  bodyOverride?: { headMassKg: number; trunkAboveL5Kg: number },
): BioStepState {
  const clampedNeck = clamp(neckAngleDeg, 0, 60);
  const clampedSlouch = clamp(slouchFactor, 0, 1);
  const clampedMove = clamp(movementPulse, 0, 1);
  const clampedStress = clamp(stressLevel, 0, 1);

  const headMassKg = bodyOverride?.headMassKg ?? 0.0668 * weightKg;
  const trunkMassKg = bodyOverride?.trunkAboveL5Kg ?? 0.558 * weightKg;
  const loads = computeSpineLoads(
    clampedNeck,
    clampedSlouch,
    true,
    headMassKg,
    trunkMassKg,
    clampedMove,
    true,
  );

  const sympathetic = clampNum(
    28 + clampedStress * 52 + baseStep.vitals.neuro.caffeineOccupancyPct * 0.2 + (clampedNeck > 32 ? 8 : 0),
    10,
    100,
  );
  const sympDev = sympathetic - 55;
  const focusArousal = 100 * Math.exp((-sympDev * sympDev) / 1250);
  const reliefFactor = 1 - clampedMove * 0.35;

  const cervMechanical = clampNum(((loads.c7CompressiveN - 45) / 255) * 100, 0, 100);
  const lumbarMechanical = clampNum(((loads.l4l5CompressiveN - 420) / 1800) * 100, 0, 100);
  const cervicalLoad = clampNum(
    (cervMechanical * 0.72 * heightMomentMult + (sympathetic / 100) * 16) * reliefFactor,
    6,
    100,
  );
  const trapeziusLoad = clampNum(
    ((clampedNeck / 60) * 44 + clampedSlouch * 38 + (sympathetic / 100) * 22) * reliefFactor,
    6,
    100,
  );
  const lumbarLoad = clampNum(
    (lumbarMechanical * 0.9 + (1 - clampedMove) * 8) * heightMomentMult * reliefFactor,
    6,
    100,
  );
  const pelvicTiltDeg = clampNum(7 + clampedSlouch * 14 - clampedMove * 3, 4, 24);

  const o = baseStep.organs;
  const v = baseStep.vitals;
  const stressDiff = clampedStress - baseStep.activeStress;
  const moveDiff = clampedMove - baseStep.movementPulse;
  const slouchDiff = clampedSlouch - baseStep.effectiveSlouchFactor;

  const heartRateBpm = clampNum(o.heartRateBpm + stressDiff * 18 + moveDiff * 14, 45, 190);
  const smallIntestinePeristalsis = clampNum(
    o.smallIntestinePeristalsis - stressDiff * 24 + moveDiff * 18,
    5,
    100,
  );
  const intraAbdominalPressure = clampNum(
    o.intraAbdominalPressure + slouchDiff * 44 - moveDiff * 8,
    5,
    100,
  );
  const gerdFactor = o.stomachFillPct > 15 ? 1 : 0.25;
  const gerdRefluxRisk = clampNum(
    o.gerdRefluxRisk + slouchDiff * 36 * gerdFactor + stressDiff * 10 - moveDiff * 12,
    0,
    100,
  );
  const diaphragmExcursionPct = clampNum(
    o.diaphragmExcursionPct - slouchDiff * 22 + moveDiff * 8,
    40,
    100,
  );
  const respiratoryRateBpm = clampNum(
    o.respiratoryRateBpm + stressDiff * 3.8 + slouchDiff * 1.9 + moveDiff * 3.2,
    8,
    38,
  );
  const hrvMs = clampNum(o.hrvMs - stressDiff * 22 + moveDiff * 4, 9, 130);
  const tidalVolumeMl = Math.round(v.resp.tidalVolumeMl * (diaphragmExcursionPct / Math.max(1, o.diaphragmExcursionPct)));
  const systolic = clampNum(v.cardio.systolicBpMmHg + stressDiff * 14 + moveDiff * 10, 80, 210);
  const diastolic = clampNum(v.cardio.diastolicBpMmHg + stressDiff * 8 + moveDiff * 2, 42, 120);

  return {
    ...baseStep,
    inputNeckAngleDeg: clampedNeck,
    effectiveNeckAngleDeg: clampedNeck,
    inputSlouchFactor: clampedSlouch,
    effectiveSlouchFactor: clampedSlouch,
    postureCollapseDeg: 0,
    movementPulse: clampedMove,
    activeStress: clampedStress,
    sympathetic: r1(sympathetic),
    focusScore: r1(clampNum(focusArousal * (1 - baseStep.postprandialDip * 0.35), 0, 100)),
    effectiveHeadWeightKg: loads.effectiveHeadWeightKg,
    cervicalLoad: r1(cervicalLoad),
    trapeziusLoad: r1(trapeziusLoad),
    lumbarLoad: r1(lumbarLoad),
    pelvicTiltDeg: r1(pelvicTiltDeg),
    organs: {
      ...o,
      heartRateBpm: Math.round(heartRateBpm),
      smallIntestinePeristalsis: r1(smallIntestinePeristalsis),
      intraAbdominalPressure: r1(intraAbdominalPressure),
      gerdRefluxRisk: r1(gerdRefluxRisk),
      diaphragmExcursionPct: r1(diaphragmExcursionPct),
      respiratoryRateBpm: r1(respiratoryRateBpm),
      hrvMs: Math.round(hrvMs),
    },
    vitals: {
      ...v,
      cardio: {
        ...v.cardio,
        heartRateBpm: Math.round(heartRateBpm),
        systolicBpMmHg: Math.round(systolic),
        diastolicBpMmHg: Math.round(diastolic),
        meanArterialPressureMmHg: Math.round(diastolic + (systolic - diastolic) / 3),
        pulsePressureMmHg: Math.round(systolic - diastolic),
        ratePressureProduct: Math.round((heartRateBpm * systolic) / 100),
        hrvRmssdMs: Math.round(hrvMs),
      },
      resp: {
        ...v.resp,
        respiratoryRateBpm: r1(respiratoryRateBpm),
        tidalVolumeMl,
        minuteVentilationLMin: Math.round((respiratoryRateBpm * tidalVolumeMl) / 100) / 10,
        diaphragmExcursionPct: r1(diaphragmExcursionPct),
      },
      msk: {
        ...v.msk,
        cervicalMomentNm: r2(loads.cervicalMomentNm),
        cervicalExtensorForceN: Math.round(loads.cervicalExtensorForceN),
        c7CompressiveLoadN: Math.round(loads.c7CompressiveN),
        l4l5CompressiveLoadN: Math.round(loads.l4l5CompressiveN),
        l4l5ShearN: Math.round(loads.l4l5ShearN),
        discPressureMPa: r2(loads.discPressureMPa),
        trapeziusActivationPct: r1(loads.trapeziusDemandPctMvc),
        erectorSpinaeActivationPct: r1(loads.erectorDemandPctMvc),
        postureQualityScore: Math.round(postureQuality(clampedNeck, clampedSlouch, clampedMove)),
      },
      gi: {
        ...v.gi,
        lesPressureMmHg: r1(clampNum(v.gi.lesPressureMmHg - slouchDiff * 4, 4, 28)),
      },
    },
  };
}

// --- small numeric helpers (kept module-local for speed) ---------------------------
function r1(v: number): number {
  return Math.round(v * 10) / 10;
}
function r2(v: number): number {
  return Math.round(v * 100) / 100;
}
/** kcal released per litre of O2 consumed, as a function of the respiratory quotient. */
function caloricEquivalent(rq: number): number {
  return 4.686 + (clampNum(rq, 0.67, 1.0) - 0.707) * 1.232;
}

export { severinghausSpo2 };
