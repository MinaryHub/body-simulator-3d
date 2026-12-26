import { approach, clamp01, clampNum } from './body';

/**
 * The cerebral circulation.
 *
 * The brain had a perfusion index that read mean arterial pressure and nothing else, which
 * leaves out the term that actually governs it. Cerebral blood flow is set first by carbon
 * dioxide: the vessels dilate to it more sensitively than to anything else in the blood, by
 * some three to four percent per mmHg. That is why hyperventilating makes a person dizzy
 * while their blood pressure and their oxygen saturation are both perfectly normal, and it
 * is why the brain was the obvious thing to build next once the engine knew its own PaCO2.
 *
 * The same sensitivity explains something that looks paradoxical at altitude. Hypoxia dilates
 * the cerebral vessels and the hypocapnia of the hyperventilation that answers it constricts
 * them, and the two very nearly cancel: a climber at 4500 m has an ordinary cerebral blood
 * flow arrived at by two large opposing errors. Neither term alone would predict that.
 */

export interface CerebralState {
  /** Cerebral blood flow (mL per 100 g of brain per minute); about 50 at rest. */
  flowMlMin100g: number;
  /** Mean arterial pressure at the head, once the column of blood is accounted for (mmHg). */
  perfusionPressure: number;
  /** The fall in systolic pressure this body would show on standing up now (mmHg). */
  orthostaticDropMmHg: number;
  /** 0 ~ 1: how close the flow is to the point where vision greys out. */
  presyncope01: number;
  /** 0 ~ 100, kept for the existing readouts: 100 is fully protected autoregulation. */
  perfusionIndex: number;
  /** How much of the autoregulating range is left below the current pressure (mmHg). */
  autoregulationReserveMmHg: number;
}

export interface CerebralDrivers {
  map: number;
  paCo2: number;
  paO2: number;
  /** 0 ~ 1 of upright posture: lying, sitting, standing. */
  upright01: number;
  /** Plasma volume as a fraction of this body's own baseline. */
  volumeRatio: number;
  /** 0 ~ 1 sympathetic tone; alpha-1 tone shifts the autoregulating range upward. */
  sympathetic01: number;
  /** 0 ~ 1 vagal tone, which is most of the reflex's speed. */
  vagal01: number;
  /**
   * Splanchnic flow as its share of cardiac output: about a fifth at rest, better than a
   * third while a meal is being absorbed.
   */
  splanchnicFlowPct: number;
  alcohol01: number;
  age: number;
  isSleeping: boolean;
  /** 0 ~ 1 of REM; the brain's own metabolism runs at waking rates or above in it. */
  rem01: number;
  /** 0 ~ 1 slow-wave activity; cortical metabolism and flow fall together in deep sleep. */
  slowWave01: number;
}

const FLOW_REST = 50;
/** Below this perfusion pressure the plateau gives out and flow follows pressure. */
const AUTOREG_LOWER = 60;
const AUTOREG_UPPER = 150;

export function createCerebralState(): CerebralState {
  return {
    flowMlMin100g: FLOW_REST,
    perfusionPressure: 88,
    orthostaticDropMmHg: 6,
    presyncope01: 0,
    perfusionIndex: 100,
    autoregulationReserveMmHg: 28,
  };
}

/**
 * The reactivity of the cerebral vessels to carbon dioxide. Close to exponential through the
 * ordinary range at roughly 3.5% per mmHg, and saturating at both ends, because the vessels
 * run out of both dilation and constriction.
 */
export function co2Reactivity(paCo2: number): number {
  return clampNum(Math.exp(0.035 * (paCo2 - 40)), 0.42, 2.0);
}

/**
 * Hypoxic vasodilation. Flat until arterial oxygen falls into the fifties, then steep: the
 * brain protects its own supply long before anything else in the body is given up.
 */
export function hypoxicVasodilation(paO2: number): number {
  return 1 + 1.35 * Math.pow(clamp01((58 - paO2) / 34), 1.4);
}

