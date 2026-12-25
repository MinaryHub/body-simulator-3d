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
 */

import { approach, clamp01, clampNum } from './body';

export interface NeuroStateInternal {
  sleepPressure: number; // S, 0 ~ 1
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

export function stepNeuro(
  st: NeuroStateInternal,
  p: NeuroParams,
  d: NeuroDrivers,
  dtMin: number,
): void {
  // ---------- 1. Process S: homeostatic sleep pressure ----------
  if (d.isSleeping) {
    st.sleepPressure = Math.max(0.04, st.sleepPressure - (st.sleepPressure / TAU_FALL_MIN) * dtMin);
    st.sleepDebtMin = Math.max(0, st.sleepDebtMin - dtMin * 0.75);
  } else {
    st.sleepPressure = Math.min(1, st.sleepPressure + ((1 - st.sleepPressure) / TAU_RISE_MIN) * dtMin);
  }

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
      clampNum((78 - d.glucose) * 6, 0, 150),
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
  const sympTarget = clampNum(
    (d.isSleeping ? 15 : 26) +
      d.stressInput * 34 +
      st.adrenaline * 26 +
      st.caffeineAutonomicDrive * 25 +
      st.painPerception * 0.2 +
      d.upright01 * 5 +
      d.digestiveDemand01 * 6 +
      clamp01(d.acetaldehyde / 40) * 12 +
      st.sleepPressure * 8 -
      d.movement01 * 4,
    8,
    100,
  );
  st.sympathetic = approach(st.sympathetic, sympTarget, 1.8, dtMin);

  const vagalTarget = clampNum(
    (d.isSleeping ? 78 : 60) -
      d.stressInput * 32 -
      st.caffeineAutonomicDrive * 15 -
      d.alcohol01 * 22 -
      d.digestiveDemand01 * 6 -
      Math.max(0, d.coreTempC - 37.2) * 25 -
      st.painPerception * 0.12 +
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
