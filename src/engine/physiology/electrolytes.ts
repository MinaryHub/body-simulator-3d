import { approach, clamp01, clampNum } from './body';

/**
 * Acid-base balance and the plasma electrolytes.
 *
 * Before this module the bicarbonate concentration was an algebraic function of lactate, so
 * it recovered the instant lactate was cleared. The body does not work that way. Buffering
 * is a chemical reaction and takes seconds; putting the bicarbonate back is work the kidney
 * does over hours. That asymmetry is why an athlete is still slightly acidotic an hour after
 * the lactate has gone, and why acclimatising to altitude takes days rather than minutes.
 *
 * Potassium was a function of aldosterone alone, which left out everything that actually
 * moves it minute to minute. Ninety-eight percent of the body's potassium is inside cells,
 * so what the plasma shows is mostly a question of which way it is being pumped: insulin and
 * adrenaline drive it in, acidosis and muscle contraction drive it out. The whole-body
 * balance that aldosterone governs sets the level those shifts move around.
 */

export interface ElectrolyteState {
  /** Plasma bicarbonate (mmol/L), a buffer pool that is titrated fast and restored slowly. */
  bicarbonate: number;
  /** Arterial pH, from this module's bicarbonate and the lung's PaCO2. */
  ph: number;
  /** Standard base excess (mmol/L), by the Van Slyke equation. */
  baseExcess: number;
  /** Plasma potassium (mmol/L). */
  potassium: number;
  /** Plasma chloride (mmol/L), derived so that the anion gap is self-consistent. */
  chloride: number;
  /** Ionised (free) calcium (mmol/L), the fraction that matters to nerve and muscle. */
  ionisedCalcium: number;
  /** Na - (Cl + HCO3), mmol/L: the unmeasured anions, mostly albumin plus any organic acid. */
  anionGap: number;
  /** Fast transcellular potassium shift (mmol/L): contraction, beta-2 tone and pH. */
  kFastShift: number;
  /** Slow transcellular potassium shift (mmol/L): insulin. */
  kSlowShift: number;
  /** Whole-body potassium set-point (mmol/L), moved by intake and renal loss. */
  kBaseline: number;
  /** Slowly averaged PaCO2 (mmHg) that the kidney compensates against. */
  paCo2Slow: number;
  /** Bicarbonate currently consumed by organic acid (mmol/L). */
  organicDeficit: number;
  /** The kidney's own standing adjustment to the bicarbonate set-point (mmol/L). */
  renalOffset: number;
}

export interface ElectrolyteDrivers {
  paCo2: number;
  lactate: number;
  ketones: number;
  insulin: number;
  adrenaline01: number;
  aldosterone: number;
  /** 0 ~ 1 of the reserve above rest; muscle contraction releases potassium. */
  effort01: number;
  /** Dietary potassium arriving from the gut (mmol/min). */
  potassiumAbsorptionMmolMin: number;
  sodium: number;
  /** Plasma albumin (g/dL): most of the normal anion gap is albumin's negative charge. */
  albuminGDl: number;
}

const HCO3_SETPOINT = 24.5;
const K_SETPOINT = 4.25;
/** Buffering is chemical and fast; the kidney putting bicarbonate back is slow. */
const HCO3_TAU_TITRATE_MIN = 2.5;
/**
 * Recovery from an organic acidosis is not the kidney's work. Oxidising a millimole of
 * lactate consumes the proton that came with it and hands the bicarbonate straight back, so
 * the pool refills as the lactate clears rather than over the days a renal repair would take.
 * It lags the lactate a little, which is why blood gases are still slightly base-deficient
 * an hour after a hard effort.
 */
const HCO3_TAU_ORGANIC_RECOVERY_MIN = 26;
/** The kidney adjusting its own set-point, on the other hand, is a matter of days. */
const HCO3_TAU_RENAL_MIN = 300;

/**
 * `standingPaCo2` is the PaCO2 this body has been living at, not the one it starts the first
 * minute with. A luteal-phase body has been breathing three or four mmHg down for a week and
 * its kidney has long since answered; starting it at a follicular bicarbonate would make the
 * whole simulated day a transient, the same mistake that made the inflammatory marker read
 * as a slow climb before it was seeded at its own steady state.
 */
export function createElectrolyteState(standingPaCo2 = 40): ElectrolyteState {
  const renalOffset = clampNum(0.35 * (standingPaCo2 - 40), -8, 8);
  const bicarbonate = clampNum(HCO3_SETPOINT + renalOffset, 8, 38);
  const ph = hendersonHasselbalch(bicarbonate, standingPaCo2);
  return {
    bicarbonate,
    ph,
    baseExcess: baseExcessOf(bicarbonate, ph),
    potassium: K_SETPOINT,
    chloride: 103,
    ionisedCalcium: 1.24,
    anionGap: 140 - 103 - bicarbonate,
    kFastShift: 0,
    kSlowShift: 0,
    kBaseline: K_SETPOINT,
    paCo2Slow: standingPaCo2,
    organicDeficit: 0,
    renalOffset,
  };
}

export function hendersonHasselbalch(hco3: number, paCo2: number): number {
  return clampNum(6.1 + Math.log10(hco3 / (0.03 * Math.max(8, paCo2))), 6.8, 7.8);
}

/** Van Slyke, as the standard base excess is reported by a blood gas analyser. */
function baseExcessOf(hco3: number, ph: number): number {
  return clampNum(0.9287 * (hco3 - 24.4 + 14.83 * (ph - 7.4)), -30, 30);
}

