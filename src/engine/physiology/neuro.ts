/**
 * Sleep-wake regulation, neuroendocrine rhythms and autonomic outflow.
 *
 * Sleepiness follows Borbély's two-process model: a homeostatic sleep pressure S that
 * saturates exponentially during wakefulness (τ ≈ 18.2 h) and discharges during sleep
 * (τ ≈ 4.2 h), opposed by a circadian alerting signal C.
 *
 * Caffeine does not "add energy" — it competitively blocks adenosine A1/A2a receptors, so
 * the model computes receptor occupancy from plasma concentration and reduces the *perceived*
 * fraction of accumulated sleep pressure. When the drug clears, the unchanged S is felt in
 * full, which reproduces the caffeine crash without any ad-hoc term.
 *
 * Sleep itself is not a switch. The night is built from ~90 minute NREM-REM cycles in which
 * slow-wave sleep is front-loaded and REM lengthens towards morning, and each stage carries
 * its own autonomic, respiratory and thermoregulatory signature. Crucially, process S is
 * discharged in proportion to slow-wave activity rather than to time in bed, which is what
 * makes a fragmented eight hours less restorative than a consolidated six.
 */

import { approach, clamp01, clampNum } from './body';

/**
 * Standard AASM sleep stages. N1 is the drowsy transition, N2 the bulk of the night,
 * N3 slow-wave (deep) sleep, and REM the dreaming stage with muscle atonia.
 */
export type SleepStage = 'wake' | 'n1' | 'n2' | 'n3' | 'rem';

export interface NeuroStateInternal {
  sleepPressure: number; // S, 0 ~ 1
  // ---- Sleep architecture ----
  /** Minutes elapsed since the subject fell asleep; 0 while awake. */
  minutesAsleep: number;
  stage: SleepStage;
  /** Normalised EEG slow-wave activity, 0 ~ 1. Peaks in early N3 and drives S discharge. */
  slowWaveActivity: number;
  /** Sleep pressure at lights-out, which sets how much slow-wave rebound the night carries. */
  pressureAtOnset: number;
  alcoholAtOnset: number;
  minutesInN3: number;
  minutesInRem: number;
  minutesAwakeInBed: number;
  awakenings: number;
  /** Time in bed actually spent asleep, as a percentage — the clinical sleep-efficiency index. */
  sleepEfficiencyPct: number;
  growthHormone: number; // µg/L, pulsatile and slow-wave driven
  circadian: number; // C, 0 ~ 1 alerting
  caffeinePlasmaMg: number; // amount in the body (mg)
  caffeineConcMgL: number;
  occupancy: number; // 0 ~ 1 adenosine receptor blockade
  /**
   * Dose-linear catecholamine/HPA drive from caffeine. Receptor occupancy saturates
   * around 3 mg/L, but plasma catecholamine and cortisol responses keep climbing with
   * dose — which is why a 320 mg espresso shot on an empty stomach feels so different
   * from a 100 mg cup after breakfast even though both nearly saturate A2a receptors.
   */
  caffeineAutonomicDrive: number; // 0 ~ 1.2
  effectiveAdenosine: number; // 0 ~ 1
  cortisol: number; // nmol/L
  melatonin: number; // pg/mL
  adrenaline: number; // 0 ~ 1
  sympathetic: number; // 0 ~ 100
  vagal: number; // 0 ~ 100
  alertness: number; // 0 ~ 100
  kss: number; // 1 ~ 9
  reactionTimeMs: number;
  workingMemory: number; // 0 ~ 100
  painPerception: number; // 0 ~ 100
  mood: number; // -50 ~ +50
  sleepDebtMin: number;
}

export interface NeuroParams {
  caffeineHalfLifeHours: number;
  caffeineVdL: number; // volume of distribution (0.6 L/kg)
  age: number;
  /** Habitual sleep need in minutes (defaults 465 ≈ 7.75 h). */
  sleepNeedMin: number;
}

