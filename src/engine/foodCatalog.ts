import type { FoodPresetId, TimelineEvent } from '../types/simulator';

export interface FoodPreset {
  id: FoodPresetId;
  name: string;
  tag: string;
  summary: string;
  accentHex: string;
  mealGlycemicLoad: number;
  mealProteinFat: number;
  mealVolumeG: number;
  mealFatRatio: number;
  mealProteinG: number;
  mealFiberG: number;
  mealSodiumMg: number;
  mealSpiciness: number;
  mealAlcoholG: number;
  /** v3.0 absolute macros — drive caloric gastric emptying and portal glucose appearance. */
  mealCarbG: number;
  mealGlycemicIndex: number;
  mealFatG: number;
  mealWaterMl: number;
  mealKcal: number;
  pairedWaterMl?: number;
  pairedCaffeineMg?: number;
}

export const FOOD_PRESETS: FoodPreset[] = [
  {
    id: 'ramen_spicy',
    name: '매운 라면 + 밥',
    tag: '고나트륨 · 매움',
    summary: '위산·연동 급가속, 신장 여과 및 복부 팽만 상승',
    accentHex: '#d94832',
    mealGlycemicLoad: 84,
    mealProteinFat: 0.24,
    mealVolumeG: 650,
    mealFatRatio: 0.45,
    mealProteinG: 16,
    mealFiberG: 2,
    mealSodiumMg: 1950,
    mealSpiciness: 0.8,
    mealAlcoholG: 0,
    mealCarbG: 124,
    mealGlycemicIndex: 70,
    mealFatG: 21,
    mealWaterMl: 380,
    mealKcal: 750,
  },
  {
    id: 'samgyeopsal_soju',
    name: '삼겹살 + 소주 3잔',
    tag: '고지방 · 알코올',
    summary: '위 배출 장기 지연, 담낭 강한 수축, 간 해독 부하 집중',
    accentHex: '#b45309',
    mealGlycemicLoad: 22,
    mealProteinFat: 0.88,
    mealVolumeG: 620,
    mealFatRatio: 0.88,
    mealProteinG: 46,
    mealFiberG: 3,
    mealSodiumMg: 1150,
    mealSpiciness: 0.15,
    mealAlcoholG: 28,
    mealCarbG: 22,
    mealGlycemicIndex: 62,
    mealFatG: 58,
    mealWaterMl: 320,
    mealKcal: 980,
  },
  {
    id: 'salad_chicken',
    name: '닭가슴살 현미 샐러드',
    tag: '고섬유 · 고단백',
    summary: '혈당 변동 완화, 안정적 위 배출 및 대장 연동 촉진',
    accentHex: '#1a7f64',
    mealGlycemicLoad: 32,
    mealProteinFat: 0.78,
    mealVolumeG: 450,
    mealFatRatio: 0.22,
    mealProteinG: 42,
    mealFiberG: 14,
    mealSodiumMg: 420,
    mealSpiciness: 0,
    mealAlcoholG: 0,
    mealCarbG: 46,
    mealGlycemicIndex: 50,
    mealFatG: 11,
    mealWaterMl: 285,
    mealKcal: 451,
  },
  {
    id: 'dessert_boba',
    name: '달콤한 디저트 · 버블티',
    tag: '초고GL · 당 급등',
    summary: '췌장 인슐린 급분비 후 90~140분 반응성 식곤증 유발',
    accentHex: '#be185d',
    mealGlycemicLoad: 92,
    mealProteinFat: 0.14,
    mealVolumeG: 380,
    mealFatRatio: 0.28,
    mealProteinG: 5,
    mealFiberG: 1,
    mealSodiumMg: 180,
    mealSpiciness: 0,
    mealAlcoholG: 0,
    mealCarbG: 92,
    mealGlycemicIndex: 85,
    mealFatG: 12,
    mealWaterMl: 255,
    mealKcal: 496,
  },
  {
    id: 'korean_bibimbap',
    name: '균형 한식 비빔밥',
    tag: '균형 · 식이섬유',
    summary: '적정 소화 속도와 고른 내장 혈류·대장 활동 유지',
    accentHex: '#0f6e8c',
    mealGlycemicLoad: 54,
    mealProteinFat: 0.48,
    mealVolumeG: 550,
    mealFatRatio: 0.34,
    mealProteinG: 24,
    mealFiberG: 10,
    mealSodiumMg: 980,
    mealSpiciness: 0.35,
    mealAlcoholG: 0,
    mealCarbG: 88,
    mealGlycemicIndex: 62,
    mealFatG: 18,
    mealWaterMl: 300,
    mealKcal: 610,
  },
  {
    id: 'spicy_tteokbokki',
    name: '매운 떡볶이 · 튀김',
    tag: '고GL · 고지방 · 매움',
    summary: '위 점막 자극과 담낭·췌장 동시 부담, 강한 팽만감',
    accentHex: '#c2410c',
    mealGlycemicLoad: 86,
    mealProteinFat: 0.32,
    mealVolumeG: 580,
    mealFatRatio: 0.56,
    mealProteinG: 14,
    mealFiberG: 2.5,
    mealSodiumMg: 1620,
    mealSpiciness: 0.9,
    mealAlcoholG: 0,
    mealCarbG: 118,
    mealGlycemicIndex: 78,
    mealFatG: 28,
    mealWaterMl: 230,
    mealKcal: 780,
  },
  {
    id: 'warm_water_probiotic',
    name: '미온수 + 요거트·과일',
    tag: '수분 · 위결장 반사',
    summary: '위 부담 없이 위결장 반사 및 대장 연동 부드럽게 자극',
    accentHex: '#0284c7',
    mealGlycemicLoad: 24,
    mealProteinFat: 0.35,
    mealVolumeG: 360,
    mealFatRatio: 0.12,
    mealProteinG: 11,
    mealFiberG: 6,
    mealSodiumMg: 90,
    mealSpiciness: 0,
    mealAlcoholG: 0,
    mealCarbG: 32,
    mealGlycemicIndex: 42,
    mealFatG: 4,
    mealWaterMl: 300,
    mealKcal: 208,
    pairedWaterMl: 400,
  },
];

