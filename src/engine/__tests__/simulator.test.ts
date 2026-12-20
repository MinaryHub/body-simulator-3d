import { describe, expect, it } from 'vitest';
import { calibrateProfile } from '../calibrator';
import { DEFAULT_USER_PROFILE } from '../presets';
import { GLUCOSE_BASELINE, runSimulation, STEP_MINUTES } from '../simulator';
import type { ScenarioConfig, UserProfile } from '../../types/simulator';

describe('Bio-State Simulator Engine QA (Master Plan Section 5)', () => {
  it('1. Fasting high caffeine triggers sympathetic/cortisol spike and hyper-arousal focus drop', () => {
    const fastingHighCaf: ScenarioConfig = {
      id: 'fast-caf',
      name: 'Fasting High Caffeine',
      subtitle: '',
      sleepQualityPrev: 0.7,
      events: [
        {
          id: 'caf-1',
          type: 'caffeine',
          label: 'High Caffeine',
          timeMin: 120,
          durationMin: 15,
          caffeineMg: 320,
        },
        {
          id: 'str-1',
          type: 'stress',
          label: 'Work stress',
          timeMin: 120,
          durationMin: 180,
          stressLevel: 0.55,
        },
      ],
    };

    const fedModerateCaf: ScenarioConfig = {
      id: 'fed-caf',
      name: 'Fed Moderate Caffeine',
      subtitle: '',
      sleepQualityPrev: 0.7,
      events: [
        {
          id: 'meal-1',
          type: 'meal',
          label: 'Balanced breakfast',
          timeMin: 90,
          durationMin: 20,
          mealGlycemicLoad: 38,
          mealProteinFat: 0.7,
        },
        {
          id: 'caf-1',
          type: 'caffeine',
          label: 'Moderate Caffeine',
          timeMin: 120,
          durationMin: 15,
          caffeineMg: 100,
        },
        {
          id: 'str-1',
          type: 'stress',
          label: 'Work stress',
          timeMin: 120,
          durationMin: 180,
          stressLevel: 0.55,
        },
      ],
    };

    const resFast = runSimulation(DEFAULT_USER_PROFILE, fastingHighCaf);
    const resFed = runSimulation(DEFAULT_USER_PROFILE, fedModerateCaf);

    const windowStart = Math.floor(150 / STEP_MINUTES);
    const windowEnd = Math.floor(240 / STEP_MINUTES);
    const fastWindow = resFast.steps.slice(windowStart, windowEnd + 1);
    const fedWindow = resFed.steps.slice(windowStart, windowEnd + 1);

    const maxFastSymp = Math.max(...fastWindow.map((s) => s.sympathetic));
    const maxFedSymp = Math.max(...fedWindow.map((s) => s.sympathetic));
    const maxFastCort = Math.max(...fastWindow.map((s) => s.cortisol));
    const maxFedCort = Math.max(...fedWindow.map((s) => s.cortisol));
    const avgFastFocus = fastWindow.reduce((a, b) => a + b.focusScore, 0) / fastWindow.length;
    const avgFedFocus = fedWindow.reduce((a, b) => a + b.focusScore, 0) / fedWindow.length;

    expect(maxFastSymp).toBeGreaterThan(maxFedSymp + 15);
    expect(maxFastCort).toBeGreaterThan(maxFedCort + 8);
    expect(maxFastSymp).toBeGreaterThan(80);
    // Past Yerkes-Dodson optimal arousal (55), hyper-arousal lowers focus
    expect(avgFastFocus).toBeLessThan(avgFedFocus);
  });

  it('2. High-GL low-protein meal causes reactive hypoglycemia & posture collapse in 90-150min window', () => {
    const scenario: ScenarioConfig = {
      id: 'high-gl',
      name: 'High GL Lunch',
      subtitle: '',
      sleepQualityPrev: 0.75,
      events: [
        {
          id: 'meal-gl',
          type: 'meal',
          label: 'Refined Carb Lunch',
          timeMin: 360,
          durationMin: 15,
          mealGlycemicLoad: 85,
          mealProteinFat: 0.1,
        },
        {
          id: 'desk-1',
          type: 'posture',
          label: 'Desk work',
          timeMin: 390,
          durationMin: 180,
          neckAngleDeg: 24,
          slouchFactor: 0.35,
        },
      ],
    };

    const res = runSimulation(DEFAULT_USER_PROFILE, scenario);
    const dipStart = Math.floor((360 + 90) / STEP_MINUTES);
    const dipEnd = Math.floor((360 + 150) / STEP_MINUTES);
    const dipWindow = res.steps.slice(dipStart, dipEnd + 1);

    const minWindowGlucose = Math.min(...dipWindow.map((s) => s.glucoseMgDl));
    const maxCollapseDeg = Math.max(...dipWindow.map((s) => s.postureCollapseDeg));

    expect(res.summary.peakGlucoseMgDl).toBeGreaterThan(135);
    expect(minWindowGlucose).toBeLessThan(GLUCOSE_BASELINE);
    expect(maxCollapseDeg).toBeGreaterThan(3);
  });

  it('3. Age 60 vs Age 25 shows slower recovery multiplier and delayed glucose clearance', () => {
    const profile25: UserProfile = { ...DEFAULT_USER_PROFILE, age: 25 };
    const profile60: UserProfile = { ...DEFAULT_USER_PROFILE, age: 60 };

    const cal25 = calibrateProfile(profile25);
    const cal60 = calibrateProfile(profile60);

    expect(cal60.recoveryMult).toBeLessThan(cal25.recoveryMult);
    expect(cal60.insulinSensitivity).toBeLessThan(cal25.insulinSensitivity);

    const scenario: ScenarioConfig = {
      id: 'age-cmp',
      name: 'Age Compare',
      subtitle: '',
      sleepQualityPrev: 0.7,
      events: [
        {
          id: 'meal-1',
          type: 'meal',
          label: 'Carb Meal',
          timeMin: 240,
          durationMin: 20,
          mealGlycemicLoad: 70,
          mealProteinFat: 0.25,
        },
        {
          id: 'pos-1',
          type: 'posture',
          label: 'Desk',
          timeMin: 180,
          durationMin: 300,
          neckAngleDeg: 32,
          slouchFactor: 0.5,
        },
        {
          id: 'mv-1',
          type: 'movement',
          label: 'Stretch',
          timeMin: 360,
          durationMin: 30,
          movementPulse: 0.9,
        },
      ],
    };

    const res25 = runSimulation(profile25, scenario);
    const res60 = runSimulation(profile60, scenario);

    // At 120 min after meal (t=360), older profile has higher lingering blood glucose / slower clearance
    const g25After = res25.steps[Math.floor(330 / STEP_MINUTES)].glucoseMgDl;
    const g60After = res60.steps[Math.floor(330 / STEP_MINUTES)].glucoseMgDl;
    expect(g60After).toBeGreaterThan(g25After);

    // Peak cervical load is higher for age 60 because recoveryMult is smaller
    expect(res60.summary.peakCervicalLoad).toBeGreaterThan(res25.summary.peakCervicalLoad);
  });

  it('4. 50-minute interval stretching reduces cervical load accumulation', () => {
    const noStretch: ScenarioConfig = {
      id: 'no-stretch',
      name: 'No Stretch',
      subtitle: '',
      sleepQualityPrev: 0.7,
      events: [
        {
          id: 'desk',
          type: 'posture',
          label: 'Desk',
          timeMin: 180,
          durationMin: 300,
          neckAngleDeg: 34,
          slouchFactor: 0.55,
        },
      ],
    };

    const withStretch: ScenarioConfig = {
      ...noStretch,
      id: 'with-stretch',
      events: [
        ...noStretch.events,
        ...[230, 280, 330, 380, 430].map((t, idx) => ({
          id: `mv-${idx}`,
          type: 'movement' as const,
          label: 'Stretch',
          timeMin: t,
          durationMin: 15,
          movementPulse: 0.85,
        })),
      ],
    };

    const resNo = runSimulation(DEFAULT_USER_PROFILE, noStretch);
    const resYes = runSimulation(DEFAULT_USER_PROFILE, withStretch);

    expect(resYes.summary.avgCervicalLoad).toBeLessThan(resNo.summary.avgCervicalLoad - 5);
    expect(resYes.summary.peakCervicalLoad).toBeLessThan(resNo.summary.peakCervicalLoad - 5);
  });

  it('5. Full 24h (289 steps) simulation computes in under 16ms', () => {
    const scenario: ScenarioConfig = {
      id: 'perf',
      name: 'Perf',
      subtitle: '',
      sleepQualityPrev: 0.7,
      events: [
        { id: 'm1', type: 'meal', label: 'Meal', timeMin: 360, durationMin: 20, mealGlycemicLoad: 75, mealProteinFat: 0.2 },
        { id: 'c1', type: 'caffeine', label: 'Coffee', timeMin: 120, durationMin: 15, caffeineMg: 180 },
        { id: 'p1', type: 'posture', label: 'Desk', timeMin: 180, durationMin: 480, neckAngleDeg: 30, slouchFactor: 0.5 },
      ],
    };
    const res = runSimulation(DEFAULT_USER_PROFILE, scenario);
    expect(res.steps).toHaveLength(289);
    expect(res.summary.computeTimeMs).toBeLessThan(16);
  });
});