export interface NeuroDrivers {
  /** 0 ~ 0.5 of luteal sleep disruption; 0 outside it and for male bodies. */
  lutealSleepPenalty: number;
  timeMin: number; // minutes since 06:00
  isSleeping: boolean;
  stressInput: number; // 0 ~ 1 psychological load
  caffeineAbsorbedMgMin: number;
  /** Gastric contents, 0 ~ 1 — buffers the caffeine hit. */
  gastricFill01: number;
  glucose: number;
  glucoseFalling: boolean;
  splanchnicFlowPct: number;
  alcohol01: number;
  acetaldehyde: number;
  coreTempC: number;
  movement01: number;
  painLoad: number; // 0 ~ 100 nociceptive input from tissue load
  hypoxia01: number; // 0 ~ 1 derived from SpO2 deficit
  upright01: number;
  digestiveDemand01: number;
  /** Bladder urgency, 0 ~ 100 — the usual cause of a small-hours awakening. */
  bladderUrge: number;
  /** Ambient temperature, °C. A hot room costs slow-wave sleep. */
  ambientTempC: number;
  /** Effort as a fraction of the reserve above resting metabolism, 0 ~ 1. */
  effort01: number;
}

const TAU_RISE_MIN = 1092; // 18.2 h
const TAU_FALL_MIN = 252; // 4.2 h
const CAFFEINE_EC50_MG_L = 3.0;

export function createNeuroState(sleepQualityPrev: number, sleepHoursPrev: number): NeuroStateInternal {
  // Residual pressure after an imperfect night: a full 8 h night discharges S to ~0.18
  const residual = clampNum(0.52 - sleepHoursPrev * 0.045 - sleepQualityPrev * 0.12, 0.08, 0.62);
  return {
    sleepPressure: residual,
    circadian: 0.55,
    caffeinePlasmaMg: 0,
    caffeineConcMgL: 0,
    occupancy: 0,
    caffeineAutonomicDrive: 0,
    effectiveAdenosine: residual,
    cortisol: 330,
    melatonin: 6,
    adrenaline: 0.08,
    sympathetic: 28,
    vagal: 55,
    alertness: 70,
    kss: 4,
    reactionTimeMs: 265,
    workingMemory: 82,
    painPerception: 8,
    mood: 6,
    sleepDebtMin: Math.max(0, 465 - sleepHoursPrev * 60),
    minutesAsleep: 0,
    stage: 'wake',
    slowWaveActivity: 0,
    pressureAtOnset: residual,
    alcoholAtOnset: 0,
    minutesInN3: 0,
    minutesInRem: 0,
    minutesAwakeInBed: 0,
    awakenings: 0,
    sleepEfficiencyPct: 100,
    growthHormone: 0.3,
  };
}

/** Circadian alerting signal C(t); peaks in the evening "wake-maintenance zone" (~20:00). */
export function circadianAlerting(timeMin: number): number {
  const clock = ((timeMin + 360) % 1440) / 1440; // 0 = midnight
  // Peak at 20:00 (0.833), trough at 04:00-05:00
  return 0.5 + 0.5 * Math.cos(2 * Math.PI * (clock - 0.833));
}

/** Circadian core-temperature offset (°C) — minimum ~04:30, maximum ~17:30. */
export function circadianTempOffset(timeMin: number): number {
  const clock = ((timeMin + 360) % 1440) / 1440;
  return 0.33 * Math.cos(2 * Math.PI * (clock - 0.729));
}

/** A full NREM-REM cycle runs about 90 minutes in a healthy adult. */
const SLEEP_CYCLE_MIN = 90;

/**
 * Resolves which stage the sleeper is in from the time since sleep onset.
 *
 * Within each cycle the sleeper descends N1 -> N2 -> N3 and returns through N2 to REM.
 * Across the night the two deep stages trade places: slow-wave sleep is concentrated in
 * the first two cycles and is nearly gone by the fourth, while REM episodes grow from
 * ~10 minutes to ~35. Both shares are modulated by what the day did to the sleeper —
 * sleep debt buys extra slow-wave rebound, alcohol suppresses REM early and so on.
 */
