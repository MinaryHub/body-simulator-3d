/**
 * Multi-compartment gastrointestinal tract.
 *
 * The key realism upgrade over the v2 model is that the stomach no longer empties as a
 * fixed first-order volume decay. Instead the duodenum regulates **caloric delivery** at
 * roughly 2 kcal/min (Brener 1983; Hunt 1975) — which is why a 900 kcal fatty meal keeps the
 * stomach full for 4+ hours while an isovolumetric low-calorie meal clears in under an hour.
 *
 * Downstream, nutrients appear in the portal circulation through carbohydrate-, fat- and
 * protein-specific absorption kinetics, each with its own rate constant, so the glucose,
 * triglyceride and amino-acid curves separate the way they do in vivo.
 */

import { approach, clamp01, clampNum, decay } from './body';

export interface GiState {
  // --- Luminal volumes (ml) ---
  esophagusMl: number;
  stomachVolumeMl: number;
  smallBowelVolumeMl: number;
  colonVolumeMl: number;

  // --- Gastric macronutrient pools (g) ---
  stomachCarbG: number;
  stomachFatG: number;
  stomachProteinG: number;
  stomachFiberG: number;
  stomachAlcoholG: number;
  stomachSodiumMg: number;
  stomachWaterMl: number;
  stomachCaffeineMg: number;
  stomachCapsaicin: number; // 0 ~ 2 arbitrary irritant units

  // --- Small bowel pools ---
  gutCarbG: number;
  gutCarbKa: number; // weighted absorption rate constant (1/min) from glycemic index
  /** >1 = carbohydrate leaves the stomach first, <1 = vegetables/protein eaten first. */
  carbOrderBias: number;
  gutFatG: number;
  gutProteinG: number;
  gutFiberG: number;
  gutSodiumMg: number;
  gutWaterMl: number;
  gutAlcoholG: number;
  gutCaffeineMg: number;

  // --- Colon ---
  colonSolidG: number;
  colonFiberG: number;
  colonGasMl: number;
  colonWaterMl: number;

  // --- Chemistry / hormones ---
  gastricPh: number;
  acidSecretionIndex: number; // 0 ~ 100
  cck: number; // 0 ~ 100
  gastrin: number; // 0 ~ 100
  secretin: number; // 0 ~ 100
  bilePoolPct: number; // 0 ~ 100 gallbladder filling (100 = full, contracts toward 0)
  gallbladderContractionPct: number;
  gastrocolicReflex: number; // 0 ~ 1.2
  /** Intestinal-feedback brake strength 0 ~ 1.25; needs ~25 min of nutrient exposure to engage. */
  duodenalBrake: number;
  mmcPhase: number; // migrating motor complex phase 0 ~ 1 (fasting housekeeping wave)
  scfaRelative: number;
  transitFrontPct: number;

  // --- Per-minute absorption fluxes (outputs) ---
  carbAbsorptionGMin: number;
  fatAbsorptionGMin: number;
  proteinAbsorptionGMin: number;
  alcoholAbsorptionGMin: number;
  waterAbsorptionMlMin: number;
  /**
   * Fluid the gut secretes into the lumen (mL/min). It is drawn from body water and later
   * reabsorbed, so the balance only works if the withdrawal is booked as well as the return.
   */
  secretionMlMin: number;
  sodiumAbsorptionMgMin: number;
  caffeineAbsorptionMgMin: number;
  duodenalKcalPerMin: number;
}

export interface GiIngest {
  carbG: number;
  glycemicIndex: number;
  fatG: number;
  proteinG: number;
  fiberG: number;
  sodiumMg: number;
  waterMl: number;
  alcoholG: number;
  caffeineMg: number;
  spiciness: number; // 0 ~ 1
  bulkMl: number; // total swallowed volume (food matrix + water)
  /** 1.0 = normal, >1 faster eating (larger boluses, more aerophagia), <1 slower */
  eatingSpeedMod: number;
  /** 1.0 = balanced, <1 vegetables/protein first, >1 carbohydrate first */
  foodOrderMod: number;
}

export interface GiDrivers {
  sympathetic01: number; // 0 ~ 1 acute sympathetic tone
  movement01: number; // 0 ~ 1 ambulation
  upright01: number; // 1 = upright, 0 = fully reclined/slouched
  isSleeping: boolean;
  intraAbdominalPressure: number; // 0 ~ 100 (previous step, for LES competence)
  coreTempC: number;
}

