/**
 * Substrate metabolism: glucose-insulin dynamics, hepatic fuel stores, lipids,
 * ethanol pharmacokinetics and whole-body energy turnover.
 *
 * Glucose regulation uses an explicit-flux form of Bergman's minimal model, i.e. the plasma
 * glucose derivative is the *balance of real fluxes* rather than a lumped decay:
 *
 *     dG/dt = ( EGP(I, glucagon) + Ra_gut - U_brain(G) - U_insulin(X, G) - U_renal(G) ) / V_G
 *     dX/dt = p2 * ( X_b + S_I * (I - I_b) - X )
 *     dI/dt = ISR(G, dG/dt, incretin) / V_I  -  n * I
 *
 * which is why reactive hypoglycaemia emerges on its own: remote insulin action X decays with
 * a ~36 min time constant, so when gut glucose appearance stops abruptly after a high-GI meal
 * the uptake term keeps running and drives glucose below baseline.
 *
 * Ethanol uses Widmark distribution into total body water plus Michaelis-Menten (zero-order
 * at normal concentrations) hepatic elimination, with an ALDH2-dependent acetaldehyde pool.
 */

import { approach, clamp01, clampNum } from './body';

export interface MetabolismState {
  glucose: number; // mg/dL
  insulin: number; // µU/mL
  insulinAction: number; // X, 1/min
  glucagon: number; // pg/mL
  glp1: number; // 0 ~ 100 relative incretin tone
  /** Second-phase insulin secretion rate (µU/min), which builds with a ~11 min delay. */
  isrSecondPhase: number;
  liverGlycogenG: number;
  muscleGlycogenG: number;
  ffa: number; // mmol/L
  ketones: number; // mmol/L
  lactate: number; // mmol/L
  triglyceride: number; // mg/dL
  chylomicronPoolG: number;
  aminoAcidPoolG: number;

  alcoholBodyG: number;
  acetaldehyde: number; // µmol/L
  bloodAlcoholGL: number; // g/L whole blood

  tefPoolKcal: number; // unreleased thermic effect of feeding
  tefRateKcalMin: number;
  eeKcalMin: number;
  mets: number;
  rq: number;
  carbOxPct: number;
  intakeKcal: number;
  expenditureKcal: number;

  ghrelin: number; // pg/mL
  leptin: number; // ng/mL
  hunger: number; // 0 ~ 100
  satiety: number; // 0 ~ 100
  minutesSinceMeal: number;

  // diagnostics
  egpMgMin: number;
  rdMgMin: number;
  raGutMgMin: number;
}

export interface MetabolismParams {
  weightKg: number;
  glucoseSpaceDl: number;
  insulinSpaceMl: number;
  totalBodyWaterL: number;
  fatMassKg: number;
  liverGlycogenCapacityG: number;
  muscleGlycogenCapacityG: number;
  bmrKcalMin: number;
  /** Profile-calibrated whole-body insulin sensitivity multiplier (≈0.5 - 1.4). */
  insulinSensitivity: number;
  /** Post-prandial glucose excursion multiplier from population background (≈0.9 - 1.2). */
  glucoseSensitivity: number;
  /** Beta-cell responsiveness (age & compensation adjusted). */
  betaCellFunction: number;
  /** Relative ALDH2 acetaldehyde clearance (1.0 = full activity). */
  aldh2Factor: number;
}