export function stepCerebral(st: CerebralState, d: CerebralDrivers, dtMin: number): void {
  // ---------- 1. Pressure at the head ----------
  // Standing puts the brain some 30 cm above the heart, and that column of blood costs about
  // 22 mmHg before anything else happens. The reflex is what makes up the difference.
  const hydrostatic = d.upright01 * 22;

  // What standing would actually cost this body, which is a different question from what the
  // column weighs. Blood pools in the legs on standing and venous return falls; how much
  // pressure is lost depends on how much volume there is to lose, how briskly the reflex
  // answers, and whether the splanchnic bed is already holding a meal.
  const volumeDeficit = Math.max(0, 1 - d.volumeRatio);
  const reflexGain = clampNum(0.55 + 0.45 * d.vagal01 + 0.3 * d.sympathetic01, 0.4, 1.3);
  // The reflex slows with age, which is most of why orthostatic symptoms are an old person's
  // complaint. Alcohol blunts it as well, and dilates the veins it is trying to squeeze.
  const ageing = 1 + 0.022 * Math.max(0, d.age - 45);
  // A large meal holds blood in the gut for an hour or two afterwards, and what is pooled
  // there on standing does not come back. Postprandial hypotension is a real and
  // under-recognised cause of falls in the old.
  const splanchnicPooling = clampNum((d.splanchnicFlowPct - 21) / 18, 0, 1);
  const dropTarget = clampNum(
    (5 + volumeDeficit * 95 + splanchnicPooling * 11 + d.alcohol01 * 11) * ageing / reflexGain,
    0,
    55,
  );
  st.orthostaticDropMmHg = approach(st.orthostaticDropMmHg, dropTarget, 3, dtMin);

  // The standing penalty is only paid while actually upright.
  st.perfusionPressure = clampNum(
    d.map - hydrostatic * 0.45 - d.upright01 * st.orthostaticDropMmHg * 0.38,
    25,
    190,
  );

  // ---------- 2. Autoregulation ----------
  // Over a wide plateau the vessels adjust their own calibre to hold flow constant; outside
  // it they cannot, and flow simply follows pressure. Sympathetic tone shifts the whole range
  // upward, which protects the brain from a hypertensive surge and costs it at the low end.
  const lower = AUTOREG_LOWER + d.sympathetic01 * 12 + Math.max(0, d.age - 50) * 0.22;
  const upper = AUTOREG_UPPER + d.sympathetic01 * 15;
  let autoFactor = 1;
  if (st.perfusionPressure < lower) autoFactor = st.perfusionPressure / lower;
  else if (st.perfusionPressure > upper) autoFactor = 1 + (st.perfusionPressure - upper) * 0.006;
  st.autoregulationReserveMmHg = clampNum(st.perfusionPressure - lower, -60, 90);

  // ---------- 3. The blood gases, which matter more than the pressure does ----------
  const co2Factor = co2Reactivity(d.paCo2);
  const o2Factor = hypoxicVasodilation(d.paO2);

  // ---------- 4. Neurovascular coupling ----------
  // Flow follows the brain's own metabolism. Deep sleep runs the cortex down and takes flow
  // with it; REM runs it at waking rates or above, which is part of why a dream feels like
  // being awake and why strokes cluster in the early morning.
  const activity = d.isSleeping ? 1 - 0.25 * clamp01(d.slowWave01) + 0.18 * clamp01(d.rem01) : 1;

  const target = FLOW_REST * autoFactor * co2Factor * o2Factor * activity;
  // The vessels take a few seconds to change calibre, not minutes, so at this solver's step
  // the flow is essentially at its target; the small lag keeps it from stepping.
  st.flowMlMin100g = clampNum(approach(st.flowMlMin100g, target, 0.6, dtMin), 8, 130);

  // ---------- 5. What it feels like ----------
  // Standing is a transient as much as a state. For the first seconds of it the whole drop
  // is unopposed, and it is that nadir rather than the settled value that greys the vision
  // out; by the time the reflex has answered, the person is upright and feels fine. The
  // solver's minute-long steps cannot resolve a ten-second dip, so it is computed alongside
  // rather than integrated: this is the answer to "what would standing up cost right now".
  const nadirPressure = st.perfusionPressure - d.upright01 * st.orthostaticDropMmHg * 0.62;
  const nadirAuto = nadirPressure < lower ? nadirPressure / lower : 1;
  const nadirFlow = FLOW_REST * nadirAuto * co2Factor * o2Factor * activity;

  // Symptoms begin as flow falls through the mid thirties and consciousness goes in the low
  // twenties. This is the greying vision of standing up too fast, and the light-headedness
  // of over-breathing, which arrives with a normal blood pressure and a normal saturation.
  st.presyncope01 = clamp01((34 - Math.min(st.flowMlMin100g, nadirFlow)) / 13);
  st.perfusionIndex = clampNum(100 - Math.abs(st.flowMlMin100g - FLOW_REST) * 1.65, 20, 100);
}
