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
    subtitle: '공복 커피 · 고탄수 점심 식곤증 · 장시간 데스크',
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
        label: '고탄수 정제식 점심',
        timeMin: 375, // 12:15
        durationMin: 30,
        mealGlycemicLoad: 80,
        mealProteinFat: 0.16,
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
        label: '일반 가정식 저녁',
        timeMin: 810, // 19:30
        durationMin: 35,
        mealGlycemicLoad: 58,
        mealProteinFat: 0.48,
      },
    ],
  },
  {
    id: 'overtime_burnout',
    name: '고강도 야근 · 번아웃',
    subtitle: '수면 부족 · 공복 고카페인 · 심한 거북목 · 야식',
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
        label: '면류 급식 점심',
        timeMin: 390, // 12:30
        durationMin: 20,
        mealGlycemicLoad: 88,
        mealProteinFat: 0.12,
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
        label: '야근 분식 야식',
        timeMin: 900, // 21:00
        durationMin: 30,
        mealGlycemicLoad: 82,
        mealProteinFat: 0.2,
      },
    ],
  },
  {
    id: 'optimal_routine',
    name: '최적 밸런스 루틴',
    subtitle: '균형 식사 · 50분 간격 스트레칭 · 적정 카페인',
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
        label: '단백질 균형 아침',
        timeMin: 90, // 07:30
        durationMin: 25,
        mealGlycemicLoad: 36,
        mealProteinFat: 0.72,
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
        label: '저GL·고단백 점심',
        timeMin: 390, // 12:30
        durationMin: 35,
        mealGlycemicLoad: 38,
        mealProteinFat: 0.8,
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
        label: '가벼운 저녁 식사',
        timeMin: 780, // 19:00
        durationMin: 30,
        mealGlycemicLoad: 34,
        mealProteinFat: 0.72,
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