export const GASTRIC_TARGET_KCAL_PER_MIN = 2.1;

/** (weight/70)^0.33 allometric scaling of gastric throughput, memoised across the run. */
let weightFactorCacheKg = -1;
let weightFactorCache = 1;
function gastricWeightFactor(bodyWeightKg: number): number {
  if (bodyWeightKg !== weightFactorCacheKg) {
    weightFactorCacheKg = bodyWeightKg;
    weightFactorCache = Math.pow(bodyWeightKg / 70, 0.33);
  }
  return weightFactorCache;
}

export function createGiState(): GiState {
  return {
    esophagusMl: 0,
    stomachVolumeMl: 35, // resting gastric secretions
    smallBowelVolumeMl: 60,
    colonVolumeMl: 190,

    stomachCarbG: 0,
    stomachFatG: 0,
    stomachProteinG: 0,
    stomachFiberG: 0,
    stomachAlcoholG: 0,
    stomachSodiumMg: 0,
    stomachWaterMl: 25,
    stomachCaffeineMg: 0,
    stomachCapsaicin: 0,

    gutCarbG: 0,
    gutCarbKa: 0.035,
    carbOrderBias: 1,
    gutFatG: 0,
    gutProteinG: 0,
    gutFiberG: 1.2,
    gutSodiumMg: 0,
    gutWaterMl: 60,
    gutAlcoholG: 0,
    gutCaffeineMg: 0,

    colonSolidG: 160,
    colonFiberG: 6,
    colonGasMl: 95,
    colonWaterMl: 120,

    gastricPh: 1.8,
    acidSecretionIndex: 12,
    cck: 6,
    gastrin: 10,
    secretin: 6,
    bilePoolPct: 88,
    gallbladderContractionPct: 10,
    gastrocolicReflex: 0,
    duodenalBrake: 0,
    mmcPhase: 0,
    scfaRelative: 18,
    transitFrontPct: 0,

    carbAbsorptionGMin: 0,
    fatAbsorptionGMin: 0,
    proteinAbsorptionGMin: 0,
    alcoholAbsorptionGMin: 0,
    waterAbsorptionMlMin: 0,
    secretionMlMin: 0,
    sodiumAbsorptionMgMin: 0,
    caffeineAbsorptionMgMin: 0,
    duodenalKcalPerMin: 0,
  };
}

/**
 * Gastric volume is *derived* from what is actually in the stomach (chyme + free fluid)
 * rather than tracked as its own running total, so secretions cannot silently accumulate
 * and the fill percentage always matches the macronutrient pools it is drawn from.
 */
function gastricVolumeMl(st: GiState): number {
  return (
    st.stomachWaterMl +
    st.stomachCarbG * 0.9 +
    st.stomachProteinG +
    st.stomachFatG * 1.1 +
    st.stomachFiberG * 1.6 +
    st.stomachAlcoholG
  );
}

/** Pushes a swallowed bolus into the oesophagus/stomach. */
export function ingest(st: GiState, inp: GiIngest): void {
  st.esophagusMl = Math.min(320, st.esophagusMl + inp.bulkMl);
  // Whatever of the swallowed volume is not accounted for by the macronutrient mass is
  // food-matrix water, so the stomach starts the meal holding exactly the bolus volume.
  const macroMl =
    inp.carbG * 0.9 + inp.proteinG + inp.fatG * 1.1 + inp.fiberG * 1.6 + inp.alcoholG;
  st.stomachWaterMl += Math.max(0, inp.bulkMl - macroMl - inp.waterMl);
  st.stomachCarbG += inp.carbG;
  st.stomachFatG += inp.fatG;
  st.stomachProteinG += inp.proteinG;
  st.stomachFiberG += inp.fiberG;
  st.stomachSodiumMg += inp.sodiumMg;
  st.stomachWaterMl += inp.waterMl;
  st.stomachAlcoholG += inp.alcoholG;
  st.stomachCaffeineMg += inp.caffeineMg;
  st.stomachCapsaicin = Math.min(2.2, st.stomachCapsaicin + inp.spiciness * 0.55);

  // Carbohydrate quality: track a volume-weighted absorption rate constant.
  if (inp.carbG > 0) {
    // High-glycaemic starch is hydrolysed and taken up by SGLT1 almost as fast as the antrum
    // can deliver it (GI 85 -> ka 0.08/min, t½ ≈ 9 min), while low-GI, viscous or resistant
    // starch dribbles across the mucosa (GI 40 -> ka 0.042/min).
    const ka = clampNum(0.008 + inp.glycemicIndex * 0.00085, 0.02, 0.095) * inp.foodOrderMod;
    const total = st.gutCarbG + st.stomachCarbG;
    st.gutCarbKa =
      total > 0 ? (st.gutCarbKa * (total - inp.carbG) + ka * inp.carbG) / total : ka;
    // Meal sequencing: starch eaten after fibre/protein is held back in the fundus and
    // leaves the stomach later, which is the mechanism behind the "veggies first" effect.
    st.carbOrderBias = clampNum(inp.foodOrderMod, 0.6, 1.3);
    // Eating vegetables and protein first means the duodenum is already sensing nutrients by
    // the time the starch arrives, so the intestinal brake is pre-engaged and the glucose
    // excursion is blunted — the mechanism behind the clinically observed "food order" effect.
    if (inp.foodOrderMod < 0.95) st.duodenalBrake = Math.max(st.duodenalBrake, 0.6);
  }

  // Fast eating -> larger bolus, more swallowed air, higher intragastric pressure
  if (inp.eatingSpeedMod > 1.02) {
    st.colonGasMl = Math.min(700, st.colonGasMl + inp.bulkMl * 0.035 * inp.eatingSpeedMod);
  }
  st.gastrocolicReflex = Math.min(1.2, st.gastrocolicReflex + (inp.bulkMl / 500) * 0.6);
}

