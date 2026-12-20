import { calibrateProfile, clamp, formatSimTime } from './calibrator';
import type {
  BioStepState,
  BolusStage,
  CascadeLogItem,
  LongTermProjection,
  ScenarioConfig,
  SimulationResult,
  UserProfile,
} from '../types/simulator';

export const STEP_MINUTES = 5;
export const TOTAL_MINUTES = 1440; // 06:00 -> next day 06:00
export const STEP_COUNT = TOTAL_MINUTES / STEP_MINUTES + 1; // 289 steps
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

/**
 * Computes instantaneous biomechanical & neuro-visceral targets given live pose/stress sliders,
 * useful for instant 3D pose preview outside timeline replay.
 */
export function computeInstantPoseLoads(
  baseStep: BioStepState,
  neckAngleDeg: number,
  slouchFactor: number,
  movementPulse: number,
  stressLevel: number,
  weightKg: number,
  heightMomentMult: number,
): BioStepState {
  const clampedNeck = clamp(neckAngleDeg, 0, 60);
  const clampedSlouch = clamp(slouchFactor, 0, 1);
  const clampedMove = clamp(movementPulse, 0, 1);
  const clampedStress = clamp(stressLevel, 0, 1);

  const sympathetic = clamp(
    28 + clampedStress * 52 + baseStep.caffeinePlasmaMg * 0.1 + (clampedNeck > 32 ? 8 : 0),
    10,
    100,
  );
  const focusArousal = 100 * Math.exp(-Math.pow(sympathetic - 55, 2) / (2 * 25 * 25));
  const reliefFactor = 1 - clampedMove * 0.35;

  const cervicalLoad = clamp(
    ((clampedNeck / 60) * 84 * heightMomentMult + (sympathetic / 100) * 16) * reliefFactor,
    6,
    100,
  );
  const trapeziusLoad = clamp(
    ((clampedNeck / 60) * 44 + clampedSlouch * 38 + (sympathetic / 100) * 22) * reliefFactor,
    6,
    100,
  );
  const lumbarLoad = clamp(
    (clampedSlouch * 76 + (1 - clampedMove) * 12) * heightMomentMult * reliefFactor,
    6,
    100,
  );
  const pelvicTiltDeg = clamp(7 + clampedSlouch * 14 - clampedMove * 3, 4, 24);
  const headWeightKg = computeEffectiveHeadWeightKg(clampedNeck, weightKg);

  // Reflect acute stress/movement/slouch onto heart rate, gut motility, IAP, GERD, respiration & HRV
  const stressDiff = clampedStress - baseStep.activeStress;
  const moveDiff = clampedMove - baseStep.movementPulse;
  const slouchDiff = clampedSlouch - baseStep.effectiveSlouchFactor;

  const heartRateBpm = clamp(
    baseStep.organs.heartRateBpm + stressDiff * 18 + moveDiff * 14,
    52,
    125,
  );
  const smallIntestinePeristalsis = clamp(
    baseStep.organs.smallIntestinePeristalsis - stressDiff * 24 + moveDiff * 18,
    5,
    100,
  );
  const intraAbdominalPressure = clamp(
    baseStep.organs.intraAbdominalPressure + slouchDiff * 44 - moveDiff * 8,
    5,
    100,
  );
  const gerdFactor = baseStep.organs.stomachFillPct > 15 ? 1 : 0.25;
  const gerdRefluxRisk = clamp(
    baseStep.organs.gerdRefluxRisk + slouchDiff * 36 * gerdFactor + stressDiff * 10 - moveDiff * 12,
    0,
    100,
  );
  const diaphragmExcursionPct = clamp(
    baseStep.organs.diaphragmExcursionPct - slouchDiff * 22 + moveDiff * 8,
    40,
    100,
  );
  const respiratoryRateBpm = clamp(
    baseStep.organs.respiratoryRateBpm + stressDiff * 3.8 + slouchDiff * 1.9 + moveDiff * 3.2,
    10,
    24,
  );
  const hrvMs = clamp(
    baseStep.organs.hrvMs - stressDiff * 22 + moveDiff * 4,
    18,
    95,
  );

  return {
    ...baseStep,
    inputNeckAngleDeg: clampedNeck,
    effectiveNeckAngleDeg: clampedNeck,
    inputSlouchFactor: clampedSlouch,
    effectiveSlouchFactor: clampedSlouch,
    postureCollapseDeg: 0,
    movementPulse: clampedMove,
    activeStress: clampedStress,
    sympathetic: Math.round(sympathetic * 10) / 10,
    focusScore: Math.round(clamp(focusArousal * (1 - baseStep.postprandialDip * 0.35), 0, 100) * 10) / 10,
    effectiveHeadWeightKg: headWeightKg,
    cervicalLoad: Math.round(cervicalLoad * 10) / 10,
    trapeziusLoad: Math.round(trapeziusLoad * 10) / 10,
    lumbarLoad: Math.round(lumbarLoad * 10) / 10,
    pelvicTiltDeg: Math.round(pelvicTiltDeg * 10) / 10,
    organs: {
      ...baseStep.organs,
      heartRateBpm: Math.round(heartRateBpm),
      smallIntestinePeristalsis: Math.round(smallIntestinePeristalsis * 10) / 10,
      intraAbdominalPressure: Math.round(intraAbdominalPressure * 10) / 10,
      gerdRefluxRisk: Math.round(gerdRefluxRisk * 10) / 10,
      diaphragmExcursionPct: Math.round(diaphragmExcursionPct * 10) / 10,
      respiratoryRateBpm: Math.round(respiratoryRateBpm * 10) / 10,
      hrvMs: Math.round(hrvMs),
    },
  };
}