export interface MetabolismDrivers {
  /** Local clock, 0 ~ 24 h. */
  clockHour: number;
  /** Basal rate multiplier from circulating T3; 1 when the axis is unperturbed. */
  thyroidFactor: number;
  /** 1 outside the luteal phase; about 0.89 at its peak. */
  cycleInsulinFactor: number;
  /** 0 ~ 1 of the luteal hormonal state. */
  luteal01: number;
  carbAbsorptionGMin: number;
  fatAbsorptionGMin: number;
  proteinAbsorptionGMin: number;
  alcoholAbsorptionGMin: number;
  mets: number;
  adrenaline01: number; // 0 ~ 1
  cortisolRelative: number; // 0 ~ 1 (0.5 = typical daytime)
  isSleeping: boolean;
  gastricFill01: number;
  cck: number; // 0 ~ 100
  coreTempC: number;
  /** Multiplier on insulin sensitivity from systemic inflammation; 1.0 = uninflamed. */
  inflammation01: number;
  /** Multiplier on glucose disposal from contraction-mediated GLUT4; 1.0 = at rest. */
  contractionUptake: number;
  /** Blood lactate from the exercise module, mmol/L — a gluconeogenic substrate. */
  lactate: number;
  /** Oxygen uptake as a fraction of this subject's maximum, 0 ~ 1. */
  workFrac: number;
  /** Muscle glycogen remaining as a fraction of capacity, 0 ~ 1. */
  muscleGlycogen01: number;
}

// --- Reference physiology constants -------------------------------------------------
const GLUCOSE_BASE = 90; // mg/dL
const INSULIN_BASE = 9; // µU/mL
const SG_BRAIN_MG_KG_MIN = 1.0; // insulin-independent (CNS + RBC) uptake
const EGP0_MG_KG_MIN = 2.0; // basal endogenous glucose production
const P2 = 0.025; // 1/min, remote insulin action turnover (τ ≈ 36 min)
const SI_REF = 5.0e-4;
const INSULIN_CLEARANCE = 0.16; // 1/min
const RENAL_THRESHOLD = 180; // mg/dL
const CARB_BIOAVAILABILITY = 0.92;

export function createMetabolismState(p: MetabolismParams): MetabolismState {
  const xb = basalInsulinAction(p);
  return {
    glucose: GLUCOSE_BASE,
    insulin: INSULIN_BASE,
    insulinAction: xb,
    glucagon: 80,
    glp1: 8,
    isrSecondPhase: 0,
    liverGlycogenG: p.liverGlycogenCapacityG * 0.62,
    muscleGlycogenG: p.muscleGlycogenCapacityG * 0.72,
    ffa: 0.52,
    ketones: 0.12,
    lactate: 1.0,
    triglyceride: 95,
    chylomicronPoolG: 0,
    aminoAcidPoolG: 0,

    alcoholBodyG: 0,
    acetaldehyde: 0.4,
    bloodAlcoholGL: 0,

    tefPoolKcal: 0,
    tefRateKcalMin: 0,
    eeKcalMin: p.bmrKcalMin,
    mets: 1,
    rq: 0.82,
    carbOxPct: 42,
    intakeKcal: 0,
    expenditureKcal: 0,

    ghrelin: 780,
    leptin: clampNum(0.52 * p.fatMassKg, 1, 48),
    hunger: 45,
    satiety: 20,
    minutesSinceMeal: 240,

    egpMgMin: EGP0_MG_KG_MIN * p.weightKg,
    rdMgMin: 0,
    raGutMgMin: 0,
  };
}

function basalInsulinAction(p: MetabolismParams): number {
  const egp0 = EGP0_MG_KG_MIN * p.weightKg;
  const brain = SG_BRAIN_MG_KG_MIN * p.weightKg;
  return Math.max(0.002, (egp0 - brain) / (GLUCOSE_BASE * p.glucoseSpaceDl));
}

