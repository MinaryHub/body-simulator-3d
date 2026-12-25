import type {
  CalibrationDefaults,
  CalibrationResult,
  CaffeineMetabolism,
  EthnicityGroup,
  UserProfile,
} from '../types/simulator';
import { computeBodyComposition, getFitnessMeta } from './physiology/body';

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export const ETHNICITY_META: Record<
  EthnicityGroup,
  { label: string; glucoseSensDefault: number; leanBias: number; note: string }
> = {
  east_asian: {
    label: '동아시아계',
    glucoseSensDefault: 1.12,
    leanBias: -0.015,
    note: '동일 BMI 대비 내장지방·식후 혈당 민감도가 소폭 높게 보고된 역학 평균',
  },
  south_asian: {
    label: '남아시아계',
    glucoseSensDefault: 1.15,
    leanBias: -0.025,
    note: '동일 BMI 대비 인슐린 저항성·식후 혈당 반응이 다소 높은 역학 평균',
  },
  european: {
    label: '유럽계',
    glucoseSensDefault: 1.0,
    leanBias: 0.0,
    note: '표준 기준군(Reference Baseline)',
  },
  african: {
    label: '아프리카계',
    glucoseSensDefault: 1.04,
    leanBias: 0.02,
    note: '제지방 비율 평균이 소폭 높은 경향을 반영한 초기 기준치',
  },
  other: {
    label: '기타 / 혼합 / 미지정',
    glucoseSensDefault: 1.0,
    leanBias: 0.0,
    note: '중립 기준군(수동 오버라이드 권장)',
  },
};

export const CAFFEINE_META: Record<
  CaffeineMetabolism,
  { label: string; baseHalfLifeHours: number; desc: string }
> = {
  fast: {
    label: '빠른 대사형 (Fast)',
    baseHalfLifeHours: 3.2,
    desc: 'CYP1A2 고활성 추정 · 반감기 약 3.2h',
  },
  normal: {
    label: '보통 대사형 (Normal)',
    baseHalfLifeHours: 5.0,
    desc: '일반 성인 평균 · 반감기 약 5.0h',
  },
  slow: {
    label: '느린 대사형 (Slow)',
    baseHalfLifeHours: 7.5,
    desc: '카페인 잔류 길음 · 반감기 약 7.5h',
  },
};

export function computeCalibrationDefaults(profile: UserProfile): CalibrationDefaults {
  const age = clamp(profile.age, 18, 90);
  const weightKg = clamp(profile.weightKg, 35, 150);
  const heightCm = clamp(profile.heightCm, 140, 210);
  const heightM = heightCm / 100;

  // Mifflin-St Jeor BMR equation
  const bmrKcal =
    profile.sex === 'male'
      ? 10 * weightKg + 6.25 * heightCm - 5 * age + 5
      : 10 * weightKg + 6.25 * heightCm - 5 * age - 161;

  const bmi = weightKg / (heightM * heightM);

  // Master plan Section 3.3: RecoveryMult_age = clamp(1 - 0.006 * (age - 25), 0.55, 1.1)
  // v3.0: conditioning level scales tissue recovery capacity on top of the age term.
  const fit = getFitnessMeta(profile.fitnessLevel);
  const recoveryMult = clamp((1 - 0.006 * (age - 25)) * fit.recovery, 0.5, 1.25);

  const eth = ETHNICITY_META[profile.ethnicityGroup] ?? ETHNICITY_META.other;
  const glucoseSensitivity = eth.glucoseSensDefault;

  // Insulin sensitivity declines gently with age and elevated BMI
  const insulinSensitivity = clamp(
    1.06 - 0.0065 * Math.max(0, age - 25) - 0.012 * Math.max(0, bmi - 23),
    0.52,
    1.15,
  );

  // Caffeine half-life based on CYP1A2 preset + mild age slowing
  const baseHalfLife = CAFFEINE_META[profile.caffeineMetabolism].baseHalfLifeHours;
  const caffeineHalfLifeHours = clamp(
    baseHalfLife * (1 + Math.max(0, age - 35) * 0.004),
    2.0,
    11.0,
  );

  // Biomechanical lever arm modifier relative to 170cm adult
  const heightMomentMult = clamp(heightCm / 170, 0.85, 1.24);

  // Distribution volume concentration factor for caffeine/hydration
  const volumeDistMult = clamp(68 / weightKg, 0.55, 1.65) * (profile.sex === 'female' ? 1.06 : 1.0);

  // Approximate lean mass ratio for visual torso proportion & metabolic reference
  const baseLean = profile.sex === 'male' ? 0.78 : 0.70;
  const leanMassRatioEst = clamp(
    baseLean + eth.leanBias - 0.008 * Math.max(0, bmi - 22) - 0.0012 * Math.max(0, age - 30),
    0.52,
    0.88,
  );

  return {
    bmrKcal: Math.round(bmrKcal),
    bmi: Math.round(bmi * 10) / 10,
    recoveryMult: Math.round(recoveryMult * 1000) / 1000,
    glucoseSensitivity: Math.round(glucoseSensitivity * 1000) / 1000,
    insulinSensitivity: Math.round(insulinSensitivity * 1000) / 1000,
    caffeineHalfLifeHours: Math.round(caffeineHalfLifeHours * 100) / 100,
    heightMomentMult: Math.round(heightMomentMult * 1000) / 1000,
    volumeDistMult: Math.round(volumeDistMult * 1000) / 1000,
    leanMassRatioEst: Math.round(leanMassRatioEst * 1000) / 1000,
  };
}