function resolveStage(
  minutesAsleep: number,
  swsGain: number,
  remGain: number,
): { stage: SleepStage; swa: number } {
  const cycle = Math.floor(minutesAsleep / SLEEP_CYCLE_MIN);
  const u = (minutesAsleep % SLEEP_CYCLE_MIN) / SLEEP_CYCLE_MIN;

  // Slow-wave pressure decays cycle by cycle; REM propensity builds.
  const swsFrac = clampNum(0.4 * Math.exp(-cycle / 1.45) * swsGain, 0, 0.5);
  const remFrac = clampNum((0.12 + 0.075 * cycle) * remGain, 0.04, 0.42);

  // Descent through the lighter stages, deep sleep, ascent, then REM at the cycle's end.
  const n1End = cycle === 0 ? 0.06 : 0.02;
  const n3End = n1End + swsFrac;
  const remStart = 1 - remFrac;

  if (u < n1End) return { stage: 'n1', swa: 0.1 };
  if (u < n3End) {
    // Slow-wave activity peaks in the middle of the N3 bout and is deepest early on.
    const within = swsFrac > 1e-6 ? (u - n1End) / swsFrac : 0;
    const shape = Math.sin(Math.PI * clamp01(within));
    return { stage: 'n3', swa: clamp01(shape * Math.exp(-cycle / 1.6)) };
  }
  if (u < remStart) return { stage: 'n2', swa: 0.22 * Math.exp(-cycle / 2.4) };
  return { stage: 'rem', swa: 0.03 };
}

/** Per-stage physiology, as measured in polysomnography. */
export interface SleepStageEffects {
  /** Added to vagal outflow: maximal in slow-wave sleep. */
  vagal: number;
  /** Added to sympathetic outflow: REM carries phasic surges. */
  sympathetic: number;
  /** Multiplier on metabolic rate; the REM brain runs close to waking levels. */
  metabolic: number;
  /**
   * How much thermoregulation still works. During REM the body is effectively
   * poikilothermic: shivering and sweating are both suspended.
   */
  thermoregulation: number;
  /** Multiplier on tidal volume regularity and depth. */
  ventilation: number;
}

/**
 * How far the blood-pressure set-point drops in each stage, 0 ~ 1. Slow-wave sleep gives
 * the deepest nocturnal dip; REM brings pressure back close to waking levels.
 */
export function sleepDipFor(stage: SleepStage): number {
  switch (stage) {
    case 'n1':
      return 0.35;
    case 'n2':
      return 0.8;
    case 'n3':
      return 1;
    case 'rem':
      return 0.3;
    default:
      return 0;
  }
}

export function sleepStageEffects(stage: SleepStage): SleepStageEffects {
  switch (stage) {
    case 'n1':
      return { vagal: 4, sympathetic: -2, metabolic: 0.97, thermoregulation: 0.95, ventilation: 0.97 };
    case 'n2':
      return { vagal: 12, sympathetic: -5, metabolic: 0.93, thermoregulation: 1, ventilation: 0.94 };
    case 'n3':
      return { vagal: 20, sympathetic: -9, metabolic: 0.89, thermoregulation: 1, ventilation: 0.9 };
    case 'rem':
      return { vagal: -2, sympathetic: 9, metabolic: 1.01, thermoregulation: 0.15, ventilation: 1.02 };
    default:
      return { vagal: 0, sympathetic: 0, metabolic: 1, thermoregulation: 1, ventilation: 1 };
  }
}