export function runSimulation(profile: UserProfile, scenario: ScenarioConfig): SimulationResult {
  const tStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const cal = calibrateProfile(profile);
  const dtHours = STEP_MINUTES / 60;

  // Pre-index events onto the 5-min step grid for O(N) performance (< 1.5ms)
  const mealInGL = new Float64Array(STEP_COUNT);
  const mealInPFWeighted = new Float64Array(STEP_COUNT);
  const mealVolArr = new Float64Array(STEP_COUNT);
  const mealFatWeightedArr = new Float64Array(STEP_COUNT);
  const mealProtArr = new Float64Array(STEP_COUNT);
  const mealFiberArr = new Float64Array(STEP_COUNT);
  const mealSodiumArr = new Float64Array(STEP_COUNT);
  const mealSpiceArr = new Float64Array(STEP_COUNT);
  const mealAlcoholArr = new Float64Array(STEP_COUNT);
  const mealOrderModArr = new Float64Array(STEP_COUNT);
  const mealSpeedModArr = new Float64Array(STEP_COUNT);
  mealOrderModArr.fill(1.0);
  mealSpeedModArr.fill(1.0);

  const caffeineInMg = new Float64Array(STEP_COUNT);
  const waterInMl = new Float64Array(STEP_COUNT);

  const postureNeckTarget = new Float64Array(STEP_COUNT);
  const postureSlouchTarget = new Float64Array(STEP_COUNT);
  const postureActive = new Uint8Array(STEP_COUNT);
  const movementPulseArr = new Float64Array(STEP_COUNT);
  const stressLevelArr = new Float64Array(STEP_COUNT);

  postureNeckTarget.fill(10);
  postureSlouchTarget.fill(0.18);

  let totalCaffeineMg = 0;
  let totalWaterMl = 0;

  for (const ev of scenario.events) {
    const startIdx = clamp(Math.floor(ev.timeMin / STEP_MINUTES), 0, STEP_COUNT - 1);
    const durSteps = Math.max(1, Math.round((ev.durationMin || 15) / STEP_MINUTES));
    const endIdx = clamp(startIdx + durSteps - 1, startIdx, STEP_COUNT - 1);
    const n = endIdx - startIdx + 1;

    if (ev.type === 'meal') {
      const gl = clamp(ev.mealGlycemicLoad ?? 0, 0, 100);
      const pf = clamp(ev.mealProteinFat ?? 0.35, 0, 1);
      const vol = clamp(ev.mealVolumeG ?? 480, 100, 900);
      const fatRatio = clamp(ev.mealFatRatio ?? pf * 0.7, 0, 1);
      const protG = clamp(ev.mealProteinG ?? Math.round(pf * 40), 0, 70);
      const fiberG = clamp(ev.mealFiberG ?? 4, 0, 25);
      const sodiumMg = clamp(ev.mealSodiumMg ?? 750, 0, 2500);
      const spice = clamp(ev.mealSpiciness ?? 0, 0, 1);
      const alcoholG = clamp(ev.mealAlcoholG ?? 0, 0, 60);

      // Default 'balanced' / 'normal' = exact 1.0 to preserve baseline test curves
      const orderMod =
        ev.foodOrder === 'veggies_protein_first'
          ? 0.78
          : ev.foodOrder === 'carbs_first'
            ? 1.14
            : 1.0;
      const speedMod =
        ev.eatingSpeed === 'fast'
          ? 1.12
          : ev.eatingSpeed === 'slow'
            ? 0.9
            : 1.0;

      for (let i = startIdx; i <= endIdx; i++) {
        mealInGL[i] += gl / n;
        mealInPFWeighted[i] += (gl / n) * pf;
        mealVolArr[i] += vol / n;
        mealFatWeightedArr[i] += (vol / n) * fatRatio;
        mealProtArr[i] += protG / n;
        mealFiberArr[i] += fiberG / n;
        mealSodiumArr[i] += sodiumMg / n;
        mealSpiceArr[i] += spice / n;
        mealAlcoholArr[i] += alcoholG / n;
        mealOrderModArr[i] = orderMod;
        mealSpeedModArr[i] = speedMod;
      }
    } else if (ev.type === 'caffeine') {
      const mg = clamp(ev.caffeineMg ?? 0, 0, 400);
      totalCaffeineMg += mg;
      for (let i = startIdx; i <= endIdx; i++) {
        caffeineInMg[i] += mg / n;
      }
    } else if (ev.type === 'water') {
      const ml = clamp(ev.waterMl ?? 0, 0, 1000);
      totalWaterMl += ml;
      for (let i = startIdx; i <= endIdx; i++) {
        waterInMl[i] += ml / n;
      }
    } else if (ev.type === 'posture') {
      const neck = clamp(ev.neckAngleDeg ?? 18, 0, 60);
      const slouch = clamp(ev.slouchFactor ?? 0.3, 0, 1);
      for (let i = startIdx; i <= endIdx; i++) {
        postureNeckTarget[i] = neck;
        postureSlouchTarget[i] = slouch;
        postureActive[i] = 1;
      }
    } else if (ev.type === 'movement') {
      const pulse = clamp(ev.movementPulse ?? 0.8, 0, 1);
      for (let i = startIdx; i <= endIdx; i++) {
        movementPulseArr[i] = Math.max(movementPulseArr[i], pulse);
      }
    } else if (ev.type === 'stress') {
      const stress = clamp(ev.stressLevel ?? 0.5, 0, 1);
      for (let i = startIdx; i <= endIdx; i++) {
        stressLevelArr[i] = Math.max(stressLevelArr[i], stress);
      }
    }
  }

  // Initial state variables
  const sleepQuality = clamp(scenario.sleepQualityPrev, 0, 1);
  const sleepDebt = 1 - sleepQuality;

  let gutGL = 0;
  let gutPF = 0.35;
  let glucose = GLUCOSE_BASELINE;
  let insulin = 0;
  let caffeineGut = 0;
  let caffeinePlasma = 0;
  let caffeineFastingStress = 0;
  let hydration = clamp(70 + sleepQuality * 12, 40, 100);

  let sympathetic = clamp(28 + sleepDebt * 16, 15, 75);
  let cortisol = clamp(32 + sleepDebt * 20, 15, 80);

  let cervicalLoad = clamp(8 + sleepDebt * 14, 5, 45);
  let trapeziusLoad = clamp(8 + sleepDebt * 12, 5, 45);
  let lumbarLoad = clamp(6 + sleepDebt * 10, 5, 40);

  // Multi-compartment GI tract & visceral organ state variables
  let esophagusMass = 0;
  let stomachMass = 0;
  let stomachFat = 0.25; // rolling weighted fat ratio in stomach
  let stomachProtPool = 0;
  let stomachFiber = 0;
  let smallIntestineMass = 0;
  let smallIntestineFat = 0;
  let colonMass = 30; // basal morning colonic residue
  let fiberPool = 1.5;

  let spicePool = 0;
  let alcoholPool = 0; // grams active in body/liver
  let sodiumPool = 220; // mg excess sodium load
  let gastrocolicReflex = 0;
  let acidPool = 10;
  let gallbladderState = 12;
  let liverLoadState = 14;
  let pancreasState = 12;
  let kidneyLoadState = 14;
  let activeOrderMod = 1.0;
  let activeSpeedMod = 1.0;
  let speedStressPool = 0;

  let lastPeakGL = 0;
  let lastMealPF = 0.5;
  let minutesSinceHighGLPeak = 999;

  // Cascade log de-duplication flags
  const cascadeLogs: CascadeLogItem[] = [];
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
  let stretchEventsSeen = 0;

  const steps: BioStepState[] = new Array(STEP_COUNT);

  const ln2 = Math.LN2;
  const cafDecay = Math.exp((-ln2 / cal.caffeineHalfLifeHours) * dtHours);

  let peakGlucose = glucose;
  let minGlucose = glucose;
  let peakCervical = cervicalLoad;
  let sumCervical = 0;
  let peakTrapezius = trapeziusLoad;
  let peakLumbar = lumbarLoad;
  let sumFocusAwake = 0;
  let awakeCount = 0;
  let peakSymp = sympathetic;
  let sumSittingMinutes = 0;
  let sumNeckEffective = 0;
  let sumSlouchEffective = 0;
  let highSpikeMinutes = 0;
  let dipMinutes = 0;

  let peakHeartRateBpm = 62;
  let peakStomachFillPct = 0;
  let peakLiverLoad = 14;
  let peakGallbladderContraction = 12;
  let peakKidneyLoad = 14;
  let peakBloatingPct = 0;
  let peakGerdRisk = 0;
  let minHrvMs = 95;

  for (let i = 0; i < STEP_COUNT; i++) {
    const timeMin = i * STEP_MINUTES;
    const isSleeping = timeMin >= SLEEP_START_MIN;
    const stressInput = isSleeping ? 0.04 : stressLevelArr[i];
    const movePulse = isSleeping ? 0 : movementPulseArr[i];

    // --- 1. Metabolic: Meal -> gutGL -> Blood Glucose -> Delayed Insulin ---
    const incomingGL = mealInGL[i];
    const incomingVol = mealVolArr[i];
    const incomingWater = waterInMl[i];

    if (incomingGL > 0) {
      const incomingPF = mealInPFWeighted[i] / incomingGL;
      const totalGL = gutGL + incomingGL;
      gutPF = totalGL > 0 ? (gutGL * gutPF + incomingGL * incomingPF) / totalGL : incomingPF;
      gutGL = Math.min(180, totalGL);
      lastMealPF = gutPF;
      activeOrderMod = mealOrderModArr[i];
      activeSpeedMod = mealSpeedModArr[i];
      if (mealSpeedModArr[i] > 1.05) {
        speedStressPool = clamp(speedStressPool + 0.35, 0, 1.0);
      } else if (mealSpeedModArr[i] < 0.95) {
        speedStressPool = clamp(speedStressPool - 0.15, 0, 1.0);
      }
      if (incomingGL > 4 || gutGL > 55) {
        lastPeakGL = Math.max(lastPeakGL, gutGL);
        minutesSinceHighGLPeak = 0;
      }
    } else if (minutesSinceHighGLPeak < 999) {
      minutesSinceHighGLPeak += STEP_MINUTES;
    }
    speedStressPool = speedStressPool * Math.exp(-0.55 * dtHours);

    // Protein/fat + food order slows gastric emptying & blunts peak/reactive crash
    const kAbs = 2.45 * (1 - 0.58 * gutPF) * (0.6 + 0.4 * activeOrderMod) * activeSpeedMod;
    const absFlux = gutGL * kAbs;
    gutGL = Math.max(0, gutGL - absFlux * dtHours);
    if (gutGL < 2) {
      activeOrderMod = 1.0;
      activeSpeedMod = 1.0;
    }

    // Master plan Eq. 1: S_gluc * k_abs(PF) * GL_gut - k_clear * S_ins(age) * Insulin * (G - G_base)
    const glucoseRiseRate = cal.glucoseSensitivity * absFlux * 1.45 * (0.55 + 0.45 * activeOrderMod);
    const insulinDrive =
      Math.max(0, glucose - (GLUCOSE_BASELINE - 2)) * 0.22 +
      absFlux * (1 - 0.45 * gutPF) * 0.095;
    const insulinDecayRate = 0.92 * (0.72 + 0.28 * cal.insulinSensitivity);
    insulin = clamp(insulin + dtHours * (insulinDrive - insulinDecayRate * insulin), 0, 32);

    const effectiveClearance =
      0.088 * cal.insulinSensitivity * insulin * (glucose - (GLUCOSE_BASELINE - 26));
    const basalRecovery = 0.72 * (GLUCOSE_BASELINE - glucose);
    const stressGlucosePush = Math.max(0, (cortisol - 50) * 0.12);

    glucose = clamp(
      glucose + dtHours * (glucoseRiseRate - effectiveClearance + basalRecovery + stressGlucosePush),
      64,
      205,
    );

    const rawDip = glucose < GLUCOSE_BASELINE - 1 ? (GLUCOSE_BASELINE - 1 - glucose) / 14 : 0;
    const highGLCrashWindow =
      lastPeakGL >= 55 && lastMealPF < 0.45 && minutesSinceHighGLPeak >= 50 && minutesSinceHighGLPeak <= 190
        ? clamp(1 - Math.abs(minutesSinceHighGLPeak - 115) / 85, 0, 1) * (1 - lastMealPF) * 0.5
        : 0;
    const postprandialDip = clamp(Math.max(rawDip, highGLCrashWindow), 0, 1);

    // --- 1B. Multi-Compartment Organ Transit & Motility ---
    if (incomingVol > 0) {
      const incomingFatRatio = mealFatWeightedArr[i] / incomingVol;
      esophagusMass = Math.min(260, esophagusMass + incomingVol);
      const nextStomachTotal = stomachMass + incomingVol;
      stomachFat =
        nextStomachTotal > 0
          ? (stomachFat * stomachMass + incomingFatRatio * incomingVol) / nextStomachTotal
          : incomingFatRatio;
      stomachProtPool = clamp(stomachProtPool + mealProtArr[i], 0, 120);
      stomachFiber = clamp(stomachFiber + mealFiberArr[i], 0, 40);
      spicePool = clamp(spicePool + mealSpiceArr[i] * 0.9, 0, 1.8);
      alcoholPool = clamp(alcoholPool + mealAlcoholArr[i], 0, 80);
      sodiumPool = clamp(sodiumPool + mealSodiumArr[i], 0, 3200);
      gastrocolicReflex = clamp(gastrocolicReflex + 0.55, 0, 1.2);
    }

    if (incomingWater >= 80 || caffeineInMg[i] >= 50) {
      gastrocolicReflex = clamp(gastrocolicReflex + 0.25, 0, 1.2);
    }

    // Esophagus -> Stomach (fast bolus clearance)
    const esoToStomach = esophagusMass * (1 - Math.exp(-8.5 * dtHours));
    esophagusMass = Math.max(0, esophagusMass - esoToStomach);
    stomachMass = clamp(stomachMass + esoToStomach, 0, 1100);

    // Stomach -> Small Intestine (strongly delayed by high fat ratio, large volume, and acute stress)
    const kGastric = clamp(
      1.45 *
        (1 - 0.68 * stomachFat) *
        (1 - 0.18 * clamp(stomachMass / 650, 0, 1)) *
        (1 - 0.25 * stressInput),
      0.28,
      1.55,
    );
    const gastricOutflow = stomachMass * (1 - Math.exp(-kGastric * dtHours));
    stomachMass = Math.max(0, stomachMass - gastricOutflow);
    stomachProtPool = Math.max(0, stomachProtPool - stomachProtPool * 0.5 * dtHours);

    const fatOutflow = gastricOutflow * stomachFat;
    const fiberTransfer = stomachFiber * (1 - Math.exp(-kGastric * 0.9 * dtHours));
    stomachFiber = Math.max(0, stomachFiber - fiberTransfer);

    // Small Intestine absorption/transit
    smallIntestineMass = clamp(smallIntestineMass + gastricOutflow, 0, 850);
    smallIntestineFat = clamp(smallIntestineFat + fatOutflow * 0.9, 0, 500);
    const smallFatRatio =
      smallIntestineMass > 1 ? clamp(smallIntestineFat / smallIntestineMass, 0, 1) : 0;

    const kSmall = clamp(
      0.75 * (1 - 0.22 * smallFatRatio) * (1 - 0.28 * stressInput) + movePulse * 0.18,
      0.35,
      1.15,
    );
    const smallOutflow = smallIntestineMass * (1 - Math.exp(-kSmall * dtHours));
    smallIntestineMass = Math.max(0, smallIntestineMass - smallOutflow);
    smallIntestineFat = Math.max(0, smallIntestineFat - smallIntestineFat * (1 - Math.exp(-kSmall * 1.1 * dtHours)));

    // Colon residue & fiber pool
    const residueFraction = clamp(0.28 + (fiberPool > 3 ? 0.18 : 0), 0.22, 0.52);
    colonMass = clamp(colonMass + smallOutflow * residueFraction - colonMass * 0.08 * dtHours, 15, 520);
    fiberPool = clamp(fiberPool + fiberTransfer - fiberPool * 0.16 * dtHours, 0, 32);

    // Chemical/metabolic pools decay
    spicePool = spicePool * Math.exp(-0.78 * dtHours);
    // Alcohol clears near-zero-order ~7.5 g/h via liver ADH
    alcoholPool = Math.max(0, alcoholPool - 7.5 * dtHours * (0.85 + 0.15 * (cal.volumeDistMult < 1 ? 1.1 : 1.0)));
    sodiumPool = Math.max(150, (sodiumPool - 150) * Math.exp(-0.26 * dtHours) + 150);
    gastrocolicReflex = gastrocolicReflex * Math.exp(-0.95 * dtHours);

    // --- 2. Caffeine kinetics & fasting hyper-arousal ---
    const incomingCaf = caffeineInMg[i];
    if (incomingCaf > 0) {
      const isFasting = gutGL < 10 && stomachMass < 80;
      caffeineGut = Math.min(600, caffeineGut + incomingCaf);
      if (isFasting) {
        caffeineFastingStress = Math.min(48, caffeineFastingStress + incomingCaf * 0.135);
        if (!loggedFastingCaf && incomingCaf >= 140) {
          loggedFastingCaf = true;
          cascadeLogs.push({
            timeMin,
            clockLabel: formatSimTime(timeMin),
            severity: incomingCaf >= 240 ? 'critical' : 'warn',
            domainChain: '공복 → 고카페인 → 코르티솔/교감신경 과각성',
            message: `위장관 내용물이 적은 공복 상태에서 카페인 ${Math.round(incomingCaf)}mg이 유입되어 위산·교감신경 자극이 커졌습니다.`,
          });
        }
      }
    }

    const cafAbsRate = gutGL < 10 ? 2.8 : 1.7;
    const cafAbsorbed = caffeineGut * (1 - Math.exp(-cafAbsRate * dtHours));
    caffeineGut = Math.max(0, caffeineGut - cafAbsorbed);
    caffeinePlasma = clamp(caffeinePlasma * cafDecay + cafAbsorbed, 0, 520);
    caffeineFastingStress = caffeineFastingStress * Math.exp(-0.55 * dtHours);

    // Hydration dynamics
    const waterGain = incomingWater * 0.055 * cal.volumeDistMult;
    const alcoholDiuresis = alcoholPool > 5 ? 0.8 * dtHours : 0;
    const waterLoss = (isSleeping ? 1.1 : 2.1) * dtHours + alcoholDiuresis;
    hydration = clamp(hydration + waterGain - waterLoss, 30, 100);

    // --- 3. Neuro-Psychological: Sympathetic, Cortisol, Drowsiness ---
    const circadianCortisol =
      18 * Math.exp(-Math.pow((timeMin - 90) / 220, 2)) + (isSleeping ? -14 : 0);
    const cortisolTarget = clamp(
      26 +
        circadianCortisol +
        stressInput * 34 +
        caffeineFastingStress * 0.85 +
        sleepDebt * 16 +
        (cervicalLoad > 60 ? (cervicalLoad - 60) * 0.3 : 0),
      10,
      100,
    );
    cortisol = clamp(cortisol + dtHours * 1.4 * (cortisolTarget - cortisol), 8, 100);

    const cafEffect = clamp(caffeinePlasma * cal.volumeDistMult * 0.145, 0, 42);
    const painFeedback = cervicalLoad > 55 ? (cervicalLoad - 55) * 0.28 : 0;
    const sympTarget = clamp(
      (isSleeping ? 18 : 30) +
        stressInput * 38 +
        cafEffect +
        caffeineFastingStress * 0.72 +
        painFeedback +
        sleepDebt * 10 -
        postprandialDip * 14 -
        movePulse * 5,
      10,
      100,
    );
    sympathetic = clamp(sympathetic + dtHours * 2.2 * (sympTarget - sympathetic), 8, 100);

    // Derived organ readouts (smoothly coupled to pools & autonomic tone)
    const stomachFillPct = clamp((stomachMass / 620) * 100, 0, 100);
    const smallIntestineFillPct = clamp((smallIntestineMass / 440) * 100, 0, 100);
    const colonFillPct = clamp((colonMass / 320) * 100, 0, 100);

    const stomachMotilityTarget = clamp(
      1.15 +
        (stomachFillPct / 100) * 1.9 +
        spicePool * 1.15 -
        stomachFat * (stomachFillPct / 100) * 0.72 -
        stressInput * 0.45 +
        movePulse * 0.25,
      0.55,
      4.2,
    );

    const acidTarget = clamp(
      12 +
        stomachFillPct * 0.3 +
        spicePool * 48 +
        clamp(alcoholPool * 1.4, 0, 32) +
        (caffeineFastingStress > 5 ? caffeineFastingStress * 0.65 : 0) +
        stomachProtPool * 0.22 -
        (incomingWater > 100 ? 12 : 0),
      6,
      100,
    );
    acidPool = clamp(acidPool + dtHours * 2.8 * (acidTarget - acidPool), 5, 100);

    const gbTarget = clamp(
      8 + smallFatRatio * 68 + clamp(fatOutflow * 0.55, 0, 34) + (stomachFillPct > 15 ? stomachFat * 32 : 0),
      5,
      100,
    );
    gallbladderState = clamp(gallbladderState + dtHours * 2.6 * (gbTarget - gallbladderState), 5, 100);

    const liverTarget = clamp(
      12 +
        absFlux * 0.42 +
        smallIntestineFat * 0.24 +
        alcoholPool * 2.65 +
        spicePool * 8,
      8,
      100,
    );
    liverLoadState = clamp(liverLoadState + dtHours * 2.0 * (liverTarget - liverLoadState), 8, 100);

    const pancreasTarget = clamp(
      10 + insulin * 3.1 + stomachProtPool * 0.45 + smallFatRatio * 18,
      6,
      100,
    );
    pancreasState = clamp(pancreasState + dtHours * 2.4 * (pancreasTarget - pancreasState), 6, 100);

    const smallPeristalsis = clamp(
      16 +
        smallIntestineFillPct * 0.58 +
        clamp(fiberPool * 2.1, 0, 20) +
        spicePool * 16 +
        movePulse * 18 -
        Math.max(0, sympathetic - 65) * 0.72,
      8,
      100,
    );

    const colonMotility = clamp(
      14 +
        colonFillPct * 0.24 +
        fiberPool * 3.4 +
        (hydration - 50) * 0.35 +
        gastrocolicReflex * 22 +
        movePulse * 20 -
        Math.max(0, sympathetic - 68) * 0.55,
      8,
      100,
    );

    const kidneyTarget = clamp(
      14 +
        ((sodiumPool - 150) / 1800) * 72 +
        clamp(alcoholPool * 1.15, 0, 28) +
        Math.max(0, 72 - hydration) * 0.65,
      8,
      100,
    );
    kidneyLoadState = clamp(kidneyLoadState + dtHours * 1.8 * (kidneyTarget - kidneyLoadState), 8, 100);

    const splanchnicBloodFlowPct = clamp(
      20 + stomachFillPct * 0.12 + smallIntestineFillPct * 0.11 + spicePool * 4.2 - movePulse * 3.5,
      18,
      42,
    );

    const heartRateBpm = clamp(
      62 +
        sleepDebt * 6 +
        stomachFillPct * 0.11 +
        smallIntestineFillPct * 0.07 +
        (sympathetic - 30) * 0.36 +
        alcoholPool * 0.35 +
        spicePool * 7 +
        movePulse * 14,
      52,
      125,
    );

    const bodyTempDeltaC = clamp(
      (stomachProtPool / 120) * 0.34 +
        (stomachFillPct / 100) * 0.14 +
        spicePool * 0.28 +
        clamp(alcoholPool * 0.008, 0, 0.22) +
        movePulse * 0.12 -
        (isSleeping ? 0.16 : 0),
      -0.2,
      0.8,
    );

    const abdominalBloatingPct = clamp(
      stomachFillPct * 0.52 +
        smallIntestineFillPct * 0.28 +
        clamp((sodiumPool - 250) / 1800, 0, 1) * 26 +
        clamp(colonFillPct * 0.18, 0, 18),
      0,
      100,
    );

    let bolusStage: BolusStage = 'idle';
    let bolusProgress = 0;
    if (esophagusMass > 15) {
      bolusStage = 'esophagus';
      bolusProgress = 0.08;
    } else if (stomachFillPct >= 14 && stomachFillPct >= smallIntestineFillPct * 0.85) {
      bolusStage = 'stomach';
      bolusProgress = clamp(0.2 + (1 - stomachFillPct / 100) * 0.25, 0.2, 0.45);
    } else if (smallIntestineFillPct >= 12) {
      bolusStage = 'small_intestine';
      bolusProgress = clamp(0.48 + (1 - smallIntestineFillPct / 100) * 0.28, 0.48, 0.76);
    } else if (colonFillPct >= 18) {
      bolusStage = 'colon';
      bolusProgress = clamp(0.78 + (colonFillPct / 100) * 0.2, 0.78, 0.98);
    }

    // Drowsiness combines reactive hypoglycemia, splanchnic blood shift, sleep debt, and afternoon circadian dip
    const circadianAfternoon = isSleeping ? 0 : 12 * Math.exp(-Math.pow((timeMin - 510) / 130, 2));
    const splanchnicDip = Math.max(0, splanchnicBloodFlowPct - 27) * 0.85;
    const drowsiness = isSleeping
      ? 92
      : clamp(
          postprandialDip * 68 +
            splanchnicDip +
            sleepDebt * 32 +
            circadianAfternoon -
            clamp(cafEffect * 0.85, 0, 28) -
            movePulse * 18,
          0,
          100,
        );

    // --- 4. Cross-domain Coupling: Drowsiness/Fatigue -> Posture Collapse ---
    const inputNeck = isSleeping ? 4 : postureNeckTarget[i];
    const inputSlouch = isSleeping ? 0.08 : postureSlouchTarget[i];

    const postureCollapseDeg =
      isSleeping || movePulse > 0.4
        ? 0
        : clamp(
            postprandialDip * 13.5 +
              Math.max(0, cervicalLoad - 45) * 0.09 +
              sleepDebt * 3.5,
            0,
            17,
          );
    const slouchCollapse =
      isSleeping || movePulse > 0.4
        ? 0
        : clamp(postprandialDip * 0.26 + Math.max(0, trapeziusLoad - 45) * 0.0025, 0, 0.3);

    const effectiveNeck = clamp(inputNeck + postureCollapseDeg - movePulse * 6, 0, 60);
    const effectiveSlouch = clamp(inputSlouch + slouchCollapse - movePulse * 0.14, 0, 1);

    // --- 4B. v2.0 Posture × Digestion: Intra-Abdominal Pressure, GERD, Diaphragm, Respiration, HRV, Facial Flush ---
    const fastPenalty = speedStressPool * 14 + (activeSpeedMod > 1.05 ? 6 : activeSpeedMod < 0.95 ? -5 : 0);
    const intraAbdominalPressure = clamp(
      effectiveSlouch * 44 +
        stomachFillPct * 0.36 +
        abdominalBloatingPct * 0.24 +
        fastPenalty,
      5,
      100,
    );

    const gerdGate = stomachFillPct > 18 ? clamp((stomachFillPct - 12) / 52, 0.2, 1.0) : 0.1;
    const gerdRefluxRisk = clamp(
      gerdGate *
        (intraAbdominalPressure * 0.56 +
          acidPool * 0.34 +
          spicePool * 24 +
          stomachFat * 18 +
          clamp(alcoholPool * 0.8, 0, 18) +
          (activeSpeedMod > 1.05 ? 12 : activeSpeedMod < 0.95 ? -8 : 0)),
      0,
      100,
    );

    const diaphragmExcursionPct = clamp(
      100 -
        stomachFillPct * 0.22 -
        intraAbdominalPressure * 0.24 -
        effectiveSlouch * 12 +
        movePulse * 8,
      42,
      100,
    );

    const respiratoryRateBpm = clamp(
      13.2 +
        (sympathetic - 30) * 0.095 +
        (100 - diaphragmExcursionPct) * 0.085 +
        alcoholPool * 0.06 +
        movePulse * 3.5 -
        (isSleeping ? 2.2 : 0),
      10,
      24,
    );

    const hrvMs = clamp(
      68 * sleepQuality +
        18 -
        (sympathetic - 28) * 0.55 -
        alcoholPool * 0.85 -
        stomachFillPct * 0.14 -
        (cortisol - 30) * 0.22 +
        movePulse * 4,
      18,
      95,
    );

    const facialFlushPct = clamp(
      alcoholPool * 2.4 + spicePool * 42 + Math.max(0, bodyTempDeltaC - 0.1) * 45,
      0,
      100,
    );

    // --- 5. Biomechanics: Cervical, Trapezius, Lumbar Load ---
    const headWeightKg = computeEffectiveHeadWeightKg(effectiveNeck, profile.weightKg);

    if (isSleeping) {
      cervicalLoad = clamp(cervicalLoad - dtHours * 9.5 * cal.recoveryMult, 4, 100);
      trapeziusLoad = clamp(trapeziusLoad - dtHours * 9.0 * cal.recoveryMult, 4, 100);
      lumbarLoad = clamp(lumbarLoad - dtHours * 8.5 * cal.recoveryMult, 4, 100);
    } else {
      const loadFactor =
        (1 + 0.075 * effectiveNeck) * (1 + 0.004 * sympathetic) * cal.heightMomentMult;
      const seatedMult = postureActive[i] ? 1.0 : 0.45;
      const alpha = 3.1 * seatedMult;
      const beta = 15.5;
      const passiveRec = movePulse > 0 ? 0.3 : postureActive[i] ? 0.08 : 0.38;

      const dNeck = alpha * loadFactor - beta * cal.recoveryMult * (movePulse * 2.1 + passiveRec);
      cervicalLoad = clamp(cervicalLoad + dtHours * dNeck, 5, 100);

      const trapFactor =
        (1 + 0.042 * effectiveNeck + 1.85 * effectiveSlouch) *
        (1 + 0.005 * sympathetic) *
        cal.heightMomentMult;
      const dTrap = 3.2 * seatedMult * trapFactor - 14.5 * cal.recoveryMult * (movePulse * 2.0 + passiveRec);
      trapeziusLoad = clamp(trapeziusLoad + dtHours * dTrap, 5, 100);

      const lumbarFactor =
        (0.85 + 2.4 * effectiveSlouch + (postureActive[i] ? 0.65 : 0.0)) * cal.heightMomentMult;
      const dLumbar =
        3.0 * seatedMult * lumbarFactor - 15.0 * cal.recoveryMult * (movePulse * 2.2 + passiveRec);
      lumbarLoad = clamp(lumbarLoad + dtHours * dLumbar, 5, 100);
    }

    const pelvicTiltDeg = clamp(7 + effectiveSlouch * 15 - movePulse * 3.5, 4, 24);

    // --- 6. Yerkes-Dodson Focus Score ---
    const arousalFocus = 100 * Math.exp(-Math.pow(sympathetic - 55, 2) / (2 * 25 * 25));
    const distractionPenalty =
      postprandialDip * 0.36 +
      clamp((cervicalLoad - 48) / 155, 0, 0.25) +
      clamp((72 - hydration) / 160, 0, 0.16) +
      sleepDebt * 0.14;
    const focusScore = isSleeping
      ? 0
      : clamp(arousalFocus * (1 - distractionPenalty) + movePulse * 6, 0, 100);

    // Cascade diagnostic logging (existing + visceral organ + GERD triggers)
    if (!loggedGerdAlert && gerdRefluxRisk >= 62) {
      loggedGerdAlert = true;
      cascadeLogs.push({
        timeMin,
        clockLabel: formatSimTime(timeMin),
        severity: 'critical',
        domainChain: '구부정한 자세 + 위 팽만 → 복압 상승 · 위식도 역류 위험',
        message: `복압(${Math.round(intraAbdominalPressure)})이 올라가 위식도 역류 위험이 ${Math.round(gerdRefluxRisk)}%에 도달했습니다. 상체를 세우고 천천히 호흡하세요.`,
      });
    }
    if (!loggedGlucoseSpike && glucose >= 145) {
      loggedGlucoseSpike = true;
      cascadeLogs.push({
        timeMin,
        clockLabel: formatSimTime(timeMin),
        severity: 'warn',
        domainChain: '고탄수 식사 → 췌장 인슐린 급분비',
        message: `혈당이 ${Math.round(glucose)} mg/dL까지 상승했습니다. 약 60~120분 뒤 반응성 식곤증이 발생할 수 있습니다.`,
      });
    }
    if (!loggedReactiveDip && postprandialDip >= 0.45 && glucose < GLUCOSE_BASELINE - 3) {
      loggedReactiveDip = true;
      cascadeLogs.push({
        timeMin,
        clockLabel: formatSimTime(timeMin),
        severity: 'critical',
        domainChain: '혈당 급락(식곤증) → 자세 붕괴',
        message: `반응성 저혈당(${Math.round(glucose)} mg/dL)과 졸음으로 경추 전방 각도가 +${postureCollapseDeg.toFixed(1)}° 추가 붕괴되었습니다.`,
      });
    }
    if (!loggedFatAlcohol && (gallbladderState >= 60 || liverLoadState >= 68)) {
      loggedFatAlcohol = true;
      cascadeLogs.push({
        timeMin,
        clockLabel: formatSimTime(timeMin),
        severity: liverLoadState >= 75 ? 'critical' : 'warn',
        domainChain: '고지방·알코올 → 담낭 수축 / 간 해독 부하',
        message: `담낭 수축 ${Math.round(gallbladderState)}% · 간 대사 부하 ${Math.round(liverLoadState)}로 위 배출이 지연되고 있습니다.`,
      });
    }
    if (!loggedHighSodium && kidneyLoadState >= 65) {
      loggedHighSodium = true;
      cascadeLogs.push({
        timeMin,
        clockLabel: formatSimTime(timeMin),
        severity: 'warn',
        domainChain: '고나트륨 식사 → 신장 여과·복부 팽만 상승',
        message: `나트륨 삼투 부하로 신장 여과 지수가 ${Math.round(kidneyLoadState)}까지 상승해 체액 저류·팽만감이 커집니다.`,
      });
    }
    if (!loggedSplanchnic && splanchnicBloodFlowPct >= 34) {
      loggedSplanchnic = true;
      cascadeLogs.push({
        timeMin,
        clockLabel: formatSimTime(timeMin),
        severity: 'info',
        domainChain: '소화 활성 → 내장 혈류 집중(식곤증 기여)',
        message: `내장 혈류가 ${splanchnicBloodFlowPct.toFixed(1)}%까지 증가하며 심박수(${Math.round(heartRateBpm)} bpm)가 보상 상승했습니다.`,
      });
    }
    if (!loggedFiberMotility && colonMotility >= 62) {
      loggedFiberMotility = true;
      cascadeLogs.push({
        timeMin,
        clockLabel: formatSimTime(timeMin),
        severity: 'info',
        domainChain: '고섬유·수분 → 대장 연동운동 촉진',
        message: `식이섬유와 수분이 위결장 반사를 도와 대장 연동 지수(${Math.round(colonMotility)})가 활발해졌습니다.`,
      });
    }
    if (!loggedPostureCollapse && postureCollapseDeg >= 6 && !loggedReactiveDip) {
      loggedPostureCollapse = true;
      cascadeLogs.push({
        timeMin,
        clockLabel: formatSimTime(timeMin),
        severity: 'warn',
        domainChain: '피로 누적 → 거북목 심화',
        message: `피로·졸음 누적으로 경추 각도가 +${postureCollapseDeg.toFixed(1)}° 앞으로 기울어지고 있습니다.`,
      });
    }
    if (!loggedCervicalAlert && cervicalLoad >= 70) {
      loggedCervicalAlert = true;
      cascadeLogs.push({
        timeMin,
        clockLabel: formatSimTime(timeMin),
        severity: 'critical',
        domainChain: '경추 과부하 → 교감신경 긴장 상승',
        message: `경추 유효 하중 ${headWeightKg.toFixed(1)}kg(부하 지수 ${Math.round(cervicalLoad)})에 도달해 긴장 피드백이 집중력을 저하시키고 있습니다.`,
      });
    }
    if (movePulse >= 0.7 && !loggedStretchRelief) {
      stretchEventsSeen++;
      if (stretchEventsSeen >= 2 && cervicalLoad < 42) {
        loggedStretchRelief = true;
        cascadeLogs.push({
          timeMin,
          clockLabel: formatSimTime(timeMin),
          severity: 'info',
          domainChain: '주기적 스트레칭 → 근피로 기울기 완화',
          message: `반복적인 회복 활동(movementPulse)이 경추·승모근 누적 피로를 안정적으로 상쇄하고 있습니다.`,
        });
      }
    }

    // Track summary metrics
    if (glucose > peakGlucose) peakGlucose = glucose;
    if (glucose < minGlucose) minGlucose = glucose;
    if (cervicalLoad > peakCervical) peakCervical = cervicalLoad;
    sumCervical += cervicalLoad;
    if (trapeziusLoad > peakTrapezius) peakTrapezius = trapeziusLoad;
    if (lumbarLoad > peakLumbar) peakLumbar = lumbarLoad;
    if (sympathetic > peakSymp) peakSymp = sympathetic;
    if (heartRateBpm > peakHeartRateBpm) peakHeartRateBpm = heartRateBpm;
    if (stomachFillPct > peakStomachFillPct) peakStomachFillPct = stomachFillPct;
    if (liverLoadState > peakLiverLoad) peakLiverLoad = liverLoadState;
    if (gallbladderState > peakGallbladderContraction) peakGallbladderContraction = gallbladderState;
    if (kidneyLoadState > peakKidneyLoad) peakKidneyLoad = kidneyLoadState;
    if (abdominalBloatingPct > peakBloatingPct) peakBloatingPct = abdominalBloatingPct;
    if (gerdRefluxRisk > peakGerdRisk) peakGerdRisk = gerdRefluxRisk;
    if (hrvMs < minHrvMs) minHrvMs = hrvMs;

    if (!isSleeping) {
      sumFocusAwake += focusScore;
      awakeCount++;
      sumNeckEffective += effectiveNeck;
      sumSlouchEffective += effectiveSlouch;
      if (postureActive[i]) sumSittingMinutes += STEP_MINUTES;
    }
    if (glucose >= 145) highSpikeMinutes += STEP_MINUTES;
    if (postprandialDip >= 0.35) dipMinutes += STEP_MINUTES;

    steps[i] = {
      timeMin,
      clockLabel: formatSimTime(timeMin),
      isSleeping,
      glucoseMgDl: Math.round(glucose * 10) / 10,
      insulinActivity: Math.round(insulin * 4 * 10) / 10,
      gutGL: Math.round(gutGL * 10) / 10,
      postprandialDip: Math.round(postprandialDip * 1000) / 1000,
      caffeinePlasmaMg: Math.round(caffeinePlasma * 10) / 10,
      hydrationScore: Math.round(hydration * 10) / 10,
      sympathetic: Math.round(sympathetic * 10) / 10,
      cortisol: Math.round(cortisol * 10) / 10,
      focusScore: Math.round(focusScore * 10) / 10,
      drowsiness: Math.round(drowsiness * 10) / 10,
      activeStress: stressInput,
      inputNeckAngleDeg: Math.round(inputNeck * 10) / 10,
      effectiveNeckAngleDeg: Math.round(effectiveNeck * 10) / 10,
      inputSlouchFactor: Math.round(inputSlouch * 100) / 100,
      effectiveSlouchFactor: Math.round(effectiveSlouch * 100) / 100,
      postureCollapseDeg: Math.round(postureCollapseDeg * 10) / 10,
      movementPulse: movePulse,
      effectiveHeadWeightKg: headWeightKg,
      cervicalLoad: Math.round(cervicalLoad * 10) / 10,
      trapeziusLoad: Math.round(trapeziusLoad * 10) / 10,
      lumbarLoad: Math.round(lumbarLoad * 10) / 10,
      pelvicTiltDeg: Math.round(pelvicTiltDeg * 10) / 10,
      organs: {
        stomachFillPct: Math.round(stomachFillPct * 10) / 10,
        stomachMotilityCpm: Math.round(stomachMotilityTarget * 100) / 100,
        stomachAcidLoad: Math.round(acidPool * 10) / 10,
        liverMetabolicLoad: Math.round(liverLoadState * 10) / 10,
        gallbladderContraction: Math.round(gallbladderState * 10) / 10,
        pancreasSecretion: Math.round(pancreasState * 10) / 10,
        smallIntestineFillPct: Math.round(smallIntestineFillPct * 10) / 10,
        smallIntestinePeristalsis: Math.round(smallPeristalsis * 10) / 10,
        colonFillPct: Math.round(colonFillPct * 10) / 10,
        colonMotility: Math.round(colonMotility * 10) / 10,
        heartRateBpm: Math.round(heartRateBpm),
        splanchnicBloodFlowPct: Math.round(splanchnicBloodFlowPct * 10) / 10,
        kidneyFiltrationLoad: Math.round(kidneyLoadState * 10) / 10,
        bodyTempDeltaC: Math.round(bodyTempDeltaC * 100) / 100,
        abdominalBloatingPct: Math.round(abdominalBloatingPct * 10) / 10,
        intraAbdominalPressure: Math.round(intraAbdominalPressure * 10) / 10,
        gerdRefluxRisk: Math.round(gerdRefluxRisk * 10) / 10,
        respiratoryRateBpm: Math.round(respiratoryRateBpm * 10) / 10,
        diaphragmExcursionPct: Math.round(diaphragmExcursionPct * 10) / 10,
        hrvMs: Math.round(hrvMs),
        facialFlushPct: Math.round(facialFlushPct * 10) / 10,
        bolusStage,
        bolusProgress: Math.round(bolusProgress * 100) / 100,
      },
    };
  }

  const avgCervical = sumCervical / STEP_COUNT;
  const avgFocus = awakeCount > 0 ? sumFocusAwake / awakeCount : 0;
  const avgNeck = awakeCount > 0 ? sumNeckEffective / awakeCount : 12;
  const avgSlouch = awakeCount > 0 ? sumSlouchEffective / awakeCount : 0.2;

  const neckExcess = Math.max(0, avgNeck - 14);
  const sitHours = sumSittingMinutes / 60;
  const recoverPenalty = 1 / Math.max(0.55, cal.recoveryMult);
  const neckDriftDeg30d =
    Math.round(clamp(neckExcess * 0.08 * (sitHours / 6) * recoverPenalty, 0, 6.5) * 10) / 10;
  const neckDriftDeg90d =
    Math.round(clamp(neckDriftDeg30d * 2.35, 0, 14.5) * 10) / 10;

  const shoulderRiskScore = Math.round(
    clamp(avgSlouch * 65 + (peakTrapezius / 100) * 35, 0, 100),
  );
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
      sleepDebt * 48 +
        (peakCervical > 65 ? (peakCervical - 65) * 0.8 : 0) +
        (totalCaffeineMg > 350 ? 18 : 0) +
        (peakKidneyLoad > 70 ? 8 : 0),
      0,
      100,
    ),
  );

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
      totalCaffeineMg: Math.round(totalCaffeineMg),
      totalWaterMl: Math.round(totalWaterMl),
      peakHeartRateBpm: Math.round(peakHeartRateBpm),
      peakStomachFillPct: Math.round(peakStomachFillPct),
      peakLiverLoad: Math.round(peakLiverLoad),
      peakGallbladderContraction: Math.round(peakGallbladderContraction),
      peakKidneyLoad: Math.round(peakKidneyLoad),
      peakBloatingPct: Math.round(peakBloatingPct),
      peakGerdRisk: Math.round(peakGerdRisk),
      minHrvMs: Math.round(minHrvMs),
      computeTimeMs: Math.round((tEnd - tStart) * 100) / 100,
    },
    calibration: cal,
  };
}