export const FOOD_PRESET_MAP: Record<FoodPresetId, FoodPreset> = FOOD_PRESETS.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<FoodPresetId, FoodPreset>,
);

export function getFoodPreset(id?: FoodPresetId): FoodPreset | undefined {
  return id ? FOOD_PRESET_MAP[id] : undefined;
}

export function createMealEventFromFood(
  presetId: FoodPresetId,
  timeMin: number,
  idOverride?: string,
): TimelineEvent {
  const preset = FOOD_PRESET_MAP[presetId];
  return {
    id: idOverride ?? `meal-${presetId}-${Date.now()}`,
    type: 'meal',
    label: preset.name,
    timeMin,
    durationMin: preset.mealVolumeG >= 550 ? 30 : 20,
    foodPresetId: preset.id,
    mealGlycemicLoad: preset.mealGlycemicLoad,
    mealProteinFat: preset.mealProteinFat,
    mealVolumeG: preset.mealVolumeG,
    mealFatRatio: preset.mealFatRatio,
    mealProteinG: preset.mealProteinG,
    mealFiberG: preset.mealFiberG,
    mealSodiumMg: preset.mealSodiumMg,
    mealSpiciness: preset.mealSpiciness,
    mealAlcoholG: preset.mealAlcoholG,
    mealCarbG: preset.mealCarbG,
    mealGlycemicIndex: preset.mealGlycemicIndex,
    mealFatG: preset.mealFatG,
    mealWaterMl: preset.mealWaterMl,
  };
}

export function getFoodPatchFromPreset(presetId: FoodPresetId): Partial<TimelineEvent> {
  const preset = FOOD_PRESET_MAP[presetId];
  return {
    label: preset.name,
    foodPresetId: preset.id,
    mealGlycemicLoad: preset.mealGlycemicLoad,
    mealProteinFat: preset.mealProteinFat,
    mealVolumeG: preset.mealVolumeG,
    mealFatRatio: preset.mealFatRatio,
    mealProteinG: preset.mealProteinG,
    mealFiberG: preset.mealFiberG,
    mealSodiumMg: preset.mealSodiumMg,
    mealSpiciness: preset.mealSpiciness,
    mealAlcoholG: preset.mealAlcoholG,
    mealCarbG: preset.mealCarbG,
    mealGlycemicIndex: preset.mealGlycemicIndex,
    mealFatG: preset.mealFatG,
    mealWaterMl: preset.mealWaterMl,
  };
}

export interface ResolvedMealMacros {
  carbG: number;
  glycemicIndex: number;
  fatG: number;
  proteinG: number;
  fiberG: number;
  sodiumMg: number;
  alcoholG: number;
  spiciness: number;
  waterMl: number;
  bulkMl: number;
  kcal: number;
}

/**
 * Resolves a meal event into absolute macronutrients.
 *
 * Events authored before v3.0 only carry a glycemic *load* plus a protein/fat index, so the
 * missing quantities are reconstructed: the glycemic index is estimated from fibre, fat and
 * protein content (all three flatten the curve), and available carbohydrate follows from the
 * definition GL = GI x carbohydrate / 100.
 */
export function resolveMealMacros(ev: TimelineEvent): ResolvedMealMacros {
  const gl = clamp(ev.mealGlycemicLoad ?? 0, 0, 120);
  const pf = clamp(ev.mealProteinFat ?? 0.35, 0, 1);
  const volumeG = clamp(ev.mealVolumeG ?? 480, 60, 1200);
  const fatRatio = clamp(ev.mealFatRatio ?? pf * 0.7, 0, 1);
  const fiberG = clamp(ev.mealFiberG ?? 4, 0, 30);
  const proteinG = clamp(ev.mealProteinG ?? Math.round(pf * 40), 0, 90);

  const glycemicIndex = clamp(
    ev.mealGlycemicIndex ?? 72 - fiberG * 1.1 - fatRatio * 22 - pf * 10,
    35,
    95,
  );
  const carbG = clamp(ev.mealCarbG ?? (gl * 100) / glycemicIndex, 0, 240);
  const fatG = clamp(ev.mealFatG ?? volumeG * fatRatio * 0.16, 0, 110);
  const waterMl = clamp(ev.mealWaterMl ?? volumeG * 0.55, 0, 900);
  const alcoholG = clamp(ev.mealAlcoholG ?? 0, 0, 80);

  return {
    carbG,
    glycemicIndex,
    fatG,
    proteinG,
    fiberG,
    sodiumMg: clamp(ev.mealSodiumMg ?? 750, 0, 3000),
    alcoholG,
    spiciness: clamp(ev.mealSpiciness ?? 0, 0, 1),
    waterMl,
    bulkMl: volumeG,
    kcal: carbG * 4 + proteinG * 4 + fatG * 9 + alcoholG * 7,
  };
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}