/**
 * Advances the whole GI tract by `dtMin` minutes.
 * Returns nothing; all fluxes are written back into `st`.
 */
export function stepGi(
  st: GiState,
  d: GiDrivers,
  dtMin: number,
  stomachCapacityMl: number,
  bodyWeightKg: number,
): void {
  // ---------- 1. Oesophageal transit (primary peristalsis, ~8 s per swallow wave) ----------
  const esoFlux = st.esophagusMl * decay(0.75, dtMin);
  st.esophagusMl -= esoFlux;
  st.stomachVolumeMl = gastricVolumeMl(st);

  // ---------- 2. Gastric secretion & acid ----------
  const mealPresence = clamp01((st.stomachVolumeMl - 60) / 320);
  const proteinDrive = clamp01(st.stomachProteinG / 45);
  const gastrinTarget = clampNum(
    8 + mealPresence * 48 + proteinDrive * 38 + st.stomachCapsaicin * 14,
    5,
    100,
  );
  st.gastrin = approach(st.gastrin, gastrinTarget, 12, dtMin);

  const acidTarget = clampNum(
    10 +
      st.gastrin * 0.62 +
      st.stomachCapsaicin * 18 +
      clampNum(st.stomachAlcoholG * 1.1, 0, 22) +
      clampNum(st.stomachCaffeineMg * 0.08, 0, 18) -
      (d.isSleeping ? 4 : 0),
    5,
    100,
  );
  st.acidSecretionIndex = approach(st.acidSecretionIndex, acidTarget, 9, dtMin);

  // Gastric secretion volume: basal ~0.5 ml/min, up to ~8 ml/min when stimulated
  const secretionMl = (0.5 + (st.acidSecretionIndex / 100) * 7.5) * dtMin;
  st.stomachWaterMl += secretionMl;
  st.secretionMlMin = dtMin > 0 ? secretionMl / dtMin : 0;

  // Buffering: proteins and food raise pH toward 4-5, acid output drags it back to 1.5
  const bufferCapacity = clamp01((st.stomachProteinG * 0.9 + st.stomachVolumeMl * 0.012) / 30);
  const phTarget = clampNum(1.4 + bufferCapacity * 3.6 - (st.acidSecretionIndex / 100) * 0.9, 1.1, 6.2);
  st.gastricPh = approach(st.gastricPh, phTarget, 7, dtMin);

  // ---------- 3. Duodenal brake: caloric delivery regulation ----------
  const kcalInStomach =
    st.stomachCarbG * 4 + st.stomachProteinG * 4 + st.stomachFatG * 9 + st.stomachAlcoholG * 7;
  const caloricDensity = kcalInStomach / Math.max(1, st.stomachVolumeMl); // kcal/ml
  const fatFraction = clamp01((st.stomachFatG * 9) / Math.max(1, kcalInStomach));
  const proteinFraction = clamp01((st.stomachProteinG * 4) / Math.max(1, kcalInStomach));

  // Intestinal feedback (Lin 1989) is not instantaneous: the duodenal brake needs roughly
  // 25 minutes of nutrient exposure to reach full strength. That lag is why the first half
  // hour of a meal empties at 4-6 kcal/min and only later settles to the textbook ~2 kcal/min,
  // and it is what produces a real post-prandial glucose *spike* rather than a plateau.
  const gutKcal = st.gutCarbG * 4 + st.gutProteinG * 4 + st.gutFatG * 9 + st.gutAlcoholG * 7;
  // The brake is overwhelmingly a *fat* signal: a 500 kcal low-fat carbohydrate lunch keeps
  // emptying at 4-5 kcal/min (liquid-glucose T½ ≈ 45 min) while the same calories as fat are
  // throttled below 2 kcal/min and sit in the stomach for hours.
  // Fat is the strongest brake, protein the next, and viscous fibre slows the whole chyme
  // column mechanically — which is why a high-fibre salad sits far longer than its calories
  // suggest and produces a correspondingly flat glucose curve.
  const brakeTarget = clampNum(
    clamp01(gutKcal / 110) * (0.18 + 1.35 * fatFraction + 0.55 * proteinFraction) +
      // Fibre acts mechanically inside the stomach, so unlike the nutrient signals it does
      // not wait for chyme to reach the duodenum before it slows things down.
      0.032 * st.stomachFiberG,
    0,
    1.3,
  );
  st.duodenalBrake = approach(st.duodenalBrake, brakeTarget, 25, dtMin);

  // Antral distension accelerates, fat/CCK and sympathetic drive brake, upright helps.
  // The terminal phase speeds up again: the antral pump makes short work of a small residue.
  const distension = clamp01(st.stomachVolumeMl / (stomachCapacityMl * 0.75));
  // The last of a meal does not rush out: antral contractions weaken as the stomach
  // collapses and the residue is cleared by the migrating motor complex instead. Letting the
  // tail drain at the full regulated rate would deliver whatever the sieve held back — the
  // fat — as one late bolus, and fire the gallbladder off a small meal as hard as a feast.
  const residueTaper = 0.45 + 0.55 * clamp01(kcalInStomach / 90);
  const emptyingRateKcalMin =
    GASTRIC_TARGET_KCAL_PER_MIN *
    (1.7 + 1.35 * distension) *
    residueTaper *
    (1 - 0.62 * clampNum(st.duodenalBrake, 0, 1.3)) *
    (1 - 0.2 * fatFraction) *
    (1 - 0.3 * d.sympathetic01) *
    (1 - 0.2 * clamp01(st.stomachAlcoholG / 35)) *
    (0.9 + 0.18 * d.upright01 + 0.1 * d.movement01) *
    (d.isSleeping ? 0.72 : 1) *
    gastricWeightFactor(bodyWeightKg);

  const kcalOut = Math.min(kcalInStomach, emptyingRateKcalMin * dtMin);
  const kcalFraction = kcalInStomach > 0 ? kcalOut / kcalInStomach : 0;

  // Phase separation inside the stomach: the liquid carbohydrate phase layers over the antrum
  // and is sieved out first, while fat floats in the fundus and is the last to leave.
  // The sieving is sharper the fattier the meal: lipid is held back in the fundus while the
  // aqueous starch phase passes the pylorus, so early chyme from a fatty meal is actually
  // *enriched* in carbohydrate relative to what was swallowed.
  const CARB_PHASE = 1.32 + 0.9 * fatFraction;
  // Lipid has to be abundant enough to separate out as a layer before the fundus can hold
  // it back; an emulsified low-fat meal empties much more evenly than a fatty one.
  const FAT_PHASE = 1 - 0.45 * clamp01(fatFraction / 0.35);
  const PROTEIN_PHASE = 1;
  // Sieving reorders what leaves, it does not make calories disappear: the shares are
  // normalised against the stomach's current composition, so the carbohydrate phase goes
  // first and the fundic fat last, but once the starch is gone the remaining fat empties at
  // the full regulated caloric rate. Applying the phase weights raw instead would strand a
  // permanent fat residue in the stomach and starve the duodenal fat signal with it.
  const carbKcal = st.stomachCarbG * 4 * CARB_PHASE * st.carbOrderBias;
  const protKcal = st.stomachProteinG * 4 * PROTEIN_PHASE;
  const fatKcal = st.stomachFatG * 9 * FAT_PHASE;
  const weightedKcal = carbKcal + protKcal + fatKcal;
  const phaseShare = weightedKcal > 0 ? kcalOut / weightedKcal : 0;
  const carbOut = Math.min(st.stomachCarbG, (carbKcal * phaseShare) / 4);
  const fatOut = Math.min(st.stomachFatG, (fatKcal * phaseShare) / 9);
  const protOut = Math.min(st.stomachProteinG, (protKcal * phaseShare) / 4);
  // Ethanol is a small water-soluble molecule that rides the liquid phase out (t½ ≈ 13 min
  // fasting), which is why peak BAC lands 30-60 min after drinking and is delayed by food.
  const kAlcoholGastric = 0.055 * (1 - 0.45 * clamp01(caloricDensity / 1.5));
  const alcOutFromStomach = st.stomachAlcoholG * Math.max(kcalFraction, decay(kAlcoholGastric, dtMin));

  st.duodenalKcalPerMin =
    dtMin > 0 ? (carbOut * 4 + protOut * 4 + fatOut * 9 + alcOutFromStomach * 7) / dtMin : 0;

  st.stomachCarbG -= carbOut;
  st.stomachFatG -= fatOut;
  st.stomachProteinG -= protOut;
  st.stomachAlcoholG -= alcOutFromStomach;

  // Liquid empties on its own fast first-order law (t½ ≈ 13 min fasting), slowed in
  // proportion to how calorie-dense the chyme it is leaving with happens to be. Gastric
  // secretions leave by this same route, which is what keeps the stomach from filling up
  // with its own juice between meals.
  const waterOut = st.stomachWaterMl * decay(0.052 * (1 - 0.4 * clamp01(caloricDensity)), dtMin);
  st.stomachWaterMl = Math.max(12, st.stomachWaterMl - waterOut);

  // Fibre leaves with the solid phase (slower, it is the last to clear)
  const fiberOut = st.stomachFiberG * clamp01(0.9 * kcalFraction + decay(0.004, dtMin));
  st.stomachFiberG -= fiberOut;
  const sodiumOut = st.stomachSodiumMg * Math.max(kcalFraction, decay(0.03, dtMin));
  st.stomachSodiumMg -= sodiumOut;
  // Caffeine is partly absorbed gastrically but mostly passes through quickly
  const caffeineGastricAbsorb = st.stomachCaffeineMg * decay(0.014, dtMin);
  const caffeineOut = st.stomachCaffeineMg * decay(0.06, dtMin);
  st.stomachCaffeineMg -= caffeineGastricAbsorb + caffeineOut;

  const volOut = carbOut * 0.9 + protOut + fatOut * 1.1 + fiberOut * 1.6 + waterOut + alcOutFromStomach;

  // Gastric alcohol absorbed directly through mucosa (first-pass, ~20% of total)
  const alcoholGastricAbsorb = st.stomachAlcoholG * decay(0.024, dtMin);
  st.stomachAlcoholG -= alcoholGastricAbsorb;

  st.stomachVolumeMl = clampNum(gastricVolumeMl(st), 18, stomachCapacityMl);

  // ---------- 4. Small bowel: arrival, absorption, transit ----------
  st.gutCarbG += carbOut;
  st.gutFatG += fatOut;
  st.gutProteinG += protOut;
  st.gutFiberG += fiberOut;
  st.gutSodiumMg += sodiumOut;
  st.gutWaterMl += waterOut;
  st.gutAlcoholG += alcOutFromStomach;
  st.gutCaffeineMg += caffeineOut;
  st.smallBowelVolumeMl += volOut;

  // Duodenal CCK (fat & protein sensing) and secretin (acid sensing).
  // What the gallbladder actually responds to is the fat *dose* presented to the duodenal
  // mucosa over the course of the meal, not the instantaneous delivery rate — a dessert and
  // a pork-belly dinner trickle fat in at similar rates, they differ in how much and for how
  // long. Gallbladder ejection is then the clinical Hill dose-response: ~40% at 10 g of fat,
  // 70-80% once the load passes roughly 30 g.
  // I cells read the long-chain fatty acid load actually sitting in the small bowel, which
  // already carries both the delivery rate and the clearance: a trickle from a small low-fat
  // meal never builds a pool, while a fatty one keeps several grams in contact with the
  // mucosa for hours. The response is sigmoid, saturating well below the fat content of a
  // heavy meal, which is why gallbladder ejection fraction plateaus rather than scaling.
  // The dose-response is steep — a Hill coefficient near three — so a heavy meal drives the
  // I cells to near-maximal release while a light one barely registers.
  const fatDose3 = st.gutFatG * st.gutFatG * st.gutFatG;
  const cckTarget = clampNum(
    4 + 92 * (fatDose3 / (fatDose3 + 150)) + protOut * 6,
    3,
    100,
  );
  st.cck = approach(st.cck, cckTarget, 8, dtMin);
  const secretinTarget = clampNum(4 + (6.2 - st.gastricPh) * 11 * clamp01(kcalFraction * 40), 3, 100);
  st.secretin = approach(st.secretin, secretinTarget, 10, dtMin);

  // Gallbladder: fills between meals, contracts proportionally to CCK
  const contractionTarget = clampNum(6 + st.cck * 0.92, 4, 100);
  st.gallbladderContractionPct = approach(st.gallbladderContractionPct, contractionTarget, 6, dtMin);
  st.bilePoolPct = clampNum(
    st.bilePoolPct + dtMin * (0.35 - (st.gallbladderContractionPct / 100) * 2.6),
    8,
    100,
  );

  // Carbohydrate absorption — rate constant set by glycemic index, slowed by fat & fibre
  const fibreBrake = 1 - 0.55 * clamp01(st.gutFiberG / 16);
  const fatBrake = 1 - 0.18 * clamp01(st.gutFatG / 40);
  // SGLT1/GLUT2 transport is saturable, so uptake is Michaelis-Menten rather than first
  // order: Km is set so that a nearly empty lumen still clears at the glycaemic-index rate
  // constant, while a large load runs up against the transporter ceiling instead. Tracer
  // studies of a 75 g oral dose put the peak rate of appearance near 0.6-0.8 g/min with
  // absorption still measurable three hours on — a plain first-order pool would instead
  // dump the whole load inside an hour and leave insulin action stranded behind it.
  const SGLT1_VMAX_G_MIN = 1.6;
  const kaEffective = Math.max(1e-4, st.gutCarbKa * fibreBrake * fatBrake);
  // Only free glucose can engage the transporter, so slowly digested starch is limited by
  // amylase and brush-border hydrolysis long before SGLT1 saturates. Without this the
  // saturating term would wash the glycaemic index out of large meals entirely, since every
  // big load would simply run at the same transport ceiling.
  const digestionFactor = clampNum((kaEffective - 0.018) / 0.06, 0.42, 1);
  const vmaxG = SGLT1_VMAX_G_MIN * digestionFactor;
  const kmG = vmaxG / kaEffective;
  const carbAbsRate = (vmaxG * st.gutCarbG) / (kmG + st.gutCarbG);
  const carbAbsRaw = carbAbsRate * dtMin;
  const carbAbs = carbAbsRaw > st.gutCarbG ? st.gutCarbG : carbAbsRaw;
  st.gutCarbG -= carbAbs;

  // Micellar uptake across the brush border is reasonably quick once bile is present; what
  // makes postprandial lipaemia peak at three to four hours is chylomicron assembly and the
  // lymphatic route downstream, which the metabolic model handles separately. Conflating the
  // two leaves fat sitting in the lumen for hours and flattens the duodenal signal that
  // tells a fatty meal apart from a light one.
  const fatAbs = st.gutFatG * decay(0.016, dtMin);
  st.gutFatG -= fatAbs;

  const protAbs = st.gutProteinG * decay(0.022, dtMin);
  st.gutProteinG -= protAbs;

  const alcAbs = st.gutAlcoholG * decay(0.075, dtMin);
  st.gutAlcoholG -= alcAbs;

  const cafAbs = st.gutCaffeineMg * decay(0.055, dtMin);
  st.gutCaffeineMg -= cafAbs;

  const waterAbs = st.gutWaterMl * decay(0.05, dtMin);
  st.gutWaterMl -= waterAbs;

  const naAbs = st.gutSodiumMg * decay(0.04, dtMin);
  st.gutSodiumMg -= naAbs;

  st.carbAbsorptionGMin = dtMin > 0 ? carbAbs / dtMin : 0;
  st.fatAbsorptionGMin = dtMin > 0 ? fatAbs / dtMin : 0;
  st.proteinAbsorptionGMin = dtMin > 0 ? protAbs / dtMin : 0;
  st.alcoholAbsorptionGMin = dtMin > 0 ? (alcAbs + alcoholGastricAbsorb) / dtMin : 0;
  st.waterAbsorptionMlMin = dtMin > 0 ? waterAbs / dtMin : 0;
  st.sodiumAbsorptionMgMin = dtMin > 0 ? naAbs / dtMin : 0;
  st.caffeineAbsorptionMgMin = dtMin > 0 ? (cafAbs + caffeineGastricAbsorb) / dtMin : 0;

  // Ileal transit to colon (~3-5 h small bowel transit), accelerated by movement & fibre
  const kTransit =
    0.0062 * (1 + 0.5 * d.movement01 + 0.25 * clamp01(st.gutFiberG / 15)) * (1 - 0.3 * d.sympathetic01);
  const toColonVol = st.smallBowelVolumeMl * decay(kTransit, dtMin);
  st.smallBowelVolumeMl = Math.max(30, st.smallBowelVolumeMl - toColonVol);
  const fiberToColon = st.gutFiberG * decay(kTransit * 1.4, dtMin);
  st.gutFiberG -= fiberToColon;
  st.colonFiberG += fiberToColon;
  st.colonSolidG += toColonVol * 0.3;
  st.colonWaterMl += toColonVol * 0.7;
  st.transitFrontPct = clampNum(
    100 * (1 - st.smallBowelVolumeMl / Math.max(60, st.smallBowelVolumeMl + st.colonSolidG * 0.4)),
    0,
    100,
  );

  // ---------- 5. Colon: fermentation, water reclamation, mass movement ----------
  // Bacterial fermentation of fibre -> SCFA + gas (H2/CO2/CH4), ~20 ml gas per g fibre
  const fermented = st.colonFiberG * decay(0.0045, dtMin);
  st.colonFiberG -= fermented;
  st.colonGasMl = clampNum(
    st.colonGasMl + fermented * 20 - st.colonGasMl * decay(0.006 * (1 + d.movement01), dtMin),
    25,
    700,
  );
  st.scfaRelative = approach(st.scfaRelative, clampNum(12 + fermented * 900, 10, 100), 45, dtMin);

  // Colonic reabsorption recovers *secreted* intestinal fluid rather than new intake,
  // so it is deliberately not added to the net water gain of the body.
  st.colonWaterMl -= st.colonWaterMl * decay(0.009, dtMin);

  st.gastrocolicReflex = Math.max(0, st.gastrocolicReflex * (1 - decay(0.016, dtMin)));
  const massMovement =
    st.colonSolidG * decay(0.0012 + st.gastrocolicReflex * 0.004 + d.movement01 * 0.002, dtMin);
  st.colonSolidG = clampNum(st.colonSolidG - massMovement, 40, 620);
  st.colonVolumeMl = st.colonSolidG + st.colonWaterMl + st.colonGasMl * 0.35;

  // ---------- 6. Fasting housekeeping (MMC phase III every ~90-120 min) ----------
  if (kcalInStomach < 12 && !d.isSleeping) {
    st.mmcPhase = (st.mmcPhase + dtMin / 105) % 1;
  } else {
    st.mmcPhase = 0;
  }

  // ---------- 7. Capsaicin & irritant washout ----------
  st.stomachCapsaicin = Math.max(0, st.stomachCapsaicin * (1 - decay(0.013, dtMin)));
}

/** Lower-oesophageal-sphincter pressure (mmHg). Falls with fat, alcohol, chocolate & distension. */
export function lesPressure(st: GiState, intraAbdominalPressure: number): number {
  const fatFrac = clamp01(st.stomachFatG / 40);
  return clampNum(
    22 -
      fatFrac * 7 -
      clamp01(st.stomachAlcoholG / 25) * 6 -
      clamp01(st.stomachVolumeMl / 700) * 5 -
      (intraAbdominalPressure / 100) * 4,
    4,
    28,
  );
}

/** Antral slow-wave frequency (cycles/min) — 3 cpm is the human gastric pacemaker rate. */
export function gastricSlowWaveCpm(st: GiState, drivers: GiDrivers): number {
  const fill = clamp01(st.stomachVolumeMl / 620);
  return clampNum(
    2.95 +
      fill * 0.55 +
      st.stomachCapsaicin * 0.35 -
      drivers.sympathetic01 * 0.9 -
      clamp01(st.stomachFatG / 45) * 0.55 +
      drivers.movement01 * 0.12,
    0.6,
    4.4,
  );
}
