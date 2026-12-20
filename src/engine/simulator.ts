import { calibrateProfile, clamp, formatSimTime } from './calibrator';
import type {
  BioStepState,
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
  // Blend lightly with body weight since skull mass varies less than total mass
  const scaled = baseLoad * (0.78 + 0.22 * headMassRatio);
  return Math.round(scaled * 10) / 10;
}

/**
 * Computes instantaneous biomechanical load targets given live pose/stress sliders,
 * useful for instant 3D pose preview outside the timeline replay.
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
  };
}

export function runSimulation(profile: UserProfile, scenario: ScenarioConfig): SimulationResult {
  const tStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const cal = calibrateProfile(profile);
  const dtHours = STEP_MINUTES / 60;

  // Pre-index events onto the 5-min step grid for O(N) performance (< 1ms)
  const mealInGL = new Float64Array(STEP_COUNT);
  const mealInPFWeighted = new Float64Array(STEP_COUNT);
  const caffeineInMg = new Float64Array(STEP_COUNT);
  const waterInMl = new Float64Array(STEP_COUNT);

  const postureNeckTarget = new Float64Array(STEP_COUNT);
  const postureSlouchTarget = new Float64Array(STEP_COUNT);
  const postureActive = new Uint8Array(STEP_COUNT);
  const movementPulseArr = new Float64Array(STEP_COUNT);
  const stressLevelArr = new Float64Array(STEP_COUNT);

  // Default relaxed posture when no posture window is active
  postureNeckTarget.fill(10);
  postureSlouchTarget.fill(0.18);

  let totalCaffeineMg = 0;
  let totalWaterMl = 0;

  for (const ev of scenario.events) {
    const startIdx = clamp(Math.floor(ev.timeMin / STEP_MINUTES), 0, STEP_COUNT - 1);
    const durSteps = Math.max(1, Math.round((ev.durationMin || 15) / STEP_MINUTES));
    const endIdx = clamp(startIdx + durSteps - 1, startIdx, STEP_COUNT - 1);

    if (ev.type === 'meal') {
      const gl = clamp(ev.mealGlycemicLoad ?? 0, 0, 100);
      const pf = clamp(ev.mealProteinFat ?? 0.35, 0, 1);
      // Distribute intake smoothly across the meal event steps
      const n = endIdx - startIdx + 1;
      for (let i = startIdx; i <= endIdx; i++) {
        mealInGL[i] += gl / n;
        mealInPFWeighted[i] += (gl / n) * pf;
      }
    } else if (ev.type === 'caffeine') {
      const mg = clamp(ev.caffeineMg ?? 0, 0, 400);
      totalCaffeineMg += mg;
      const n = endIdx - startIdx + 1;
      for (let i = startIdx; i <= endIdx; i++) {
        caffeineInMg[i] += mg / n;
      }
    } else if (ev.type === 'water') {
      const ml = clamp(ev.waterMl ?? 0, 0, 1000);
      totalWaterMl += ml;
      const n = endIdx - startIdx + 1;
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
  const sleepDebt = 1 - sleepQuality; // 0 (well-rested) -> 1 (exhausted)

  let gutGL = 0;
  let gutPF = 0.35; // rolling weighted protein/fat buffer of active meal
  let glucose = GLUCOSE_BASELINE;
  let insulin = 0; // delayed insulin action above fasting baseline
  let caffeineGut = 0;
  let caffeinePlasma = 0;
  let caffeineFastingStress = 0; // extra sympathetic surge from fasting high-dose caffeine
  let hydration = clamp(70 + sleepQuality * 12, 40, 100);

  let sympathetic = clamp(28 + sleepDebt * 16, 15, 75);
  let cortisol = clamp(32 + sleepDebt * 20, 15, 80); // natural morning baseline

  let cervicalLoad = clamp(8 + sleepDebt * 14, 5, 45);
  let trapeziusLoad = clamp(8 + sleepDebt * 12, 5, 45);
  let lumbarLoad = clamp(6 + sleepDebt * 10, 5, 40);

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

  for (let i = 0; i < STEP_COUNT; i++) {
    const timeMin = i * STEP_MINUTES;
    const isSleeping = timeMin >= SLEEP_START_MIN;

    // --- 1. Metabolic: Meal -> gutGL -> Blood Glucose -> Delayed Insulin ---
    const incomingGL = mealInGL[i];
    if (incomingGL > 0) {
      const incomingPF = mealInPFWeighted[i] / incomingGL;
      const totalGL = gutGL + incomingGL;
      gutPF = totalGL > 0 ? (gutGL * gutPF + incomingGL * incomingPF) / totalGL : incomingPF;
      gutGL = Math.min(180, totalGL);
      lastMealPF = gutPF;
      if (incomingGL > 4 || gutGL > 55) {
        lastPeakGL = Math.max(lastPeakGL, gutGL);
        minutesSinceHighGLPeak = 0;
      }
    } else if (minutesSinceHighGLPeak < 999) {
      minutesSinceHighGLPeak += STEP_MINUTES;
    }

    // Protein/fat slows gastric emptying & blunts peak/reactive crash
    const kAbs = 2.45 * (1 - 0.58 * gutPF); // per hour
    const absFlux = gutGL * kAbs; // GL absorbed per hour
    gutGL = Math.max(0, gutGL - absFlux * dtHours);

    // Master plan Eq. 1: S_gluc * k_abs(PF) * GL_gut - k_clear * S_ins(age) * Insulin * (G - G_base)
    const glucoseRiseRate = cal.glucoseSensitivity * absFlux * 1.45;

    // Delayed insulin secretion rises sharply on rapid high-GL surge, clears slowly
    const insulinDrive =
      Math.max(0, glucose - (GLUCOSE_BASELINE - 2)) * 0.22 +
      absFlux * (1 - 0.45 * gutPF) * 0.095;
    // Older/lower insulinSensitivity keeps insulin higher longer with weaker immediate clearance
    const insulinDecayRate = 0.92 * (0.72 + 0.28 * cal.insulinSensitivity);
    insulin = clamp(insulin + dtHours * (insulinDrive - insulinDecayRate * insulin), 0, 32);

    // When insulin stays elevated after gutGL empties, it drives blood glucose below baseline (reactive dip)
    const effectiveClearance =
      0.088 * cal.insulinSensitivity * insulin * (glucose - (GLUCOSE_BASELINE - 26));
    const basalRecovery = 0.72 * (GLUCOSE_BASELINE - glucose);

    // Add mild hepatic glucose release when sympathetic/cortisol surge
    const stressGlucosePush = Math.max(0, (cortisol - 50) * 0.12);

    glucose = clamp(
      glucose + dtHours * (glucoseRiseRate - effectiveClearance + basalRecovery + stressGlucosePush),
      64,
      205,
    );

    // Quantify reactive hypoglycemia / postprandial drowsiness (0~1)
    const rawDip = glucose < GLUCOSE_BASELINE - 1 ? (GLUCOSE_BASELINE - 1 - glucose) / 14 : 0;
    const highGLCrashWindow =
      lastPeakGL >= 55 && lastMealPF < 0.45 && minutesSinceHighGLPeak >= 50 && minutesSinceHighGLPeak <= 190
        ? clamp(1 - Math.abs(minutesSinceHighGLPeak - 115) / 85, 0, 1) * (1 - lastMealPF) * 0.5
        : 0;
    const postprandialDip = clamp(Math.max(rawDip, highGLCrashWindow), 0, 1);

    // --- 2. Caffeine kinetics & fasting hyper-arousal ---
    const incomingCaf = caffeineInMg[i];
    if (incomingCaf > 0) {
      const isFasting = gutGL < 10;
      caffeineGut = Math.min(600, caffeineGut + incomingCaf);
      if (isFasting) {
        // Fasting high caffeine hits sympathetic & cortisol much harder
        caffeineFastingStress = Math.min(48, caffeineFastingStress + incomingCaf * 0.135);
        if (!loggedFastingCaf && incomingCaf >= 140) {
          loggedFastingCaf = true;
          cascadeLogs.push({
            timeMin,
            clockLabel: formatSimTime(timeMin),
            severity: incomingCaf >= 240 ? 'critical' : 'warn',
            domainChain: '공복 → 고카페인 → 코르티솔/교감신경 과각성',
            message: `위장관 당 부하가 낮은 공복 상태에서 카페인 ${Math.round(totalCaffeineMg > 0 ? incomingCaf : 0)}mg 이상이 유입되어 과각성 위험이 커졌습니다.`,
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
    const waterGain = waterInMl[i] * 0.055 * cal.volumeDistMult;
    const waterLoss = (isSleeping ? 1.1 : 2.1) * dtHours;
    hydration = clamp(hydration + waterGain - waterLoss, 30, 100);

    // --- 3. Neuro-Psychological: Sympathetic, Cortisol, Drowsiness ---
    const stressInput = isSleeping ? 0.04 : stressLevelArr[i];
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
        movementPulseArr[i] * 5,
      10,
      100,
    );
    sympathetic = clamp(sympathetic + dtHours * 2.2 * (sympTarget - sympathetic), 8, 100);

    // Drowsiness combines reactive hypoglycemia, sleep debt, and circadian afternoon dip (~14:30 = 510m)
    const circadianAfternoon = isSleeping ? 0 : 12 * Math.exp(-Math.pow((timeMin - 510) / 130, 2));
    const drowsiness = isSleeping
      ? 92
      : clamp(
          postprandialDip * 68 +
            sleepDebt * 32 +
            circadianAfternoon -
            clamp(cafEffect * 0.85, 0, 28) -
            movementPulseArr[i] * 18,
          0,
          100,
        );

    // --- 4. Cross-domain Coupling: Drowsiness/Fatigue -> Posture Collapse ---
    const inputNeck = isSleeping ? 4 : postureNeckTarget[i];
    const inputSlouch = isSleeping ? 0.08 : postureSlouchTarget[i];
    const movePulse = isSleeping ? 0 : movementPulseArr[i];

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

    // --- 5. Biomechanics: Cervical, Trapezius, Lumbar Load ---
    const headWeightKg = computeEffectiveHeadWeightKg(effectiveNeck, profile.weightKg);

    if (isSleeping) {
      // Overnight musculoskeletal recovery scaled by age recovery multiplier
      cervicalLoad = clamp(cervicalLoad - dtHours * 9.5 * cal.recoveryMult, 4, 100);
      trapeziusLoad = clamp(trapeziusLoad - dtHours * 9.0 * cal.recoveryMult, 4, 100);
      lumbarLoad = clamp(lumbarLoad - dtHours * 8.5 * cal.recoveryMult, 4, 100);
    } else {
      // Master plan Eq. 3: LoadFactor = (1 + 0.075 * neckAngleDeg) * (1 + 0.004 * S_symp)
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

    // --- 6. Yerkes-Dodson Focus Score (Master plan Eq. 4) ---
    const arousalFocus = 100 * Math.exp(-Math.pow(sympathetic - 55, 2) / (2 * 25 * 25));
    const distractionPenalty =
      postprandialDip * 0.36 +
      clamp((cervicalLoad - 48) / 155, 0, 0.25) +
      clamp((72 - hydration) / 160, 0, 0.16) +
      sleepDebt * 0.14;
    const focusScore = isSleeping
      ? 0
      : clamp(arousalFocus * (1 - distractionPenalty) + movePulse * 6, 0, 100);

    // Cascade diagnostic logging
    if (!loggedGlucoseSpike && glucose >= 145) {
      loggedGlucoseSpike = true;
      cascadeLogs.push({
        timeMin,
        clockLabel: formatSimTime(timeMin),
        severity: 'warn',
        domainChain: '고탄수 식사 → 급격한 혈당 스파이크',
        message: `혈당이 ${Math.round(glucose)} mg/dL까지 상승했습니다. 지연 인슐린 분비로 약 60~120분 뒤 식곤증이 발생할 수 있습니다.`,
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
    };
  }

  const avgCervical = sumCervical / STEP_COUNT;
  const avgFocus = awakeCount > 0 ? sumFocusAwake / awakeCount : 0;
  const avgNeck = awakeCount > 0 ? sumNeckEffective / awakeCount : 12;
  const avgSlouch = awakeCount > 0 ? sumSlouchEffective / awakeCount : 0.2;

  // 30d / 90d structural adaptation projection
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
    clamp((highSpikeMinutes / 180) * 52 + (dipMinutes / 150) * 32 + (cal.glucoseSensitivity - 1) * 40, 0, 100),
  );
  const recoveryDebtScore = Math.round(
    clamp(sleepDebt * 48 + (peakCervical > 65 ? (peakCervical - 65) * 0.8 : 0) + (totalCaffeineMg > 350 ? 18 : 0), 0, 100),
  );

  const longTerm: LongTermProjection = {
    neckDriftDeg30d,
    neckDriftDeg90d,
    shoulderRiskScore,
    metabolicStrainScore,
    recoveryDebtScore,
    bmrTrendNote:
      metabolicStrainScore > 60
        ? '잦은 혈당 스파이크와 활동 부족으로 인슐린 감수성 저하 및 피로 누적 경향'
        : shoulderRiskScore > 60
          ? '라운드 숄더 고착 및 승모근 단축 주의 구간'
          : '현재 루틴은 비교적 양호한 대사·자세 균형을 유지합니다.',
  };

  if (cascadeLogs.length === 0) {
    cascadeLogs.push({
      timeMin: 360,
      clockLabel: formatSimTime(360),
      severity: 'info',
      domainChain: '전 도메인 안정 루프',
      message: '혈당 변동폭과 근골격 하중이 모두 안정 구간 내에서 유지되고 있습니다.',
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
      computeTimeMs: Math.round((tEnd - tStart) * 100) / 100,
    },
    calibration: cal,
  };
}
