/**
 * Exercise physiology: oxygen uptake kinetics, the lactate threshold, and what a hard
 * effort leaves behind.
 *
 * Oxygen uptake does not jump to the demand of a new workload; it rises along a roughly
 * mono-exponential path with a time constant of half a minute or so, and the shortfall over
 * that first minute is the oxygen deficit, borrowed from phosphocreatine and anaerobic
 * glycolysis and repaid afterwards as EPOC. Above the lactate threshold a slow component
 * keeps driving uptake upward even at a fixed workload, which is why a hard effort feels
 * harder the longer it lasts.
 *
 * Lactate is written as production minus clearance rather than as a curve fitted to
 * intensity. Production climbs steeply once the effort passes the threshold; clearance is
 * saturable, because the monocarboxylate transporters that shuttle it into heart, liver and
 * resting muscle can be swamped. That asymmetry is what makes the threshold a threshold:
 * below it lactate finds a steady state, above it there is none.
 *
 * Training moves the threshold rather than the peak, which is why an athlete can hold 85% of
 * maximum where an untrained person is already accumulating lactate at 60%.
 */

import { clamp01, clampNum } from './body';

export interface ExerciseState {
  /** Actual oxygen uptake, mL/kg/min — lags demand. */
  vo2MlKgMin: number;
  /** Oxygen borrowed at the onset of effort and owed back, mL/kg. */
  o2DeficitMlKg: number;
  /** Excess post-exercise oxygen consumption still outstanding, mL/kg. */
  epocMlKg: number;
  /** Blood lactate, mmol/L. */
  lactate: number;
  /** Contraction-mediated (insulin-independent) glucose transport, 0 ~ 1. */
  glut4: number;
  /** Accumulated mechanical/metabolic strain of the session, arbitrary units. */
  trainingLoad: number;
  /** Rating of perceived exertion, Borg 6 ~ 20. */
  rpe: number;
}

export interface ExerciseParams {
  vo2MaxMlKgMin: number;
  /** Fraction of VO2max at which lactate begins to accumulate. 0.6 untrained, 0.85 elite. */
  lactateThresholdFrac: number;
  /** Oxygen uptake on-kinetics time constant, seconds. Faster in the trained. */
  tauOnSec: number;
}

export interface ExerciseDrivers {
  /** Metabolic demand of the current activity in METs. */
  mets: number;
  /** Muscle glycogen remaining as a fraction of capacity, 0 ~ 1. */
  glycogen01: number;
  coreTempC: number;
  /** Dehydration as a fraction of body mass lost, 0 ~ 0.06. */
  dehydration01: number;
  isSleeping: boolean;
}

/** One MET is 3.5 mL of oxygen per kg per minute, by definition. */
export const MET_ML_KG_MIN = 3.5;

export function createExerciseState(): ExerciseState {
  return {
    vo2MlKgMin: MET_ML_KG_MIN,
    o2DeficitMlKg: 0,
    epocMlKg: 0,
    lactate: 1,
    glut4: 0,
    trainingLoad: 0,
    rpe: 6,
  };
}

