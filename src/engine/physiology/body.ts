/**
 * Whole-body anthropometry & organ-capacity derivation.
 *
 * Every constant here traces back to a published population equation so the digital twin
 * starts from a physically plausible body rather than arbitrary tuning numbers:
 *  - Body fat      : Deurenberg (1991)   BF% = 1.20*BMI + 0.23*age - 10.8*sex - 5.4
 *  - Total body H2O: Watson (1980)
 *  - Blood volume  : Nadler (1962)
 *  - Body surface  : Du Bois & Du Bois (1916)
 *  - Ideal weight  : Devine (1974)
 *  - Intrinsic HR  : Jose (1970)         HR_int = 118.1 - 0.57*age
 *  - Max HR        : Tanaka (2001)       HR_max = 208 - 0.7*age
 *  - BMR           : Mifflin-St Jeor (1990)
 */

import type {
  Aldh2Activity,
  BodyComposition,
  EthnicityGroup,
  FitnessLevel,
  UserProfile,
} from '../../types/simulator';

export const GRAVITY = 9.80665;
/** Specific heat of human tissue, kJ/(kg·°C). */
export const BODY_SPECIFIC_HEAT = 3.47;
/** Atmospheric pressure at sea level, mmHg. */
export const P_ATM_SEA_LEVEL = 760;
/** Saturated water vapour pressure at 37 °C, mmHg. */
export const P_H2O_BODY = 47;
/** Fraction of inspired oxygen in dry air. */
export const FIO2 = 0.2093;

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function clampNum(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Fraction of a first-order pool that leaves in `dtMin` at rate constant `rate` (1/min):
 * 1 - e^(-rate*dt). The simulator calls this tens of thousands of times per run, so small
 * exponents use the cubic Maclaurin series (error < 0.1% below x = 0.25) instead of Math.exp.
 */
export function decay(rate: number, dtMin: number): number {
  const x = rate * dtMin;
  if (x <= 0) return 0;
  if (x < 0.25) return x * (1 - x * (0.5 - x / 6));
  return 1 - Math.exp(-x);
}

/** Exponential approach helper: moves `current` toward `target` with time constant `tauMin`. */
export function approach(current: number, target: number, tauMin: number, dtMin: number): number {
  if (tauMin <= 0) return target;
  return current + (target - current) * decay(1 / tauMin, dtMin);
}

const FITNESS_META: Record<
  FitnessLevel,
  { vo2Base: number; svBoost: number; recovery: number; label: string }
> = {
  sedentary: { vo2Base: 30, svBoost: 0.9, recovery: 0.88, label: '비활동적' },
  average: { vo2Base: 38, svBoost: 1.0, recovery: 1.0, label: '보통' },
  active: { vo2Base: 46, svBoost: 1.12, recovery: 1.12, label: '활동적' },
  athlete: { vo2Base: 58, svBoost: 1.3, recovery: 1.26, label: '운동선수' },
};

export function getFitnessMeta(level: FitnessLevel | undefined) {
  return FITNESS_META[level ?? 'average'];
}

export const FITNESS_LABELS: Record<FitnessLevel, string> = {
  sedentary: FITNESS_META.sedentary.label,
  average: FITNESS_META.average.label,
  active: FITNESS_META.active.label,
  athlete: FITNESS_META.athlete.label,
};

/**
 * ALDH2 default by population. ~36-45% of East Asians carry the ALDH2*2 allele,
 * which slows acetaldehyde clearance ~10x and produces the classic alcohol flush reaction.
 */
export function defaultAldh2(ethnicity: EthnicityGroup): Aldh2Activity {
  if (ethnicity === 'east_asian') return 'intermediate';
  if (ethnicity === 'south_asian') return 'normal';
  return 'normal';
}

export const ALDH2_LABELS: Record<Aldh2Activity, string> = {
  normal: '정상 (ALDH2*1/*1)',
  intermediate: '중간 — 홍조 반응 (ALDH2*1/*2)',
  deficient: '결핍 — 강한 홍조 (ALDH2*2/*2)',
};

export function aldh2ClearanceFactor(activity: Aldh2Activity): number {
  // Relative acetaldehyde clearance capacity (1.0 = fully active enzyme). ALDH2*2 is
  // dominant-negative: a single copy leaves only ~15-20% of wild-type activity and two
  // copies almost none, which is why heterozygotes reach 15-25 µmol/L of acetaldehyde
  // after a couple of drinks where wild-type stays near 3.
  if (activity === 'deficient') return 0.05;
  if (activity === 'intermediate') return 0.16;
  return 1.0;
}

export function computeBodyComposition(profile: UserProfile): BodyComposition {
  const age = clampNum(profile.age, 18, 90);
  const weightKg = clampNum(profile.weightKg, 35, 150);
  const heightCm = clampNum(profile.heightCm, 140, 210);
  const heightM = heightCm / 100;
  const isMale = profile.sex === 'male';
  const fit = getFitnessMeta(profile.fitnessLevel);

  const bmi = weightKg / (heightM * heightM);

  // Deurenberg body-fat estimate, nudged by conditioning level.
  const bodyFatPct = clampNum(
    1.2 * bmi + 0.23 * age - 10.8 * (isMale ? 1 : 0) - 5.4 - (fit.vo2Base - 38) * 0.22,
    isMale ? 4 : 10,
    55,
  );
  const fatMassKg = (bodyFatPct / 100) * weightKg;
  // Visceral depot as a share of total fat: men store centrally, and the share climbs with
  // age in both sexes. This is the metabolically active, cytokine-secreting compartment.
  const visceralFatKg = round(
    fatMassKg * clampNum((isMale ? 0.17 : 0.09) + 0.0022 * Math.max(0, age - 25), 0.06, 0.3),
    2,
  );
  const fatFreeMassKg = weightKg - fatMassKg;
  // Skeletal muscle ≈ 49-54% of fat-free mass in adults (Janssen 2000).
  const skeletalMuscleKg = fatFreeMassKg * (isMale ? 0.53 : 0.49);

  // Devine ideal body weight
  const inchesOver5ft = Math.max(0, heightCm / 2.54 - 60);
  const idealBodyWeightKg = (isMale ? 50 : 45.5) + 2.3 * inchesOver5ft;

  // Du Bois body surface area
  const bsaM2 = 0.007184 * Math.pow(heightCm, 0.725) * Math.pow(weightKg, 0.425);

  // Watson total body water
  const totalBodyWaterL = isMale
    ? 2.447 - 0.09156 * age + 0.1074 * heightCm + 0.3362 * weightKg
    : -2.097 + 0.1069 * heightCm + 0.2466 * weightKg;
  const intracellularWaterL = totalBodyWaterL * 0.6;
  const extracellularWaterL = totalBodyWaterL * 0.4;

  // Nadler blood volume
  const bloodVolumeL = isMale
    ? 0.3669 * Math.pow(heightM, 3) + 0.03219 * weightKg + 0.6041
    : 0.3561 * Math.pow(heightM, 3) + 0.03308 * weightKg + 0.1833;
  const hematocrit = isMale ? 0.45 : 0.41;
  // "Rule of three": haemoglobin in g/dL runs at about a third of the packed-cell volume,
  // giving the 15.0 / 13.7 g/dL reference means for men and women.
  const hemoglobinGdL = round(hematocrit * 100 / 3, 1);
  const plasmaVolumeL = bloodVolumeL * (1 - hematocrit);

  // Distribution spaces for the glucose-insulin minimal model
  const glucoseSpaceDl = 1.6 * weightKg; // ~0.16 L/kg expressed in dL
  const insulinSpaceMl = 142 * weightKg; // ~0.142 L/kg

  // Segment masses (Clauser / Winter segmental tables)
  const headMassKg = 0.0668 * weightKg;
  const trunkAboveL5Kg = 0.558 * weightKg; // head + arms + trunk above L5/S1

  const hrIntrinsicBpm = 118.1 - 0.57 * age;
  const hrMaxBpm = 208 - 0.7 * age;

  // Resting stroke volume from stroke index ~41 ml/m², trained hearts eject more per beat
  const strokeVolumeRestMl = clampNum(41 * bsaM2 * fit.svBoost, 35, 125);
  // Total arterial compliance falls with age (arterial stiffening)
  const arterialComplianceMlPerMmHg = clampNum(1.85 - 0.014 * Math.max(0, age - 25), 0.72, 2.1);
  // Normotensive MAP set-point drifts up slightly with age
  const mapSetpointMmHg = clampNum(88 + 0.17 * Math.max(0, age - 30), 85, 100);

  const vo2MaxMlKgMin = clampNum(fit.vo2Base - 0.28 * Math.max(0, age - 25) - (isMale ? 0 : 6), 16, 75);
  const restingVo2MlMin = 3.5 * weightKg; // 1 MET

  const tidalVolumeRestMl = 7.0 * idealBodyWeightKg; // ~500 ml at 70 kg IBW
  const deadSpaceMl = 2.2 * idealBodyWeightKg; // anatomical dead space ~150 ml
  const vitalCapacityL = clampNum(
    (isMale ? 0.0576 * heightCm - 0.026 * age - 4.34 : 0.0443 * heightCm - 0.026 * age - 2.89),
    1.9,
    7.2,
  );

  // Hepatic glycogen ~ 4-5 g/kg liver, liver ≈ 2.5% body mass; muscle ≈ 15 g/kg muscle
  const liverGlycogenCapacityG = clampNum(weightKg * 0.025 * 1000 * 0.055, 55, 140);
  const muscleGlycogenCapacityG = clampNum(skeletalMuscleKg * 15, 180, 650);

  const gfrMlMin = clampNum(
    // CKD-EPI style age decline, scaled to the individual's BSA
    (118 - 0.72 * Math.max(0, age - 30)) * (bsaM2 / 1.73) * (isMale ? 1 : 0.94),
    45,
    165,
  );
  const bladderCapacityMl = isMale ? 520 : 480;
  const stomachCapacityMl = clampNum(900 * (weightKg / 70) ** 0.6, 600, 1400);

  const heatCapacityKjPerC = BODY_SPECIFIC_HEAT * weightKg;

  const bmrKcalDay = isMale
    ? 10 * weightKg + 6.25 * heightCm - 5 * age + 5
    : 10 * weightKg + 6.25 * heightCm - 5 * age - 161;

  return {
    bmi: round(bmi, 1),
    bodyFatPct: round(bodyFatPct, 1),
    visceralFatKg,
    fatMassKg: round(fatMassKg, 1),
    fatFreeMassKg: round(fatFreeMassKg, 1),
    skeletalMuscleKg: round(skeletalMuscleKg, 1),
    idealBodyWeightKg: round(idealBodyWeightKg, 1),
    bsaM2: round(bsaM2, 3),
    totalBodyWaterL: round(totalBodyWaterL, 2),
    intracellularWaterL: round(intracellularWaterL, 2),
    extracellularWaterL: round(extracellularWaterL, 2),
    bloodVolumeL: round(bloodVolumeL, 2),
    plasmaVolumeL: round(plasmaVolumeL, 2),
    hematocrit,
    hemoglobinGdL,
    glucoseSpaceDl: round(glucoseSpaceDl, 1),
    insulinSpaceMl: round(insulinSpaceMl, 0),
    headMassKg: round(headMassKg, 2),
    trunkAboveL5Kg: round(trunkAboveL5Kg, 1),
    hrIntrinsicBpm: round(hrIntrinsicBpm, 1),
    hrMaxBpm: round(hrMaxBpm, 0),
    strokeVolumeRestMl: round(strokeVolumeRestMl, 1),
    strokeVolumeBoost: fit.svBoost,
    arterialComplianceMlPerMmHg: round(arterialComplianceMlPerMmHg, 3),
    mapSetpointMmHg: round(mapSetpointMmHg, 1),
    vo2MaxMlKgMin: round(vo2MaxMlKgMin, 1),
    restingVo2MlMin: round(restingVo2MlMin, 0),
    tidalVolumeRestMl: round(tidalVolumeRestMl, 0),
    deadSpaceMl: round(deadSpaceMl, 0),
    vitalCapacityL: round(vitalCapacityL, 2),
    liverGlycogenCapacityG: round(liverGlycogenCapacityG, 0),
    muscleGlycogenCapacityG: round(muscleGlycogenCapacityG, 0),
    gfrMlMin: round(gfrMlMin, 0),
    bladderCapacityMl,
    stomachCapacityMl: round(stomachCapacityMl, 0),
    heatCapacityKjPerC: round(heatCapacityKjPerC, 1),
    bmrKcalDay: round(bmrKcalDay, 0),
    bmrKcalMin: round(bmrKcalDay / 1440, 4),
  };
}

export function round(v: number, digits: number): number {
  const f = Math.pow(10, digits);
  return Math.round(v * f) / f;
}

/** Barometric pressure at altitude (standard atmosphere). */
export function barometricPressure(altitudeM: number): number {
  return P_ATM_SEA_LEVEL * Math.pow(1 - 2.25577e-5 * Math.max(0, altitudeM), 5.25588);
}

/**
 * Severinghaus oxyhaemoglobin dissociation curve.
 * SpO2 (%) from arterial PO2 (mmHg).
 */
export function severinghausSpo2(paO2MmHg: number): number {
  const p = Math.max(1, paO2MmHg);
  const s = 1 / (23400 / (p * p * p + 150 * p) + 1);
  return clampNum(s * 100, 50, 100);
}
