/**
 * Low-grade systemic inflammation and the tissue-repair axis.
 *
 * Interleukin-6 is the hinge between how someone lives and how inflamed they are. It has a
 * marked circadian rhythm peaking in the small hours, it rises with accumulated sleep debt,
 * it is secreted continuously by visceral adipose tissue, and it is released from working
 * muscle as a myokine. Cortisol restrains it. C-reactive protein is the liver's slow
 * read-out of that signal: it lags IL-6 by hours and clears with a ~19 h half-life, which is
 * why it reports the week rather than the moment.
 *
 * The loop closes back on the rest of the body. Circulating IL-6 blunts insulin signalling,
 * lowers the threshold for pain, produces the fatigue of sickness behaviour, and nudges the
 * hypothalamic temperature set-point upward.
 *
 * Growth hormone runs the other way. Released in pulses locked to slow-wave sleep, it drives
 * overnight lipolysis and the musculoskeletal repair that a night is supposed to deliver.
 */

import { approach, clamp01, clampNum } from './body';

export interface ImmuneState {
  /** Plasma interleukin-6, pg/mL. Healthy adults sit at 1-5. */
  il6: number;
  /** C-reactive protein, mg/L. Under 1 is low cardiovascular risk, over 3 is high. */
  crp: number;
  /** Sickness behaviour: the malaise component of fatigue, 0 ~ 100. */
  sicknessBehaviour: number;
}

export interface ImmuneDrivers {
  timeMin: number;
  /** Accumulated sleep debt in minutes. */
  sleepDebtMin: number;
  /** Visceral adipose mass in kg, the tissue that secretes IL-6 around the clock. */
  visceralFatKg: number;
  /** Mechanical tissue load, 0 ~ 100, as nociceptive drive. */
  painLoad: number;
  /** Exercise intensity as a fraction of capacity, 0 ~ 1. Muscle releases IL-6 while it works. */
  exertion01: number;
  /** Plasma cortisol, nmol/L. The body's own anti-inflammatory brake. */
  cortisol: number;
  /** Acetaldehyde, µmol/L. Alcohol raises gut permeability and with it endotoxin load. */
  acetaldehyde: number;
  coreTempC: number;
}

/** IL-6 clears quickly from plasma; CRP does not. */
const IL6_TAU_MIN = 95;
const CRP_HALF_LIFE_MIN = 19 * 60;
/** Hepatic gain: the CRP a sustained IL-6 level eventually produces, mg/L per pg/mL. */
const CRP_GAIN = 1.008;
/** IL-6 below this provokes no acute-phase response. */
const CRP_THRESHOLD = 0.4;
const crpSteadyState = (il6: number) => CRP_GAIN * Math.max(0, il6 - CRP_THRESHOLD);

export function createImmuneState(sleepDebtMin: number, visceralFatKg: number): ImmuneState {
  const base = 1 + 0.26 * visceralFatKg + 0.0008 * sleepDebtMin;
  const il6 = clampNum(base, 0.6, 12);
  return {
    il6,
    // Seeded at its own steady state, so a simulated day shows CRP's real rhythm — almost
    // none — instead of a transient climb left over from an arbitrary starting value.
    crp: clampNum(crpSteadyState(il6), 0.1, 18),
    sicknessBehaviour: 0,
  };
}

export function stepImmune(st: ImmuneState, d: ImmuneDrivers, dtMin: number): void {
  const clock = ((d.timeMin + 360) % 1440) / 60;

  // ---- IL-6 ----
  // The rhythm peaks around 05:00 and troughs in the late afternoon, independently of sleep.
  const circadian = 1 + 0.45 * Math.cos(((clock - 5) / 24) * 2 * Math.PI);
  // Visceral fat is an endocrine organ: it accounts for roughly a third of basal IL-6.
  const adipose = 0.26 * d.visceralFatKg;
  // Each lost hour of sleep adds measurably to the next day's reading.
  const debt = 0.0011 * d.sleepDebtMin;
  // Working muscle releases IL-6 in proportion to how hard and how long it works.
  const myokine = 3.2 * Math.pow(clamp01(d.exertion01), 1.8);
  const mechanical = 0.013 * Math.max(0, d.painLoad - 30);
  const endotoxin = 0.045 * clampNum(d.acetaldehyde, 0, 60);
  // Cortisol is the brake; the trough in the small hours is part of why IL-6 peaks there.
  const cortisolBrake = 1 - 0.34 * clamp01((d.cortisol - 120) / 420);

  const il6Target = clampNum(
    (0.85 * circadian + adipose + debt + myokine + mechanical + endotoxin) * cortisolBrake,
    0.4,
    40,
  );
  st.il6 = approach(st.il6, il6Target, IL6_TAU_MIN, dtMin);

  // ---- CRP: hepatic acute-phase synthesis driven by IL-6, cleared with a 19 h half-life ----
  // Written as synthesis minus first-order clearance so the lag and the long tail both fall
  // out of the kinetics instead of being imposed.
  const kEl = Math.LN2 / CRP_HALF_LIFE_MIN;
  const synthesis = kEl * crpSteadyState(st.il6);
  st.crp = clampNum(st.crp + (synthesis - kEl * st.crp) * dtMin, 0.05, 60);

  // ---- Sickness behaviour ----
  // The malaise that makes an inflamed person feel unwell before anything is measurable.
  const malaise = clampNum(
    (st.il6 - 1.6) * 7 + Math.max(0, d.coreTempC - 37.3) * 28,
    0,
    100,
  );
  st.sicknessBehaviour = approach(st.sicknessBehaviour, malaise, 40, dtMin);
}

/**
 * Multiplier on peripheral insulin sensitivity. Chronic low-grade inflammation is one of the
 * mechanisms linking poor sleep and visceral adiposity to insulin resistance; the effect is
 * real but modest at the concentrations a healthy person reaches.
 */
export function insulinSensitivityFactor(il6: number): number {
  // Scaled to the band low-grade inflammation actually occupies. Healthy adults sit near
  // 1.3 pg/mL; the obese and the chronically sleep-deprived reach 3-5, where measured
  // insulin sensitivity is down by of the order of a fifth.
  return clampNum(1 - 0.2 * clamp01((il6 - 1.2) / 3.2), 0.78, 1);
}

/**
 * Multiplier on musculoskeletal recovery. Growth hormone released in slow-wave sleep speeds
 * repair; inflammation slows it. A night with no deep sleep leaves the muscle where it was.
 */
export function tissueRepairFactor(growthHormoneUgL: number, il6: number): number {
  const anabolic = 1 + 0.55 * clamp01(growthHormoneUgL / 9);
  const catabolic = 1 - 0.22 * clamp01((il6 - 1.8) / 6);
  return clampNum(anabolic * catabolic, 0.7, 1.6);
}
