import { approach, clamp01, clampNum } from './body';

/**
 * The thyroid axis, and the metabolic adaptation it produces.
 *
 * Basal metabolic rate was a constant computed once from height, weight, age and sex. A real
 * one is a regulated variable, and what regulates it is the amount of active thyroid hormone
 * the liver chooses to make. Thyroxine is almost inert; nearly all of the effect comes from
 * the triiodothyronine converted out of it, and the enzymes that do the converting can
 * instead shunt it to an inactive isomer. Which way they go is decided by whether the body
 * thinks it is being fed.
 *
 * That is why metabolic rate falls when someone stops eating. Leptin falls with the fat it
 * is secreted from and with the insulin of a recent meal, the hypothalamus reads it as a
 * report on how much energy is in hand, and within a day the conversion has shifted and the
 * active hormone is down a fifth. The engine already computed leptin and used it only for
 * appetite; this is the loop it was missing.
 *
 * The same shift, driven by cortisol and the inflammatory cytokines instead of by hunger, is
 * the low-T3 state of serious illness.
 */

export interface ThyroidState {
  /** Thyrotropin (mIU/L): 0.4 to 4.0, peaking in the small hours. */
  tsh: number;
  /** Free thyroxine (pmol/L): the slow reservoir, 12 to 22. */
  freeT4: number;
  /** Free triiodothyronine (pmol/L): the active hormone, 3.5 to 6.5. */
  freeT3: number;
  /** Reverse T3 (nmol/L): the inactive isomer the shunt produces. */
  reverseT3: number;
  /** 0.5 ~ 1.3: how far the conversion is running toward the active hormone. */
  deiodinase: number;
}

export interface ThyroidDrivers {
  timeMin: number;
  /** Leptin (ng/mL): the hypothalamus's report on how much energy is in hand. */
  leptin: number;
  /** The leptin this body carries when fed, which is what the fall is measured against. */
  leptinFed: number;
  cortisol: number;
  il6: number;
  /** Mean skin temperature (C); cold drives the axis up through the hypothalamus. */
  skinTempC: number;
}

const TSH_REF = 1.8;
const T4_REF = 16;
const T3_REF = 5.0;
const RT3_REF = 0.28;
/** Plasma T3 turns over in about a day, so a day of fasting shows part of the fall, not all. */
const T3_TAU_MIN = 1000;
/** Thyroxine has a week-long half-life: over one simulated day it barely moves. */
const T4_TAU_MIN = 4200;
const TAU = Math.PI * 2;

export function createThyroidState(): ThyroidState {
  return {
    tsh: TSH_REF,
    freeT4: T4_REF,
    freeT3: T3_REF,
    reverseT3: RT3_REF,
    deiodinase: 1,
  };
}

export function stepThyroid(st: ThyroidState, d: ThyroidDrivers, dtMin: number): void {
  const clockHour = ((d.timeMin + 360) % 1440) / 60;

  // Cold is sensed at the skin and answered through the hypothalamus, which is why a cold
  // room raises the axis before the core has moved at all.
  const coldDrive = clamp01((31.5 - d.skinTempC) / 7);
  // Leptin is read as a fraction of what this body carries when it is fed, so the signal is
  // the fall rather than the level: a lean person is not permanently starving.
  const energySufficiency = clamp01(d.leptin / Math.max(0.5, d.leptinFed));

  // ---------- 1. Thyrotropin ----------
  // The circadian peak is in the small hours and the nadir in the late afternoon, which is
  // why the time a sample was drawn matters as much as the number it gives.
  const circadian = 1 + 0.5 * Math.cos(((clockHour - 2.5) / 24) * TAU);
  // Negative feedback is steep: the pituitary reads thyroxine on a log scale, which is how a
  // thyroid can be half-failed with a normal hormone level and only the thyrotropin raised.
  const feedback = Math.pow(T4_REF / clampNum(st.freeT4, 4, 40), 1.7);
  const tshTarget = clampNum(
    TSH_REF *
      circadian *
      feedback *
      (0.6 + 0.4 * energySufficiency) *
      (1 - 0.3 * clamp01((d.cortisol - 420) / 520)) *
      (1 + 0.28 * coldDrive),
    0.08,
    14,
  );
  st.tsh = approach(st.tsh, tshTarget, 55, dtMin);

  // ---------- 2. The conversion, which is where the adaptation happens ----------
  // Two enzymes make the active hormone and a third destroys it. Starvation, cortisol and
  // the inflammatory cytokines all push the balance toward the third.
  const fasting = 1 - 0.5 * (1 - energySufficiency);
  const illness = 1 - 0.26 * clamp01((d.il6 - 2) / 8);
  const glucocorticoid = 1 - 0.16 * clamp01((d.cortisol - 420) / 520);
  const cold = 1 + 0.2 * coldDrive;
  st.deiodinase = clampNum(
    approach(st.deiodinase, fasting * illness * glucocorticoid * cold, 95, dtMin),
    0.45,
    1.35,
  );

  // ---------- 3. The hormones themselves ----------
  const t4Target = T4_REF * (0.62 + 0.38 * clamp01(st.tsh / TSH_REF));
  st.freeT4 = clampNum(approach(st.freeT4, t4Target, T4_TAU_MIN, dtMin), 5, 36);

  const t3Target = T3_REF * (st.freeT4 / T4_REF) * st.deiodinase;
  st.freeT3 = clampNum(approach(st.freeT3, t3Target, T3_TAU_MIN, dtMin), 1.4, 12);

  // What is not converted to the active hormone goes to the inactive isomer, so the two move
  // in opposite directions. A low T3 with a raised reverse T3 is the signature of the shunt;
  // a low T3 with a low reverse T3 would mean a failing gland instead.
  const rt3Target = RT3_REF * (2.3 - 1.3 * st.deiodinase);
  st.reverseT3 = clampNum(approach(st.reverseT3, rt3Target, T3_TAU_MIN * 0.8, dtMin), 0.08, 1.4);
}

/**
 * What the active hormone does to resting metabolic rate. Not one for one: a good part of
 * basal expenditure is work the body does whatever its thyroid is doing, so the obligatory
 * fraction does not scale. A fifth off the hormone buys perhaps six percent off the rate,
 * which is the size of the metabolic adaptation people measure when they diet.
 */
export function metabolicRateFactor(st: ThyroidState): number {
  return clampNum(0.7 + 0.3 * (st.freeT3 / T3_REF), 0.68, 1.4);
}

/**
 * Triiodothyronine is directly positively chronotropic, on top of anything the autonomic
 * nervous system is doing: it raises the sinus node's own rate by changing which ion
 * channels it expresses. It is why a resting tachycardia is the first thing noticed in an
 * overactive thyroid and a slow pulse in an underactive one.
 */
export function thyroidChronotropy(st: ThyroidState): number {
  return clampNum((st.freeT3 / T3_REF - 1) * 15, -11, 20);
}