export function stepNeuro(
  st: NeuroStateInternal,
  p: NeuroParams,
  d: NeuroDrivers,
  dtMin: number,
): void {
  // ---------- 1. Sleep architecture ----------
  if (d.isSleeping) {
    if (st.minutesAsleep === 0) {
      st.pressureAtOnset = st.sleepPressure;
      // Latched, because the night's architecture is set by what is on board when the
      // sleeper goes under. The REM debt and the 03:00 rebound outlast the alcohol itself.
      st.alcoholAtOnset = d.alcohol01;
    }
    st.minutesAsleep += dtMin;

    // A night in sleep debt rebounds with deeper slow-wave sleep; a hot room, a late
    // coffee and pain all cost it. Alcohol is the classic REM suppressant — it buys deep
    // sleep in the first half of the night and takes it back later with awakenings.
    const swsGain = clampNum(
      (0.72 + 0.72 * st.pressureAtOnset) *
        (1 - 0.3 * st.occupancy) *
        (1 - 0.3 * clamp01((d.ambientTempC - 24) / 10)) *
        (1 + 0.2 * st.alcoholAtOnset) *
        // Slow-wave sleep is measurably reduced in the luteal phase.
        (1 - 0.3 * d.lutealSleepPenalty),
      0.3,
      1.7,
    );
    const remGain = clampNum(1 - 0.55 * st.alcoholAtOnset - 0.15 * st.occupancy, 0.3, 1.25);

    const resolved = resolveStage(st.minutesAsleep, swsGain, remGain);
    st.slowWaveActivity = resolved.swa;

    // Arousals: a full bladder, pain, a hot room or the rebound half of a drinking night
    // all lift the sleeper briefly out of the cycle.
    const arousalPressure =
      clamp01((d.bladderUrge - 72) / 28) * 0.55 +
      clamp01((st.painPerception - 45) / 55) * 0.4 +
      clamp01((d.ambientTempC - 26) / 8) * 0.3 +
      // The rebound half of a drinking night: once the alcohol clears, the suppressed REM
      // comes back as fragmented, shallow sleep in the small hours.
      (st.minutesAsleep > 210 ? st.alcoholAtOnset * 0.75 : 0) +
      clamp01(d.acetaldehyde / 40) * 0.35 +
      // Sleep is measurably worse in the luteal phase: less slow-wave sleep, more
      // awakenings, a lower efficiency. The warmer core is part of the reason, and the
      // rest is progesterone's own metabolites acting on the same receptors as a sedative.
      d.lutealSleepPenalty * 0.7;
    // Deep sleep protects against arousal; REM and N1 are fragile.
    const arousalThreshold = resolved.stage === 'n3' ? 0.85 : resolved.stage === 'n2' ? 0.6 : 0.42;

    if (arousalPressure > arousalThreshold) {
      if (st.stage !== 'wake') st.awakenings += 1;
      st.stage = 'wake';
      st.slowWaveActivity = 0;
      st.minutesAwakeInBed += dtMin;
    } else {
      st.stage = resolved.stage;
      if (resolved.stage === 'n3') st.minutesInN3 += dtMin;
      else if (resolved.stage === 'rem') st.minutesInRem += dtMin;
    }

    // Process S is discharged by slow-wave activity, not by lying still: this is why the
    // first two cycles do most of the restoration and a fragmented night does not. Time
    // spent awake in bed restores nothing — the pressure goes on rising, which is the whole
    // reason a broken night costs the next day.
    if (st.stage === 'wake') {
      st.sleepPressure = Math.min(1, st.sleepPressure + ((1 - st.sleepPressure) / TAU_RISE_MIN) * dtMin);
      st.sleepDebtMin += dtMin * 0.5;
    } else {
      const dischargeGain = 0.35 + 1.5 * st.slowWaveActivity;
      st.sleepPressure = Math.max(
        0.04,
        st.sleepPressure - ((st.sleepPressure / TAU_FALL_MIN) * dischargeGain) * dtMin,
      );
      st.sleepDebtMin = Math.max(0, st.sleepDebtMin - dtMin * (0.35 + st.slowWaveActivity * 1.1));
    }
    st.sleepEfficiencyPct = clampNum(
      ((st.minutesAsleep - st.minutesAwakeInBed) / Math.max(1, st.minutesAsleep)) * 100,
      0,
      100,
    );
  } else {
    st.minutesAsleep = 0;
    st.stage = 'wake';
    st.slowWaveActivity = 0;
    st.sleepPressure = Math.min(1, st.sleepPressure + ((1 - st.sleepPressure) / TAU_RISE_MIN) * dtMin);
  }

  // ---------- 1b. Growth hormone: pulsatile, locked to slow-wave sleep ----------
  // Roughly 70% of the daily GH output is released in the first slow-wave episode of the
  // night, which is why short or fragmented sleep blunts overnight tissue repair.
  const ghTarget = clampNum(
    0.2 + st.slowWaveActivity * 14 + Math.max(0, 1 - d.glucose / 80) * 1.2,
    0.1,
    18,
  );
  st.growthHormone = approach(st.growthHormone, ghTarget, st.slowWaveActivity > 0.2 ? 5 : 14, dtMin);

  // ---------- 2. Process C: circadian alerting ----------
  st.circadian = circadianAlerting(d.timeMin);

  // ---------- 3. Caffeine PK/PD ----------
  st.caffeinePlasmaMg += d.caffeineAbsorbedMgMin * dtMin;
  const ke = Math.LN2 / (p.caffeineHalfLifeHours * 60);
  st.caffeinePlasmaMg = Math.max(0, st.caffeinePlasmaMg * Math.exp(-ke * dtMin));
  st.caffeineConcMgL = st.caffeinePlasmaMg / p.caffeineVdL;
  st.occupancy = st.caffeineConcMgL / (st.caffeineConcMgL + CAFFEINE_EC50_MG_L);
  // An empty stomach gives a faster, higher peak and an unbuffered autonomic hit
  const gastricBuffer = 1 - 0.28 * clamp01(d.gastricFill01);
  st.caffeineAutonomicDrive = clampNum((st.caffeineConcMgL / 7.5) * gastricBuffer, 0, 1.25);
  st.effectiveAdenosine = st.sleepPressure * (1 - 0.78 * st.occupancy);

  // ---------- 4. Cortisol: circadian + CAR + stressors ----------
  const clock = ((d.timeMin + 360) % 1440) / 60; // hours 0-24
  // Nadir ~00:00, awakening response peak ~08:00
  const circadianCortisol =
    95 + 300 * Math.exp(-Math.pow((clock - 8) / 2.6, 2)) + 140 * Math.exp(-Math.pow((clock - 13.5) / 5.5, 2));
  const cortisolTarget = clampNum(
    circadianCortisol * (d.isSleeping ? 0.55 : 1) +
      d.stressInput * 230 +
      st.caffeineAutonomicDrive * 150 * (d.glucose < 95 ? 1.3 : 0.8) +
      clamp01(d.painLoad / 100) * 70 +
      clampNum((78 - d.glucose) * 6, 0, 150) +
      // Sleep restriction raises cortisol, and it does so in the evening, when the healthy
      // curve should be at its lowest. That late elevation is a large part of why a short
      // night shows up as a worse glucose curve the following day.
      clamp01(st.sleepDebtMin / 240) * (clock >= 15 && clock < 23 ? 120 : 45),
    60,
    780,
  );
  st.cortisol = approach(st.cortisol, cortisolTarget, 14, dtMin);

  // ---------- 5. Melatonin (DLMO ~21:00, suppressed by caffeine & bright evening light) ----------
  // Dim-light melatonin onset — the 10 pg/mL crossing — falls around 21:00 for a 06:00
  // riser, climbs to a 60-80 pg/mL peak in the small hours and is switched off by morning
  // light. The curve has to be wide enough to have genuinely risen by bedtime, not merely
  // be starting to.
  const melTarget =
    clock >= 20 || clock < 7
      ? clampNum(
          74 * Math.exp(-Math.pow((((clock + 3) % 24) - 5.5) / 4.2, 2)) * (1 - 0.3 * st.occupancy),
          2,
          90,
        )
      : 3;
  st.melatonin = approach(st.melatonin, melTarget, 25, dtMin);

  // ---------- 6. Adrenaline: fast catecholamine pulse (t½ ≈ 2 min) ----------
  const adrenalineTarget = clamp01(
    0.05 +
      d.stressInput * 0.62 +
      st.caffeineAutonomicDrive * 0.27 +
      clampNum((72 - d.glucose) / 18, 0, 1) * 0.55 +
      Math.max(0, d.movement01 - 0.5) * 0.4 +
      clamp01(d.acetaldehyde / 35) * 0.3 +
      d.hypoxia01 * 0.4,
  );
  st.adrenaline = approach(st.adrenaline, adrenalineTarget, 2.2, dtMin);

  // ---------- 7. Nociception ----------
  const painTarget = clampNum(
    Math.max(0, d.painLoad - 38) * 1.35 * (1 + st.sleepPressure * 0.35) - d.movement01 * 12,
    0,
    100,
  );
  st.painPerception = approach(st.painPerception, painTarget, 9, dtMin);

  // ---------- 8. Autonomic outflow ----------
  // Each sleep stage shifts the autonomic balance in its own direction: slow-wave sleep is
  // the most vagal state the body reaches, while REM carries sympathetic surges that can
  // briefly take heart rate and blood pressure back to waking levels.
  const stageFx = sleepStageEffects(st.stage);
  const sympTarget = clampNum(
    stageFx.sympathetic +
      (d.isSleeping ? 15 : 26) +
      d.stressInput * 34 +
      st.adrenaline * 26 +
      st.caffeineAutonomicDrive * 25 +
      st.painPerception * 0.2 +
      d.upright01 * 5 +
      d.digestiveDemand01 * 6 +
      clamp01(d.acetaldehyde / 40) * 12 +
      st.sleepPressure * 8 +
      // Exercise is the largest sympathetic stimulus the body meets. Central command raises
      // outflow the instant the effort begins, and the muscle metaboreflex adds to it as
      // metabolites accumulate. A model that leaves this out has a heart that must beat
      // faster to make up for a ventricle that was never told to contract harder.
      Math.pow(clamp01(d.effort01), 0.85) * 62 -
      d.movement01 * 4,
    8,
    100,
  );
  st.sympathetic = approach(st.sympathetic, sympTarget, 1.8, dtMin);

  const vagalTarget = clampNum(
    stageFx.vagal +
      (d.isSleeping ? 70 : 60) -
      d.stressInput * 32 -
      st.caffeineAutonomicDrive * 15 -
      d.alcohol01 * 22 -
      d.digestiveDemand01 * 6 -
      Math.max(0, d.coreTempC - 37.2) * 25 -
      st.painPerception * 0.12 -
      // Vagal withdrawal is the first thing that happens when effort begins and accounts
      // for the whole of the heart-rate rise up to about 100 bpm, before sympathetic
      // activation takes over.
      clamp01(d.effort01 / 0.4) * 48 +
      d.movement01 * 4,
    8,
    95,
  );
  st.vagal = approach(st.vagal, vagalTarget, 2.2, dtMin);

  // ---------- 9. Alertness, sleepiness scale and cognition ----------
  // Postprandial dip: splanchnic steal + insulin-mediated glucose fall + orexin suppression
  const postprandialDrag = clamp01((d.splanchnicFlowPct - 26) / 16) * 16;
  const hypoglycemicDrag = clampNum((92 - d.glucose) / 16, 0, 1.4) * 18 * (d.glucoseFalling ? 1.25 : 0.7);
  const alertnessRaw =
    100 -
    st.effectiveAdenosine * 72 -
    (1 - st.circadian) * 26 -
    postprandialDrag -
    hypoglycemicDrag -
    d.alcohol01 * 22 -
    clamp01(st.melatonin / 60) * 14 +
    d.movement01 * 9;
  st.alertness = approach(st.alertness, clampNum(alertnessRaw, 0, 100), 3, dtMin);

  st.kss = clampNum(9 - (st.alertness / 100) * 7.6, 1, 9);
  // PVT reaction time degrades non-linearly with sleepiness
  st.reactionTimeMs = clampNum(
    232 + Math.pow(clamp01(1 - st.alertness / 100), 1.8) * 420 + d.alcohol01 * 90,
    205,
    900,
  );
  st.workingMemory = clampNum(
    st.alertness * 0.72 +
      22 -
      d.alcohol01 * 26 -
      clamp01(st.painPerception / 100) * 14 -
      Math.max(0, st.sympathetic - 78) * 0.5,
    0,
    100,
  );
  st.mood = clampNum(
    14 - d.stressInput * 34 + (st.alertness - 55) * 0.3 - clamp01(d.acetaldehyde / 40) * 18 + d.movement01 * 10,
    -50,
    50,
  );
}

/** Legacy 0-100 drowsiness readout derived from the two-process model. */
export function drowsinessFromNeuro(st: NeuroStateInternal, isSleeping: boolean): number {
  if (isSleeping) return clampNum(78 + st.sleepPressure * 20, 0, 100);
  return clampNum((st.kss - 1) * 12.5, 0, 100);
}