export function stepElectrolytes(st: ElectrolyteState, d: ElectrolyteDrivers, dtMin: number): void {
  // ---------- 1. The acid load the buffers have to absorb ----------
  // Lactate and the ketoacids are strong acids at body pH: each millimole that appears hands
  // over a proton, and bicarbonate is what takes it. Not one for one, because haemoglobin and
  // the plasma proteins take a share, which is why the measured fall is smaller than the rise
  // in organic anion.
  const organicAcid = Math.max(0, d.lactate - 1.0) + Math.max(0, d.ketones - 0.3);
  const titrated = organicAcid * 0.82;

  // ---------- 2. What the kidney is defending ----------
  // The kidney reads carbon dioxide over hours, not breaths, so it is the slow average that
  // it compensates against. Hyperventilate for a day at altitude and it begins dumping
  // bicarbonate to bring the pH back down; hypoventilate through a night and it holds on to
  // some. Roughly 3.5 mmol/L per 10 mmHg once the response is complete, which takes days.
  st.paCo2Slow = approach(st.paCo2Slow, d.paCo2, 360, dtMin);
  const renalCompensation = clampNum(0.35 * (st.paCo2Slow - 40), -8, 8);

  // The two ways bicarbonate moves are kept apart, because they run on different clocks and
  // mixing them was what made a forty-minute run look like a renal tubular acidosis.
  // Titration by an organic acid: fast in, and out again as the acid is burned.
  st.organicDeficit = approach(
    st.organicDeficit,
    titrated,
    titrated > st.organicDeficit ? HCO3_TAU_TITRATE_MIN : HCO3_TAU_ORGANIC_RECOVERY_MIN,
    dtMin,
  );
  // The kidney's standing offset, which is what acclimatisation to altitude actually is.
  st.renalOffset = approach(st.renalOffset, renalCompensation, HCO3_TAU_RENAL_MIN, dtMin);
  st.bicarbonate = clampNum(HCO3_SETPOINT + st.renalOffset - st.organicDeficit, 8, 38);

  st.ph = hendersonHasselbalch(st.bicarbonate, d.paCo2);
  st.baseExcess = baseExcessOf(st.bicarbonate, st.ph);

  // ---------- 3. Potassium: where it is, not how much there is ----------
  // Insulin activates the sodium-potassium pump, which is why a glucose and insulin infusion
  // is the emergency treatment for a dangerous potassium, and why the plasma value dips after
  // an ordinary meal.
  const insulinShift = -0.6 * clamp01((d.insulin - 7) / 55);
  // Beta-2 receptors do the same thing, which is why a nebulised beta agonist is the other
  // emergency treatment.
  const betaShift = -0.45 * clamp01(d.adrenaline01);
  // Acidosis pushes potassium out of cells in exchange for the protons going in. The exchange
  // is weaker for an organic acid than for a mineral one, because lactate follows the proton
  // into the cell and spares the swap, so the coefficient here is at the low end of the range.
  const phShift = clampNum((7.4 - st.ph) / 0.1, -3, 3) * 0.28;
  // A contracting muscle leaks potassium with every action potential, faster than the pump can
  // retrieve it. At maximal effort the plasma value reaches six and a half, which would be an
  // emergency at rest and is unremarkable at the end of a hard interval.
  const contractionRelease = 2.0 * Math.pow(clamp01(d.effort01), 1.25);

  const fastTarget = betaShift + phShift + contractionRelease;
  st.kFastShift = approach(st.kFastShift, fastTarget, 2.2, dtMin);
  st.kSlowShift = approach(st.kSlowShift, insulinShift, 24, dtMin);

  // Whole-body balance: what the diet brings in against what aldosterone makes the kidney
  // throw away. This is the level the shifts above move around, and it drifts over hours.
  const intakeDrive = clampNum(d.potassiumAbsorptionMmolMin * 1.1, 0, 0.6);
  const excretionDrive = (d.aldosterone - 30) * 0.007;
  st.kBaseline = clampNum(
    approach(st.kBaseline, K_SETPOINT + intakeDrive - excretionDrive, 150, dtMin),
    3.2,
    5.6,
  );

  st.potassium = clampNum(st.kBaseline + st.kFastShift + st.kSlowShift, 2.2, 8.0);

  // ---------- 4. The anion gap, and chloride from it ----------
  // Albumin carries most of the normal gap; the rest is whatever organic acid is present. A
  // low albumin narrows the gap and can hide a real acidosis, which is the usual reason a gap
  // gets corrected before anyone reads it.
  st.anionGap = clampNum(2.5 * d.albuminGDl + organicAcid, 3, 40);
  // Chloride is then whatever balances the books. This is what makes the distinction between
  // the two kinds of acidosis fall out on its own: titrate bicarbonate with lactate and the
  // gap widens while chloride sits still, but lose bicarbonate through the kidney at altitude
  // and chloride has to rise to take its place.
  st.chloride = clampNum(d.sodium - st.bicarbonate - st.anionGap, 88, 120);

  // ---------- 5. Ionised calcium ----------
  // Albumin's calcium-binding sites are also proton-binding sites, so they compete. Blow off
  // carbon dioxide and the freed-up albumin takes calcium out of solution: about 0.05 mmol/L
  // per 0.1 pH unit. That is the tingling and the carpal spasm of a panic attack, from a
  // perfectly normal total calcium.
  st.ionisedCalcium = clampNum(1.24 - (st.ph - 7.4) * 5 * 0.1, 0.85, 1.5);
}

/**
 * How far the membrane potential has drifted from normal, 0 at a textbook potassium and 1 at
 * the point where it is an emergency in either direction. Drives the ECG morphology.
 */
export function myocyteExcitability(potassium: number): number {
  return clampNum((potassium - K_SETPOINT) / 2, -1.2, 1.6);
}