export function stepMetabolism(
  st: MetabolismState,
  p: MetabolismParams,
  d: MetabolismDrivers,
  dtMin: number,
): void {
  const xb = basalInsulinAction(p);

  // ---------- 1. Gut glucose appearance, net of first-pass hepatic extraction ----------
  // Portal blood reaches the liver before the systemic circulation, and the liver takes up
  // roughly a quarter to a third of an oral glucose load on the way past, storing it as
  // glycogen (Cherrington 1999; Moore 2012). Ignoring that step makes every simulated meal
  // look like an intravenous infusion, with far too high a plateau and no late undershoot.
  const raPortal = d.carbAbsorptionGMin * 1000 * CARB_BIOAVAILABILITY * p.glucoseSensitivity;
  // Hepatic uptake is insulin-dependent but saturable, so the *fraction* extracted falls as
  // the portal load grows: a very large starch load spills past the liver into the systemic
  // circulation, which is precisely why big high-GI meals spike so much harder per gram.
  const firstPassFraction =
    (0.16 + 0.22 * clamp01((st.insulin - INSULIN_BASE) / 70)) *
    (1 - 0.3 * clamp01(raPortal / 900));
  const hepaticFirstPassMgMin = raPortal * firstPassFraction;
  const raGut = raPortal - hepaticFirstPassMgMin; // mg/min reaching the systemic pool
  st.raGutMgMin = raGut;

  // ---------- 2. Incretin (GLP-1 / GIP) from nutrient delivery ----------
  const nutrientFlux = d.carbAbsorptionGMin + d.fatAbsorptionGMin * 0.8 + d.proteinAbsorptionGMin * 0.6;
  st.glp1 = approach(st.glp1, clampNum(6 + nutrientFlux * 140, 5, 100), 12, dtMin);

  // ---------- 3. Alpha cell: glucagon ----------
  const hypoDrive = clampNum((92 - st.glucose) / 22, 0, 1.6);
  const glucagonTarget = clampNum(
    78 +
      hypoDrive * 70 +
      d.proteinAbsorptionGMin * 55 +
      d.adrenaline01 * 28 -
      clampNum((st.insulin - INSULIN_BASE) / 45, 0, 1) * 26 -
      clampNum((st.glucose - GLUCOSE_BASE) / 60, 0, 1) * 18,
    38,
    200,
  );
  st.glucagon = approach(st.glucagon, glucagonTarget, 9, dtMin);
  const glucagon01 = clamp01((st.glucagon - 70) / 90);

  // ---------- 4. Hepatic glucose production ----------
  const insulinSuppression = 1 - 0.74 * clamp01((st.insulin - INSULIN_BASE) / 48);
  const glycogenAvailability = clamp01(st.liverGlycogenG / (p.liverGlycogenCapacityG * 0.35));
  const egp =
    EGP0_MG_KG_MIN *
    p.weightKg *
    Math.max(0.18, insulinSuppression) *
    (1 +
      // Glucagon is the dominant counter-regulatory signal: a full alpha-cell response
      // roughly triples hepatic output within minutes, and below ~65 mg/dL the
      // sympathoadrenal limb piles on top of it. Without that gain a model that gets its
      // insulin response right will happily simulate reactive hypoglycaemia after a plain
      // glucose load, which a healthy liver simply does not allow.
      1.15 * glucagon01 +
      1.1 * clamp01((72 - st.glucose) / 18) +
      0.25 * d.adrenaline01 +
      0.18 * (d.cortisolRelative - 0.5) +
      // Hepatic output tracks working-muscle demand almost exactly at moderate intensity,
      // which is why plasma glucose stays flat during a walk instead of collapsing.
      0.62 * clamp01((d.mets - 1.4) / 3.5)) *
    // Hepatic glycogen carries the first half-day of a fast; after that gluconeogenesis from
    // glycerol, lactate and amino acids takes over, which is why fasting glucose settles
    // around 80 mg/dL for days rather than sliding steadily downwards.
    (0.45 + 0.4 * glycogenAvailability + 0.34 * clamp01((st.ffa - 0.5) / 0.9));
  st.egpMgMin = egp;

  // ---------- 5. Peripheral uptake ----------
  const brainUptake = SG_BRAIN_MG_KG_MIN * p.weightKg * clampNum(st.glucose / GLUCOSE_BASE, 0.55, 1.35);
  // Exercise opens insulin-independent GLUT4 translocation
  // Most of the carbohydrate burned during moderate activity comes from intramuscular
  // glycogen, not plasma: arterial glucose uptake rises only modestly (~+150 mg/min).
  const exerciseUptake = Math.max(0, d.mets - 1.4) * 11 * p.weightKg * 0.012;
  // Contraction-mediated transport multiplies insulin's own effect and persists for hours
  // after the session, which is why a morning run flattens an evening meal's curve.
  const insulinUptake = st.insulinAction * st.glucose * p.glucoseSpaceDl * d.contractionUptake;
  const renalLoss = st.glucose > RENAL_THRESHOLD ? (st.glucose - RENAL_THRESHOLD) * 1.1 : 0;
  const rd = brainUptake + exerciseUptake + insulinUptake + renalLoss;
  st.rdMgMin = rd;

  const dG = (egp + raGut - rd) / p.glucoseSpaceDl; // mg/dL/min
  const prevGlucose = st.glucose;
  st.glucose = clampNum(st.glucose + dG * dtMin, 42, 420);
  const dGdt = dtMin > 0 ? (st.glucose - prevGlucose) / dtMin : 0;

  // ---------- 6. Beta cell: insulin secretion (static + dynamic + incretin amplification) ----------
  const incretinGain = 1 + 0.75 * clamp01(st.glp1 / 100);
  const basalIsr = INSULIN_CLEARANCE * INSULIN_BASE * p.insulinSpaceMl;
  // Beta cells secrete in two phases. The first is the immediate burst of docked granules,
  // proportional to how fast glucose is *rising*; the second is newly recruited granules and
  // builds over about ten minutes. Collapsing the two into one instantaneous term is what
  // makes a naive minimal model clamp the post-prandial peak far too early and too low.
  const staticTarget = 1420 * Math.max(0, st.glucose - 95) * p.betaCellFunction * incretinGain;
  st.isrSecondPhase = approach(st.isrSecondPhase, staticTarget, 11, dtMin);
  const staticIsr = st.isrSecondPhase;
  const dynamicIsr = 26000 * Math.max(0, dGdt) * p.betaCellFunction * incretinGain;
  // Co-ingested protein is a potent insulin secretagogue in its own right (leucine, arginine),
  // which is most of why adding protein to a starchy meal flattens the glucose excursion.
  const aminoIsr = 22000 * d.proteinAbsorptionGMin;
  const sympSuppression = 1 - 0.3 * d.adrenaline01; // alpha-2 inhibition of insulin release
  const isr = (basalIsr + staticIsr + dynamicIsr + aminoIsr) * sympSuppression;

  const dI = isr / p.insulinSpaceMl - INSULIN_CLEARANCE * st.insulin;
  st.insulin = clampNum(st.insulin + dI * dtMin, 1.2, 320);

  // ---------- 7. Remote insulin action ----------
  // Insulin sensitivity is not a constant of the subject. Cortisol is a direct insulin
  // antagonist at the muscle and fat cell, and low-grade inflammation interferes with the
  // same signalling pathway. Together they are the route by which a short night, whose
  // mark is a raised evening cortisol, shows up as a worse glucose curve the next day.
  // Graded across the diurnal range rather than switched on at a threshold, so the morning
  // cortisol peak also reproduces the dawn phenomenon: insulin works least well at the hour
  // the body is preparing to get up.
  const cortisolResistance = 1 - 0.32 * clamp01((d.cortisolRelative - 0.2) / 0.55);
  const si =
    SI_REF *
    p.insulinSensitivity *
    (1 - 0.18 * d.adrenaline01) *
    d.inflammation01 *
    cortisolResistance *
    // The luteal phase costs about a tenth of insulin sensitivity: enough to show in a
    // glucose tolerance test, and enough to matter to anyone managing diabetes.
    d.cycleInsulinFactor;
  const xTarget = Math.max(0, xb + si * (st.insulin - INSULIN_BASE));
  st.insulinAction = st.insulinAction + P2 * (xTarget - st.insulinAction) * dtMin;
  if (st.insulinAction < 0) st.insulinAction = 0;

  // ---------- 8. Glycogen turnover ----------
  const glycogenesisG =
    (clampNum((st.insulin - INSULIN_BASE) / 60, 0, 1) * clampNum((st.glucose - 95) / 55, 0, 1) * 0.22) *
    dtMin;
  const hepaticGlycogenolysisG = (egp * 0.6 * dtMin) / 1000;
  const firstPassStorageG = (hepaticFirstPassMgMin * dtMin) / 1000;
  st.liverGlycogenG = clampNum(
    st.liverGlycogenG + glycogenesisG + firstPassStorageG - hepaticGlycogenolysisG,
    2,
    p.liverGlycogenCapacityG,
  );
  const muscleUptakeG = (insulinUptake * 0.45 * dtMin) / 1000;
  // Carbohydrate burned follows from the energy actually spent and the fuel mix, at about
  // 4.1 kcal per gram. The share drawn from the muscle's own glycogen rather than from
  // plasma rises steeply with intensity: at rest the muscle mostly eats circulating
  // glucose, near maximum it is living off its own store.
  // Expenditure and fuel mix are this step's inputs from the previous step's close, a one
  // minute lag against a store of several hundred grams.
  const carbOxGMin = (st.eeKcalMin * st.carbOxPct) / 100 / 4.1;
  const muscleShare = 0.15 + 0.7 * clamp01((d.mets - 1.5) / 6);
  const muscleUseG = carbOxGMin * muscleShare * dtMin;
  st.muscleGlycogenG = clampNum(
    st.muscleGlycogenG + muscleUptakeG - muscleUseG,
    10,
    p.muscleGlycogenCapacityG,
  );

  // ---------- 9. Lipolysis, ketones, lactate, triglycerides ----------
  const ffaTarget = clampNum(
    0.62 * (1 - 0.78 * clamp01((st.insulin - INSULIN_BASE) / 32)) +
      Math.max(0, d.mets - 1.5) * 0.12 +
      d.adrenaline01 * 0.3 +
      clampNum((240 - st.minutesSinceMeal) < 0 ? (st.minutesSinceMeal - 240) / 900 : 0, 0, 0.55),
    0.07,
    1.9,
  );
  st.ffa = approach(st.ffa, ffaTarget, 16, dtMin);

  const ketoTarget = clampNum(
    (st.ffa - 0.68) * 1.05 * (1 - clamp01(st.liverGlycogenG / (p.liverGlycogenCapacityG * 0.55))),
    0.03,
    4,
  );
  st.ketones = approach(st.ketones, ketoTarget, 65, dtMin);

  // Lactate during effort is integrated in the exercise module, where production and
  // saturable clearance are explicit. What is added here is the part that has nothing to do
  // with exercise: ethanol raising the NADH/NAD+ ratio, and adrenaline driving glycolysis.
  st.lactate = clampNum(
    d.lactate + clamp01(st.alcoholBodyG / 30) * 0.9 + d.adrenaline01 * 0.5,
    0.5,
    25,
  );

  st.chylomicronPoolG += d.fatAbsorptionGMin * dtMin;
  const chyloClear = st.chylomicronPoolG * (1 - Math.exp(-0.011 * dtMin)) * (0.7 + 0.5 * clamp01(st.insulin / 40));
  st.chylomicronPoolG -= chyloClear;
  st.triglyceride = clampNum(
    82 + st.chylomicronPoolG * 3.4 + clamp01(st.alcoholBodyG / 25) * 26,
    55,
    420,
  );

  st.aminoAcidPoolG += d.proteinAbsorptionGMin * dtMin;
  st.aminoAcidPoolG -= st.aminoAcidPoolG * (1 - Math.exp(-0.016 * dtMin));

  // ---------- 10. Ethanol: Widmark distribution + Michaelis-Menten elimination ----------
  st.alcoholBodyG += d.alcoholAbsorptionGMin * dtMin;
  if (st.alcoholBodyG > 0) {
    // 0.15 g/L/h whole-body elimination, scaled by the subject's water space
    const vdL = p.totalBodyWaterL / 0.806;
    const vmaxGMin = (0.15 * vdL) / 60;
    const kmG = 0.09 * vdL; // BAC ~0.009 g/dL half-saturation
    const elim = Math.min(
      st.alcoholBodyG,
      ((vmaxGMin * st.alcoholBodyG) / (kmG + st.alcoholBodyG)) * dtMin,
    );
    st.alcoholBodyG -= elim;

    // Acetaldehyde: produced stoichiometrically, cleared by ALDH2. Clearance is fast —
    // a few minutes even in a poor metaboliser — so this relaxes towards its steady state
    // rather than taking an explicit Euler step, which would ring on a long stride.
    const acetProduction = (elim / dtMin) * 46; // µmol/L-equivalent scaling
    const acetTauMin = 1 / (2.2 * p.aldh2Factor);
    st.acetaldehyde = clampNum(
      approach(st.acetaldehyde, acetProduction * acetTauMin, acetTauMin, dtMin),
      0.2,
      120,
    );
  } else {
    st.acetaldehyde = Math.max(0.2, st.acetaldehyde * Math.exp(-0.25 * p.aldh2Factor * dtMin));
  }
  st.bloodAlcoholGL = (0.806 * st.alcoholBodyG) / Math.max(5, p.totalBodyWaterL);

  // ---------- 11. Energy expenditure, thermic effect & fuel mix ----------
  const absorbedKcal =
    (d.carbAbsorptionGMin * 4 + d.proteinAbsorptionGMin * 4 + d.fatAbsorptionGMin * 9 + d.alcoholAbsorptionGMin * 7) *
    dtMin;
  st.intakeKcal += absorbedKcal;
  // Macronutrient-specific thermic effect (protein 25%, carb 8%, fat 2%, ethanol 15%)
  const tefAdd =
    (d.carbAbsorptionGMin * 4 * 0.08 +
      d.proteinAbsorptionGMin * 4 * 0.25 +
      d.fatAbsorptionGMin * 9 * 0.02 +
      d.alcoholAbsorptionGMin * 7 * 0.15) *
    dtMin;
  st.tefPoolKcal += tefAdd;
  const tefRelease = st.tefPoolKcal * (1 - Math.exp(-dtMin / 85));
  st.tefPoolKcal -= tefRelease;
  st.tefRateKcalMin = dtMin > 0 ? tefRelease / dtMin : 0;

  st.mets = d.mets;
  const tempQ10 = Math.pow(1.1, (d.coreTempC - 37) / 1); // ~10% per °C (Q10 effect)
  // Progesterone is thermogenic in its own right: resting metabolic rate runs some three to
  // nine percent higher through the luteal phase. Without it the raised hypothalamic
  // set-point has nothing to work with -- cutaneous vasoconstriction is already at its floor
  // at rest, so there is no further heat to save, and the waking temperature rises by half
  // what it should. The extra heat is what carries the rest of the way.
  const lutealThermogenesis = 1 + 0.045 * d.luteal01;
  // Basal rate is a regulated variable, not a constant from a formula. The thyroid factor
  // is what makes a fasted body burn less than a fed one of the same size, which is the
  // metabolic adaptation anyone who has dieted has run into.
  st.eeKcalMin =
    p.bmrKcalMin * d.mets * tempQ10 * lutealThermogenesis * d.thyroidFactor + st.tefRateKcalMin;
  st.expenditureKcal += st.eeKcalMin * dtMin;

  // At rest the fuel mix is set by substrate availability: insulin and glucose push toward
  // carbohydrate, free fatty acids toward fat.
  const restingCarbFrac =
    0.22 +
    0.5 * clamp01((st.insulin - INSULIN_BASE) / 45) +
    0.22 * clamp01((st.glucose - 90) / 60) -
    0.25 * clamp01((st.ffa - 0.5) / 0.9);
  // Under effort availability stops mattering and *relative* intensity takes over. This is
  // the crossover concept: the fraction of maximum, not the absolute workload, decides the
  // mix, which is why an easy jog for an athlete and a hard one for a beginner burn
  // differently at the same speed. Near maximum almost all of the fuel is carbohydrate.
  const exerciseCarbFrac = 0.25 + 0.68 * clamp01((d.workFrac - 0.2) / 0.65);
  // Once the muscle's own store runs down it is forced back onto fat whatever the
  // intensity, and the pace falls with it.
  const glycogenLimit = 1 - 0.3 * clamp01((0.25 - d.muscleGlycogen01) / 0.25);
  const carbFrac = clampNum(
    Math.max(restingCarbFrac, exerciseCarbFrac) * glycogenLimit,
    0.1,
    0.95,
  );
  st.carbOxPct = carbFrac * 100;
  // Ethanol oxidation (RQ 0.667) pulls the exchange ratio down while BAC is present
  const alcoholShare = clamp01(st.alcoholBodyG / 40) * 0.35;
  st.rq = clampNum(
    (0.707 + 0.293 * carbFrac) * (1 - alcoholShare) + 0.667 * alcoholShare,
    0.66,
    1.02,
  );

  // ---------- 12. Appetite hormones ----------
  if (d.carbAbsorptionGMin + d.fatAbsorptionGMin + d.proteinAbsorptionGMin > 0.02 || d.gastricFill01 > 0.25) {
    st.minutesSinceMeal = 0;
  } else {
    st.minutesSinceMeal += dtMin;
  }
  const ghrelinTarget = clampNum(
    1250 * (1 - d.gastricFill01) * clamp01(st.minutesSinceMeal / 180) + 290,
    240,
    1500,
  );
  st.ghrelin = approach(st.ghrelin, ghrelinTarget, 22, dtMin);
  // Leptin reports energy flowing through the fat cell, not how much fat is sitting in it.
  // Its secretion needs glucose to be taken up and metabolised there, which is insulin's
  // doing, so a day without eating halves it while the fat it comes from has barely changed.
  // That fall is the starvation signal the hypothalamus acts on. Modelled as a fat-mass
  // readout, as it was, leptin could not tell a fed body from a fasted one, and the thyroid
  // axis downstream of it had nothing to respond to.
  const adipocyteFlux = 0.35 + 0.65 * clamp01((st.insulin - 4) / 26);
  // Leptin also runs a pronounced daily rhythm, peaking around midnight. It is part of why
  // hunger is lowest in the small hours and why a night shift disorders appetite.
  const leptinClock = 1 + 0.22 * Math.cos(((d.clockHour - 0.5) / 24) * Math.PI * 2);
  st.leptin = approach(
    st.leptin,
    clampNum(0.52 * p.fatMassKg * adipocyteFlux * leptinClock, 0.5, 60),
    180,
    dtMin,
  );
  const satietyTarget = clampNum(
    d.gastricFill01 * 62 + st.glp1 * 0.3 + d.cck * 0.25 + clamp01(st.leptin / 25) * 12,
    0,
    100,
  );
  st.satiety = approach(st.satiety, satietyTarget, 6, dtMin);
  st.hunger = clampNum(
    clamp01((st.ghrelin - 300) / 950) * 86 +
      clampNum((88 - st.glucose) / 20, 0, 1) * 22 -
      st.satiety * 0.75,
    0,
    100,
  );
}

/** Hours until blood alcohol returns below the 0.01% detection floor. */
export function hoursToSober(bacGL: number): number {
  if (bacGL <= 0.1) return 0;
  return Math.round(((bacGL - 0.1) / 0.15) * 10) / 10;
}

export { GLUCOSE_BASE as GLUCOSE_REFERENCE, INSULIN_BASE as INSULIN_REFERENCE };
