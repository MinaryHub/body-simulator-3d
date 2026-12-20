import type { ScenarioConfig, TimelineEvent, UserProfile } from '../types/simulator';

export const DEFAULT_USER_PROFILE: UserProfile = {
  age: 32,
  sex: 'male',
  ethnicityGroup: 'east_asian',
  weightKg: 71,
  heightCm: 175,
  caffeineMetabolism: 'normal',
  overrides: {},
};

function createStretchingSchedule(
  idPrefix: string,
  startMin: number,
  endMin: number,
  intervalMin: number,
  pulse: number,
): TimelineEvent[] {
  const events: TimelineEvent[] = [];
  let idx = 1;
  for (let t = startMin; t <= endMin; t += intervalMin) {
    events.push({
      id: `${idPrefix}-${idx++}`,
      type: 'movement',
      label: '목·어깨 스트레칭',
      timeMin: t,
      durationMin: 15,
      movementPulse: pulse,
    });
  }
  return events;
}

export const SCENARIO_PRESETS: ScenarioConfig[] = [
  {
    id: 'office_standard',
    name: '직장인 기본 루틴',
    subtitle: '공복 커피 · 매운 라면 점심 · 장시간 데스크',
    sleepQualityPrev: 0.65,
    events: [
      {
        id: 'off-caf-1',
        type: 'caffeine',
        label: '출근 아메리카노',
        timeMin: 120, // 08:00
        durationMin: 15,
        caffeineMg: 160,
      },
      {
        id: 'off-water-1',
        type: 'water',
        label: '오전 물 1컵',
        timeMin: 150, // 08:30
        durationMin: 15,
        waterMl: 250,
      },
      {
        id: 'off-pos-1',
        type: 'posture',
        label: '오전 데스크 집중',
        timeMin: 180, // 09:00
        durationMin: 180, // ~12:00
        neckAngleDeg: 28,
        slouchFactor: 0.45,
      },
      {
        id: 'off-str-1',
        type: 'stress',
        label: '오전 회의·업무 긴장',
        timeMin: 210, // 09:30
        durationMin: 120,
        stressLevel: 0.48,
      },
      {
        id: 'off-meal-lunch',
        type: 'meal',
        label: '매운 라면 + 밥',
        timeMin: 375, // 12:15
        durationMin: 30,
        foodPresetId: 'ramen_spicy',
        mealGlycemicLoad: 84,
        mealProteinFat: 0.24,
        mealVolumeG: 650,
        mealFatRatio: 0.45,
        mealProteinG: 16,
        mealFiberG: 2,
        mealSodiumMg: 1950,
        mealSpiciness: 0.8,
        mealAlcoholG: 0,
      },
      {
        id: 'off-pos-2',
        type: 'posture',
        label: '오후 모니터 업무',
        timeMin: 435, // 13:15
        durationMin: 300, // ~18:15
        neckAngleDeg: 32,
        slouchFactor: 0.56,
      },
      {
        id: 'off-caf-2',
        type: 'caffeine',
        label: '오후 아이스 라떼',
        timeMin: 540, // 15:00
        durationMin: 15,
        caffeineMg: 140,
      },
      {
        id: 'off-water-2',
        type: 'water',
        label: '오후 수분 보충',
        timeMin: 600, // 16:00
        durationMin: 15,
        waterMl: 300,
      },
      {
        id: 'off-meal-dinner',
        type: 'meal',
        label: '균형 한식 비빔밥',
        timeMin: 810, // 19:30
        durationMin: 35,
        foodPresetId: 'korean_bibimbap',
        mealGlycemicLoad: 54,
        mealProteinFat: 0.48,
        mealVolumeG: 550,
        mealFatRatio: 0.34,
        mealProteinG: 24,
        mealFiberG: 10,
        mealSodiumMg: 980,
        mealSpiciness: 0.35,
        mealAlcoholG: 0,
      },
    ],
  },
  {
    id: 'overtime_burnout',
    name: '고강도 야근 · 번아웃',
    subtitle: '수면 부족 · 공복 고카페인 · 매운 떡볶이 · 삼겹살/소주 야식',
    sleepQualityPrev: 0.35,
    events: [
      {
        id: 'ot-caf-1',
        type: 'caffeine',
        label: '공복 고카페인 샷추가',
        timeMin: 90, // 07:30
        durationMin: 15,
        caffeineMg: 320,
      },
      {
        id: 'ot-pos-1',
        type: 'posture',
        label: '오전 집중 거북목',
        timeMin: 150, // 08:30
        durationMin: 210,
        neckAngleDeg: 40,
        slouchFactor: 0.72,
      },
      {
        id: 'ot-str-1',
        type: 'stress',
        label: '긴급 마감 압박',
        timeMin: 180, // 09:00
        durationMin: 540, // ~18:00
        stressLevel: 0.82,
      },
      {
        id: 'ot-meal-1',
        type: 'meal',
        label: '매운 떡볶이 · 튀김',
        timeMin: 375, // 12:15
        durationMin: 25,
        foodPresetId: 'spicy_tteokbokki',
        mealGlycemicLoad: 86,
        mealProteinFat: 0.32,
        mealVolumeG: 580,
        mealFatRatio: 0.56,
        mealProteinG: 14,
        mealFiberG: 2.5,
        mealSodiumMg: 1620,
        mealSpiciness: 0.9,
        mealAlcoholG: 0,
      },
      {
        id: 'ot-caf-2',
        type: 'caffeine',
        label: '에너지 드링크',
        timeMin: 540, // 15:00
        durationMin: 15,
        caffeineMg: 240,
      },
      {
        id: 'ot-pos-2',
        type: 'posture',
        label: '오후·야근 구부정한 자세',
        timeMin: 420, // 13:00
        durationMin: 510, // ~21:30
        neckAngleDeg: 45,
        slouchFactor: 0.82,
      },
      {
        id: 'ot-meal-late',
        type: 'meal',
        label: '삼겹살 + 소주 3잔',
        timeMin: 900, // 21:00
        durationMin: 40,
        foodPresetId: 'samgyeopsal_soju',
        mealGlycemicLoad: 22,
        mealProteinFat: 0.88,
        mealVolumeG: 620,
        mealFatRatio: 0.88,
        mealProteinG: 46,
        mealFiberG: 3,
        mealSodiumMg: 1150,
        mealSpiciness: 0.15,
        mealAlcoholG: 28,
      },
    ],
  },
  {
    id: 'optimal_routine',
    name: '최적 밸런스 루틴',
    subtitle: '고섬유 식단 · 50분 간격 스트레칭 · 충분한 수분',
    sleepQualityPrev: 0.9,
    events: [
      {
        id: 'opt-water-1',
        type: 'water',
        label: '기상 직후 물 400ml',
        timeMin: 60, // 07:00
        durationMin: 15,
        waterMl: 400,
      },
      {
        id: 'opt-meal-1',
        type: 'meal',
        label: '미온수 + 요거트·과일',
        timeMin: 90, // 07:30
        durationMin: 25,
        foodPresetId: 'warm_water_probiotic',
        mealGlycemicLoad: 24,
        mealProteinFat: 0.35,
        mealVolumeG: 360,
        mealFatRatio: 0.12,
        mealProteinG: 11,
        mealFiberG: 6,
        mealSodiumMg: 90,
        mealSpiciness: 0,
        mealAlcoholG: 0,
      },
      {
        id: 'opt-pos-1',
        type: 'posture',
        label: '바른 인체공학 자세',
        timeMin: 180, // 09:00
        durationMin: 180,
        neckAngleDeg: 11,
        slouchFactor: 0.16,
      },
      {
        id: 'opt-caf-1',
        type: 'caffeine',
        label: '식후 적정 커피',
        timeMin: 210, // 09:30
        durationMin: 15,
        caffeineMg: 100,
      },
      ...createStretchingSchedule('opt-mv-am', 230, 330, 50, 0.85),
      {
        id: 'opt-water-2',
        type: 'water',
        label: '오전 수분 보충',
        timeMin: 270, // 10:30
        durationMin: 15,
        waterMl: 450,
      },
      {
        id: 'opt-meal-2',
        type: 'meal',
        label: '닭가슴살 현미 샐러드',
        timeMin: 375, // 12:15
        durationMin: 30,
        foodPresetId: 'salad_chicken',
        mealGlycemicLoad: 32,
        mealProteinFat: 0.78,
        mealVolumeG: 450,
        mealFatRatio: 0.22,
        mealProteinG: 42,
        mealFiberG: 14,
        mealSodiumMg: 420,
        mealSpiciness: 0,
        mealAlcoholG: 0,
      },
      {
        id: 'opt-walk-lunch',
        type: 'movement',
        label: '식후 가벼운 산책',
        timeMin: 430, // 13:10
        durationMin: 25,
        movementPulse: 0.92,
      },
      {
        id: 'opt-pos-2',
        type: 'posture',
        label: '오후 바른 착석',
        timeMin: 480, // 14:00
        durationMin: 240,
        neckAngleDeg: 12,
        slouchFactor: 0.18,
      },
      ...createStretchingSchedule('opt-mv-pm', 530, 680, 50, 0.85),
      {
        id: 'opt-water-3',
        type: 'water',
        label: '오후 수분 보충',
        timeMin: 570, // 15:30
        durationMin: 15,
        waterMl: 500,
      },
      {
        id: 'opt-meal-3',
        type: 'meal',
        label: '균형 한식 비빔밥',
        timeMin: 780, // 19:00
        durationMin: 30,
        foodPresetId: 'korean_bibimbap',
        mealGlycemicLoad: 54,
        mealProteinFat: 0.48,
        mealVolumeG: 550,
        mealFatRatio: 0.34,
        mealProteinG: 24,
        mealFiberG: 10,
        mealSodiumMg: 980,
        mealSpiciness: 0.35,
        mealAlcoholG: 0,
      },
    ],
  },
];

export function cloneScenario(scenario: ScenarioConfig): ScenarioConfig {
  return {
    ...scenario,
    events: scenario.events.map((ev) => ({ ...ev })),
  };
}