export function calibrateProfile(profile: UserProfile): CalibrationResult {
  const defaults = computeCalibrationDefaults(profile);
  const ov = profile.overrides ?? {};

  const hasGlucoseOv = typeof ov.glucoseSensitivity === 'number' && Number.isFinite(ov.glucoseSensitivity);
  const hasInsulinOv = typeof ov.insulinSensitivity === 'number' && Number.isFinite(ov.insulinSensitivity);
  const hasRecoveryOv = typeof ov.recoveryMult === 'number' && Number.isFinite(ov.recoveryMult);
  const hasCaffeineOv =
    typeof ov.caffeineHalfLifeHours === 'number' && Number.isFinite(ov.caffeineHalfLifeHours);

  return {
    ...defaults,
    body: computeBodyComposition(profile),
    glucoseSensitivity: hasGlucoseOv
      ? clamp(ov.glucoseSensitivity as number, 0.7, 1.5)
      : defaults.glucoseSensitivity,
    insulinSensitivity: hasInsulinOv
      ? clamp(ov.insulinSensitivity as number, 0.5, 1.4)
      : defaults.insulinSensitivity,
    recoveryMult: hasRecoveryOv
      ? clamp(ov.recoveryMult as number, 0.5, 1.25)
      : defaults.recoveryMult,
    caffeineHalfLifeHours: hasCaffeineOv
      ? clamp(ov.caffeineHalfLifeHours as number, 2.0, 11.0)
      : defaults.caffeineHalfLifeHours,
    defaults,
    isOverridden: {
      glucoseSensitivity: hasGlucoseOv,
      insulinSensitivity: hasInsulinOv,
      recoveryMult: hasRecoveryOv,
      caffeineHalfLifeHours: hasCaffeineOv,
    },
  };
}

// There are only 1440 possible labels and a simulation asks for the same 289 of them every
// run, so they are built once and handed out thereafter — string formatting in the emit path
// was a surprising share of the garbage a re-simulation produced.
const clockLabels: (string | undefined)[] = new Array(1440);

export function formatSimTime(minutesSince06: number): string {
  const total = (((Math.round(minutesSince06) + 360) % 1440) + 1440) % 1440;
  const cached = clockLabels[total];
  if (cached !== undefined) return cached;
  const hh = Math.floor(total / 60);
  const mm = total % 60;
  const label = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  clockLabels[total] = label;
  return label;
}