export function stepExercise(
  st: ExerciseState,
  p: ExerciseParams,
  d: ExerciseDrivers,
  dtMin: number,
): void {
  const vo2Max = p.vo2MaxMlKgMin;
  const restVo2 = d.isSleeping ? MET_ML_KG_MIN * 0.95 : MET_ML_KG_MIN;

  // ---------- Demand, and the ceilings that keep it honest ----------
  let demand = Math.max(restVo2, d.mets * MET_ML_KG_MIN);

  // Running out of muscle glycogen does not just feel bad, it caps the power that can be
  // produced: this is the wall, and it arrives below 20% of stored carbohydrate.
  const glycogenCeiling = 0.55 + 0.45 * clamp01(d.glycogen01 / 0.2);
  // Heat and dehydration both cut maximal output, largely by stealing cardiac output for
  // the skin and by shrinking plasma volume.
  const heatPenalty = 1 - 0.14 * clamp01((d.coreTempC - 38.2) / 1.6);
  const dehydrationPenalty = 1 - 2.2 * clampNum(d.dehydration01, 0, 0.05);
  const ceiling = vo2Max * glycogenCeiling * heatPenalty * dehydrationPenalty;
  demand = Math.min(demand, ceiling);

  // ---------- The slow component ----------
  // Above the threshold, uptake keeps creeping up at a fixed workload as less efficient
  // fibres are recruited. It is bounded, but it is why the last minutes cost the most.
  const intensityFrac = clamp01(st.vo2MlKgMin / vo2Max);
  const aboveThreshold = Math.max(0, intensityFrac - p.lactateThresholdFrac);
  const slowComponent = aboveThreshold > 0 ? vo2Max * aboveThreshold * 0.22 : 0;
  const target = Math.min(ceiling, demand + slowComponent);

  // ---------- On/off kinetics ----------
  // Recovery is slower than onset, which is the asymmetry that produces EPOC.
  const rising = target > st.vo2MlKgMin;
  const tauSec = rising ? p.tauOnSec : p.tauOnSec * 1.5;
  const tauMin = tauSec / 60;
  const prev = st.vo2MlKgMin;
  // Solved exactly rather than stepped, because a half-minute time constant is far shorter
  // than the solver's stride through a quiet block and explicit stepping would diverge.
  st.vo2MlKgMin = clampNum(
    target + (st.vo2MlKgMin - target) * Math.exp(-dtMin / tauMin),
    restVo2 * 0.9,
    ceiling,
  );

  // ---------- Oxygen deficit and EPOC ----------
  // Whatever the muscle needed but did not get aerobically was borrowed; the debt is repaid
  // after the effort, with interest that grows with how hard it was.
  const shortfall = (target - (prev + st.vo2MlKgMin) / 2) * dtMin;
  if (shortfall > 0) {
    st.o2DeficitMlKg += shortfall;
    st.epocMlKg += shortfall * (1 + 1.6 * aboveThreshold);
  } else if (st.epocMlKg > 0) {
    // Repaid as an elevated resting uptake for minutes to hours after stopping.
    const repay = Math.min(st.epocMlKg, st.epocMlKg * 0.055 * dtMin + 0.02 * dtMin);
    st.epocMlKg -= repay;
    st.vo2MlKgMin += repay / Math.max(dtMin, 0.01) / 4;
    st.o2DeficitMlKg = Math.max(0, st.o2DeficitMlKg - repay);
  }

  // ---------- Lactate: production against saturable clearance ----------
  // Production rises steeply past the threshold; clearance saturates. Below the threshold
  // the two meet at a steady state, above it they cannot, which is the threshold's meaning.
  const workFrac = clamp01(st.vo2MlKgMin / vo2Max);
  const excess = Math.max(0, workFrac - p.lactateThresholdFrac);
  // The exponent sets how abruptly the curve turns up past the threshold. Too steep and
  // the threshold becomes a cliff that nothing reaches; this one puts a subject at 87% of
  // maximum near 5 mmol/L and a maximal effort in the 8-14 range, which is where blood
  // lactate actually lands.
  const production = 0.6 + 52 * Math.pow(excess, 1.6);
  // Clearance improves with light activity (active recovery) and is Michaelis-Menten in
  // lactate itself, with a half-saturation around 4 mmol/L.
  const clearanceVmax = 3.4 + 2.6 * clamp01((workFrac - 0.2) / 0.3);
  // Sub-stepped so a long stride cannot overshoot the balance point between a steeply
  // rising production term and a saturating clearance term.
  const nLac = Math.max(1, Math.ceil(dtMin / 1.5));
  const hLac = dtMin / nLac;
  for (let i = 0; i < nLac; i++) {
    const cl = (clearanceVmax * st.lactate) / (4 + st.lactate);
    st.lactate = clampNum(st.lactate + (production - cl) * 0.12 * hLac, 0.5, 25);
  }

  // ---------- Contraction-mediated glucose transport ----------
  // Muscle contraction recruits GLUT4 to the membrane without insulin, and the effect
  // outlasts the session by hours: the best-documented acute benefit of exercise.
  const glut4Target = clamp01((workFrac - 0.25) / 0.55);
  // Both directions solved exactly: recruitment takes a few minutes, the decay afterwards
  // about three hours.
  const glut4Tau = glut4Target > st.glut4 ? 4 : 180;
  st.glut4 = clamp01(glut4Target + (st.glut4 - glut4Target) * Math.exp(-dtMin / glut4Tau));

  // ---------- Strain and perceived effort ----------
  st.trainingLoad += Math.pow(Math.max(0, workFrac - 0.3), 2) * dtMin * 10;
  // Borg scales with heart-rate reserve in the textbook, but perceived effort tracks
  // lactate and heat better than it tracks rate alone.
  st.rpe = clampNum(
    6 + workFrac * 9 + clamp01((st.lactate - 2) / 8) * 4 + clamp01((d.coreTempC - 37.5) / 1.5) * 2,
    6,
    20,
  );
}

/**
 * Effort as a fraction of the usable reserve above resting metabolism, rather than as a
 * fraction of maximum. The distinction matters at the edges of the profile space: an
 * unfit eighty-year-old may be standing at a quarter of their maximal uptake, and a model
 * that reads that as exercise will give them the heart rate and sympathetic tone of
 * someone jogging. Standing is rest, whatever fraction of a diminished ceiling it occupies.
 */
export function effortReserve(vo2MlKgMin: number, vo2MaxMlKgMin: number): number {
  const restingVo2 = MET_ML_KG_MIN * 1.55;
  return clamp01((vo2MlKgMin - restingVo2) / Math.max(1, vo2MaxMlKgMin - restingVo2));
}

/**
 * Multiplier on whole-body glucose disposal from contraction-mediated transport. This acts
 * alongside insulin rather than through it, which is why exercise lowers glucose even when
 * insulin is low.
 */
export function exerciseGlucoseDisposal(glut4: number): number {
  return 1 + 1.9 * clamp01(glut4);
}

/**
 * Respiratory exchange ratio from relative intensity: the crossover from fat to
 * carbohydrate. At rest a fasted person burns mostly fat (RER ~0.75); at maximal effort
 * almost all of the fuel is carbohydrate (RER ~1.0).
 */
export function exerciseRer(workFrac: number, glycogen01: number): number {
  const base = 0.72 + 0.28 * clamp01((workFrac - 0.15) / 0.75);
  // Once glycogen runs low the muscle is forced back onto fat whatever the intensity.
  return clampNum(base - 0.1 * clamp01((0.25 - glycogen01) / 0.25), 0.7, 1.0);
}
