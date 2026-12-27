/**
 * Clinical validation suite.
 *
 * The behavioural tests in `simulator.test.ts` check that the simulator responds to events
 * in the right direction. These check something stricter: that the numbers it produces are
 * the numbers a real body produces, against published reference ranges and the textbook
 * equations the engine claims to implement. Each block cites what it is being held to.
 */
import { describe, expect, it } from 'vitest';
import { calibrateProfile } from '../calibrator';
import { createMealEventFromFood } from '../foodCatalog';
import { computeBodyComposition } from '../physiology/body';
import { DEFAULT_USER_PROFILE } from '../presets';
import { STEP_MINUTES, runSimulation } from '../simulator';
import type {
  BioStepState,
  ScenarioConfig,
  FitnessLevel,
  SimulationResult,
  TimelineEvent,
  UserProfile,
} from '../../types/simulator';

const BASE: Omit<ScenarioConfig, 'id' | 'events'> = {
  name: 'Validation',
  subtitle: '',
  sleepQualityPrev: 0.8,
};

function scenario(id: string, events: TimelineEvent[], over: Partial<ScenarioConfig> = {}) {
  return { ...BASE, id, events, ...over } as ScenarioConfig;
}

function run(
  id: string,
  events: TimelineEvent[] = [],
  over: Partial<ScenarioConfig> = {},
  profile: UserProfile = DEFAULT_USER_PROFILE,
): SimulationResult {
  return runSimulation(profile, scenario(id, events, over));
}

/** The simulated day starts at 06:00, so clock time maps onto minutes-since-start. */
const atClock = (res: SimulationResult, hh: number, mm = 0): BioStepState => {
  const minute = (((hh - 6) * 60 + mm) % 1440 + 1440) % 1440;
  return res.steps[Math.round(minute / STEP_MINUTES)];
};
const at = (res: SimulationResult, minute: number): BioStepState =>
  res.steps[Math.round(minute / STEP_MINUTES)];

/** Every value in `range` inclusive, reported with the field name when it is not. */
function expectInRange(label: string, value: number, lo: number, hi: number): void {
  expect(
    Number.isFinite(value) && value >= lo && value <= hi,
    `${label} = ${value}, expected ${lo}..${hi}`,
  ).toBe(true);
}

const meal = (food: Parameters<typeof createMealEventFromFood>[0], min: number) =>
  createMealEventFromFood(food, min);

const peakOf = (res: SimulationResult, pick: (s: BioStepState) => number): number =>
  res.steps.reduce((m, s) => Math.max(m, pick(s)), -Infinity);

// =====================================================================================

describe('Anthropometry and derived body constants', () => {
  const profile: UserProfile = { ...DEFAULT_USER_PROFILE, age: 30, heightCm: 175, weightKg: 70 };
  const body = computeBodyComposition(profile);

  it('reproduces the published formulae it is built from', () => {
    // BMI = 70 / 1.75² = 22.86
    expect(body.bmi).toBeCloseTo(22.86, 1);
    // Du Bois BSA = 0.007184 · H^0.725 · W^0.425 = 1.846 m²
    expect(body.bsaM2).toBeCloseTo(1.85, 1);
    // Watson total body water for a 30 y male, 175 cm, 70 kg ≈ 42.2 L (~60% of mass)
    expectInRange('total body water L', body.totalBodyWaterL, 38, 46);
    expect(body.intracellularWaterL + body.extracellularWaterL).toBeCloseTo(
      body.totalBodyWaterL,
      3,
    );
    // Nadler blood volume ≈ 5.0 L, of which ~55% plasma
    expectInRange('blood volume L', body.bloodVolumeL, 4.4, 5.6);
    expect(body.plasmaVolumeL).toBeCloseTo(body.bloodVolumeL * (1 - body.hematocrit), 2);
    // Devine ideal body weight for 175 cm male = 50 + 2.3·(68.9 − 60) inches ≈ 70.7 kg
    expectInRange('ideal body weight kg', body.idealBodyWeightKg, 66, 75);
    // Mifflin-St Jeor BMR = 10·70 + 6.25·175 − 5·30 + 5 = 1648 kcal/day
    expect(body.bmrKcalDay).toBeCloseTo(1648, -1);
    // Tanaka HR max = 208 − 0.7·30 = 187; Jose intrinsic rate = 118.1 − 0.57·30 = 101
    expect(body.hrMaxBpm).toBeCloseTo(187, 0);
    expectInRange('intrinsic HR', body.hrIntrinsicBpm, 95, 107);
    // Fat mass and fat-free mass must still add up to body weight
    expect(body.fatMassKg + body.fatFreeMassKg).toBeCloseTo(70, 1);
  });

  it('scales with age, size and sex the way the source equations do', () => {
    const older = computeBodyComposition({ ...profile, age: 65 });
    const heavier = computeBodyComposition({ ...profile, weightKg: 95 });
    const female = computeBodyComposition({ ...profile, sex: 'female' });

    expect(older.bmrKcalDay).toBeLessThan(body.bmrKcalDay);
    expect(older.hrMaxBpm).toBeLessThan(body.hrMaxBpm);
    expect(older.gfrMlMin).toBeLessThan(body.gfrMlMin); // ~1 mL/min/year after 40
    expect(heavier.bsaM2).toBeGreaterThan(body.bsaM2);
    expect(heavier.bloodVolumeL).toBeGreaterThan(body.bloodVolumeL);
    // Deurenberg: at equal BMI and age, women carry ~10 percentage points more fat
    expect(female.bodyFatPct).toBeGreaterThan(body.bodyFatPct + 6);
    // and therefore a smaller water fraction
    expect(female.totalBodyWaterL).toBeLessThan(body.totalBodyWaterL);
  });

  it('trades heart rate for stroke volume across fitness levels at constant output', () => {
    const levels: FitnessLevel[] = ['sedentary', 'average', 'active', 'athlete'];
    const seen = levels.map((fitnessLevel) => {
      const res = run('fit', [], {}, { ...DEFAULT_USER_PROFILE, fitnessLevel });
      const { cardio } = atClock(res, 7).vitals;
      return {
        fitnessLevel,
        hr: cardio.heartRateBpm,
        sv: cardio.strokeVolumeMl,
        co: cardio.cardiacOutputLMin,
      };
    });

    for (let i = 1; i < seen.length; i++) {
      // Training raises what each beat ejects and lowers how often the heart must beat.
      expect(seen[i].sv).toBeGreaterThan(seen[i - 1].sv);
      expect(seen[i].hr).toBeLessThan(seen[i - 1].hr);
    }

    // The point of the trade: resting output is set by metabolic demand, so it stays put.
    // An endurance athlete's resting rate lands in the 45-55 range that defines the
    // bradycardia of training, while an untrained subject sits near 70.
    for (const s of seen) {
      expectInRange(`${s.fitnessLevel} resting output`, s.co, 4.0, 6.0);
    }
    expectInRange('sedentary resting HR', seen[0].hr, 64, 82);
    expectInRange('athlete resting HR', seen[3].hr, 42, 56);
    expectInRange('athlete stroke volume', seen[3].sv, 90, 115);
  });
});

describe('Sleep architecture and the overnight cardiovascular profile', () => {
  const res = run('sleep');
  const nights = res.steps.filter((s) => s.isSleeping);
  const stageMinutes = (stage: string) =>
    nights.filter((s) => s.vitals.neuro.sleepStage === stage).length * STEP_MINUTES;

  it('builds a night out of NREM-REM cycles in adult proportions', () => {
    const asleep = nights.length * STEP_MINUTES;
    expectInRange('time asleep (min)', asleep, 360, 540);

    // Reference adult hypnogram: N1 2-7%, N2 45-60%, N3 13-23%, REM 18-27%.
    const pct = (stage: string) => (stageMinutes(stage) / asleep) * 100;
    expectInRange('N1 %', pct('n1'), 1, 9);
    expectInRange('N2 %', pct('n2'), 42, 62);
    expectInRange('N3 %', pct('n3'), 12, 25);
    expectInRange('REM %', pct('rem'), 16, 28);
  });

  it('front-loads deep sleep and saves REM for the morning', () => {
    const half = Math.floor(nights.length / 2);
    const deepIn = (slice: typeof nights) =>
      slice.filter((s) => s.vitals.neuro.sleepStage === 'n3').length;
    const remIn = (slice: typeof nights) =>
      slice.filter((s) => s.vitals.neuro.sleepStage === 'rem').length;

    // Slow-wave sleep is spent early and is nearly gone by the last cycles; REM does the
    // opposite, growing from a ten-minute episode to half an hour before waking.
    expect(deepIn(nights.slice(0, half))).toBeGreaterThan(deepIn(nights.slice(half)) * 2);
    expect(remIn(nights.slice(half))).toBeGreaterThan(remIn(nights.slice(0, half)));
  });

  it('discharges sleep pressure through slow-wave activity, not time in bed', () => {
    // Process S should fall fastest while the EEG is slow, which is what makes the first
    // two cycles worth more than the last two.
    const withSwa = nights.filter((s) => s.vitals.neuro.slowWaveActivityPct > 40);
    expect(withSwa.length).toBeGreaterThan(3);
    const early = nights[2].vitals.neuro.sleepPressure;
    const late = nights[nights.length - 2].vitals.neuro.sleepPressure;
    expect(late).toBeLessThan(early);
    // And the night has to actually restore the sleeper.
    expect(late).toBeLessThan(0.3);
  });

  it('pulses growth hormone with the first slow-wave episodes', () => {
    const peakDeep = Math.max(
      ...nights
        .filter((s) => s.vitals.neuro.sleepStage === 'n3')
        .map((s) => s.vitals.neuro.growthHormoneUgL),
    );
    const awakeMax = Math.max(
      ...res.steps.filter((s) => !s.isSleeping).map((s) => s.vitals.neuro.growthHormoneUgL),
    );
    // Nocturnal GH peaks at 5-20 µg/L against a daytime trough under 1.
    expectInRange('nocturnal GH peak', peakDeep, 4, 20);
    expect(awakeMax).toBeLessThan(peakDeep / 2);
  });

  it('dips blood pressure in NREM and lets it rise again in REM', () => {
    const mean = (slice: typeof nights, f: (s: (typeof nights)[number]) => number) =>
      slice.reduce((t, s) => t + f(s), 0) / Math.max(1, slice.length);
    const inStage = (stage: string) => nights.filter((s) => s.vitals.neuro.sleepStage === stage);

    const deep = inStage('n3');
    const rem = inStage('rem');
    const awake = res.steps.filter((s) => !s.isSleeping);

    const dayMap = mean(awake as never, (s) => s.vitals.cardio.meanArterialPressureMmHg);
    const deepMap = mean(deep, (s) => s.vitals.cardio.meanArterialPressureMmHg);
    const remMap = mean(rem, (s) => s.vitals.cardio.meanArterialPressureMmHg);

    // A healthy "dipper" drops 10-20% below the daytime mean in deep sleep; failing to do
    // so is itself a cardiovascular risk marker.
    const dipPct = ((dayMap - deepMap) / dayMap) * 100;
    expectInRange('nocturnal MAP dip %', dipPct, 8, 25);
    expect(remMap).toBeGreaterThan(deepMap + 6);

    // Deep sleep is the most vagal state of the 24 hours; REM is sympathetically activated.
    expect(mean(deep, (s) => s.vitals.cardio.heartRateBpm)).toBeLessThan(
      mean(rem, (s) => s.vitals.cardio.heartRateBpm) - 3,
    );
    expect(mean(deep, (s) => s.vitals.cardio.hrvRmssdMs)).toBeGreaterThan(
      mean(rem, (s) => s.vitals.cardio.hrvRmssdMs) + 5,
    );
  });
});

describe('The thyroid axis: metabolic rate as a regulated variable', () => {
  const idx = (min: number) => Math.round(min / STEP_MINUTES);
  const threeMeals = () => [
    createMealEventFromFood('korean_bibimbap', 120),
    createMealEventFromFood('korean_bibimbap', 420),
    createMealEventFromFood('korean_bibimbap', 780),
  ];

  it('peaks thyrotropin in the small hours and troughs it in the afternoon', () => {
    const res = run('tsh-clock', threeMeals());
    const afternoon = res.steps[idx(480)].vitals.cardio.tshMIuL; // 14:00
    const smallHours = res.steps[idx(1080)].vitals.cardio.tshMIuL; // 00:00

    // Which is why the time a sample was drawn matters as much as the number on it: the
    // same thyroid reads differently at two in the morning and at two in the afternoon.
    expect(smallHours).toBeGreaterThan(afternoon * 1.5);
    expectInRange('afternoon TSH', afternoon, 0.4, 2.2);
    expectInRange('small-hours TSH', smallHours, 1.2, 4.5);
  });

  it('produces the low-T3 state of a day without food', () => {
    const fed = run('t3-fed', threeMeals());
    const fasted = run('t3-fasted', []);
    const end = (r: SimulationResult) => r.steps[idx(1380)].vitals;

    // Leptin is what the hypothalamus reads, and it reports energy flowing through the fat
    // cell rather than the fat sitting in it, so it falls over a day while the fat does not.
    // Compared as a daily mean, because by five in the morning both bodies have been some
    // hours without food and the instantaneous values converge.
    const meanLeptin = (r: SimulationResult) =>
      r.steps.reduce((t, x) => t + x.vitals.metab.leptinNgMl, 0) / r.steps.length;
    expect(meanLeptin(fasted)).toBeLessThan(meanLeptin(fed) * 0.8);
    // The conversion shifts, the active hormone falls, and the inactive isomer rises in its
    // place. A low T3 with a high reverse T3 is the shunt; a low T3 with a low reverse T3
    // would mean a failing gland instead, and telling them apart is the point of measuring.
    expect(end(fasted).cardio.freeT3PmolL).toBeLessThan(end(fed).cardio.freeT3PmolL * 0.96);
    expect(end(fasted).cardio.reverseT3NmolL).toBeGreaterThan(end(fed).cardio.reverseT3NmolL);
    // Thyroxine is the week-long reservoir and barely moves across a single day.
    expect(Math.abs(end(fasted).cardio.freeT4PmolL - end(fed).cardio.freeT4PmolL)).toBeLessThan(1);
    // And the basal rate follows it down. This is metabolic adaptation, and the model could
    // not produce it at all while basal rate was a constant from a formula.
    expect(end(fasted).cardio.metabolicRatePct).toBeLessThan(end(fed).cardio.metabolicRatePct);
    expectInRange('metabolic rate after a day fasted', end(fasted).cardio.metabolicRatePct, 92, 99.5);
  });

  it('raises the axis in the cold, which is the other half of staying warm', () => {
    const warm = run('t3-warm', threeMeals(), { ambientTempC: 22 });
    const cold = run('t3-cold', threeMeals(), { ambientTempC: 10 });
    const end = (r: SimulationResult) => r.steps[idx(1380)].vitals.cardio;

    // Shivering is the fast answer to cold and this is the slow one: the hypothalamus
    // raises the axis, the conversion favours the active hormone, and the whole body runs
    // warmer without having to work for it.
    expect(end(cold).freeT3PmolL).toBeGreaterThan(end(warm).freeT3PmolL);
    expect(end(cold).metabolicRatePct).toBeGreaterThan(end(warm).metabolicRatePct);
    expect(end(cold).reverseT3NmolL).toBeLessThan(end(warm).reverseT3NmolL);
  });

  it('keeps an ordinary fed day inside the assay ranges', () => {
    const res = run('t3-range', threeMeals());
    for (const minute of [240, 720, 1200]) {
      const c = res.steps[idx(minute)].vitals.cardio;
      expectInRange(`TSH at ${minute}`, c.tshMIuL, 0.4, 4.2);
      expectInRange(`free T4 at ${minute}`, c.freeT4PmolL, 12, 22);
      expectInRange(`free T3 at ${minute}`, c.freeT3PmolL, 3.5, 6.5);
      expectInRange(`reverse T3 at ${minute}`, c.reverseT3NmolL, 0.1, 0.5);
    }
  });
});

describe('The ovarian cycle, and the systems underneath it', () => {
  const idx = (min: number) => Math.round(min / STEP_MINUTES);
  const woman = (cycleDay: number): UserProfile => ({
    ...DEFAULT_USER_PROFILE,
    sex: 'female',
    age: 30,
    weightKg: 58,
    heightCm: 163,
    cycleDay,
  });
  const meal = () => [createMealEventFromFood('korean_bibimbap', 360)];
  const follicular = () => run('cycle-f', meal(), {}, woman(7));
  const luteal = () => run('cycle-l', meal(), {}, woman(21));

  it('puts the hormones where an assay would find them', () => {
    const f = run('hormone-f', [], {}, woman(7)).steps[idx(600)].vitals.cardio;
    const peak = run('hormone-o', [], {}, woman(13)).steps[idx(600)].vitals.cardio;
    const l = run('hormone-l', [], {}, woman(21)).steps[idx(600)].vitals.cardio;

    expectInRange('early follicular oestradiol', f.oestradiolPgMl, 25, 60);
    expectInRange('pre-ovulatory oestradiol', peak.oestradiolPgMl, 200, 400);
    expectInRange('mid-luteal progesterone', l.progesteroneNgMl, 10, 20);
    expect(f.progesteroneNgMl).toBeLessThan(1);
    expect(l.cyclePhase).toBe('luteal');
  });

  it('raises the defended core temperature by the third of a degree that tracking relies on', () => {
    const f = follicular();
    const l = luteal();
    const wake = (r: SimulationResult) => r.steps[idx(10)].vitals.thermal.coreTempC;
    const mid = (r: SimulationResult) => r.steps[idx(600)].vitals.thermal.coreTempC;

    // The biphasic shift is the whole basis of reading a cycle from waking temperature. It
    // is a set-point shift and not a failure to lose heat, so it holds all day rather than
    // appearing and fading, and progesterone's own thermogenesis carries part of it: at
    // rest the skin is already as constricted as it goes, so there is no heat left to save.
    expectInRange('luteal temperature rise on waking', wake(l) - wake(f), 0.25, 0.55);
    expectInRange('luteal temperature rise at midday', mid(l) - mid(f), 0.25, 0.55);
    expect(l.steps[idx(600)].vitals.metab.energyExpenditureKcalMin).toBeGreaterThan(
      f.steps[idx(600)].vitals.metab.energyExpenditureKcalMin,
    );
  });

  it('lowers the defended PaCO2, and lets the kidney keep the pH', () => {
    const f = follicular().steps[idx(600)].vitals;
    const l = luteal().steps[idx(600)].vitals;

    // Progesterone is a central respiratory stimulant. The same mechanism, far larger, is
    // why pregnancy runs at a PaCO2 near 30.
    expectInRange('luteal fall in PaCO2', f.resp.paCo2MmHg - l.resp.paCo2MmHg, 2, 5.5);
    // The kidney answers by letting bicarbonate go, so the pH barely moves: this is a
    // compensated respiratory alkalosis, not an uncompensated one.
    expect(l.renal.bicarbonateMmolL).toBeLessThan(f.renal.bicarbonateMmolL);
    expect(l.resp.arterialPh - f.resp.arterialPh).toBeLessThan(0.05);
    expectInRange('luteal pH', l.resp.arterialPh, 7.38, 7.46);
  });

  it('costs insulin sensitivity, by enough to show in a glucose curve', () => {
    const auc = (r: SimulationResult) =>
      r.steps
        .slice(idx(360), idx(360) + 36)
        .reduce((t, s) => t + Math.max(0, s.vitals.metab.glucoseMgDl - 90) * STEP_MINUTES, 0);

    // About a tenth of insulin sensitivity goes in the luteal phase. It is enough to show in
    // a tolerance test and enough to matter to anyone managing diabetes.
    const rise = auc(luteal()) / auc(follicular()) - 1;
    expectInRange('luteal rise in glucose AUC', rise * 100, 1.5, 15);
  });

  it('takes slow-wave sleep away', () => {
    const f = follicular().steps[idx(1400)].vitals.neuro;
    const l = luteal().steps[idx(1400)].vitals.neuro;
    expect(l.minutesInDeepSleep).toBeLessThan(f.minutesInDeepSleep);
  });

  it('leaves male and post-menopausal bodies untouched', () => {
    const male = run('cycle-m', [], {}, { ...DEFAULT_USER_PROFILE, sex: 'male', cycleDay: 21 });
    const older = run('cycle-pm', [], {}, {
      ...DEFAULT_USER_PROFILE,
      sex: 'female',
      age: 62,
      cycleDay: 21,
    });

    for (const r of [male, older]) {
      const c = r.steps[idx(600)].vitals.cardio;
      expect(c.cycleDay).toBe(0);
      expect(c.cyclePhase).toBe('n/a');
    }
    // And a profile that says nothing about a cycle day gets the follicular floor, so
    // nothing that existed before this behaves differently.
    const defaulted = run('cycle-default', [], {}, { ...DEFAULT_USER_PROFILE, sex: 'female', age: 30 });
    expect(defaulted.steps[idx(600)].vitals.cardio.progesteroneNgMl).toBeLessThan(1);
  });
});

describe('The cerebral circulation: what the brain actually answers to', () => {
  const idx = (min: number) => Math.round(min / STEP_MINUTES);

  it('holds flow across the autoregulating plateau at rest', () => {
    const res = run('cbf-rest', []);
    for (const minute of [360, 660, 1020]) {
      const c = res.steps[idx(minute)].vitals.cardio;
      expectInRange(`cerebral blood flow at ${minute}`, c.cerebralBloodFlowMlMin100g, 42, 60);
      expect(c.presyncopePct).toBe(0);
      expect(c.autoregulationReserveMmHg).toBeGreaterThan(0);
    }
  });

  it('cancels hypocapnic constriction against hypoxic dilation at altitude', () => {
    const high = run('cbf-altitude', [], { altitudeM: 4500 });
    const sea = run('cbf-sea', []);
    const alt = high.steps[idx(720)].vitals;
    const low = sea.steps[idx(720)].vitals;

    // Both terms are large and they point opposite ways: the thin air dilates the cerebral
    // vessels and the hyperventilation answering it constricts them. The flow that comes out
    // is close to ordinary, which no single term would have predicted.
    expect(alt.resp.paO2MmHg).toBeLessThan(55);
    expect(alt.resp.paCo2MmHg).toBeLessThan(34);
    expectInRange(
      'cerebral blood flow at 4500 m',
      alt.cardio.cerebralBloodFlowMlMin100g,
      low.cardio.cerebralBloodFlowMlMin100g * 0.82,
      low.cardio.cerebralBloodFlowMlMin100g * 1.35,
    );
  });

  it('follows the brain\'s own metabolism through the night', () => {
    const res = run('cbf-sleep', []);
    const steps = res.steps.filter((s) => s.vitals.neuro.sleepStage !== 'wake');
    const deep = steps.filter((s) => s.vitals.neuro.sleepStage === 'n3');
    const rem = steps.filter((s) => s.vitals.neuro.sleepStage === 'rem');
    if (deep.length === 0 || rem.length === 0) return;

    const mean = (xs: typeof steps) =>
      xs.reduce((t, s) => t + s.vitals.cardio.cerebralBloodFlowMlMin100g, 0) / xs.length;

    // Flow follows the cortex. Deep sleep runs it down; REM runs it at waking rates or above,
    // which is part of why a dream feels like being awake.
    expect(mean(rem)).toBeGreaterThan(mean(deep));
  });

  it('puts an old, dry, post-prandial body at the edge of its reserve on standing', () => {
    const young = run('cbf-young', [createMealEventFromFood('korean_bibimbap', 720)]);
    const old = run('cbf-old', [createMealEventFromFood('korean_bibimbap', 720)], {}, {
      ...DEFAULT_USER_PROFILE,
      age: 78,
      fitnessLevel: 'sedentary',
    });

    const afterMeal = (r: SimulationResult) => r.steps[idx(780)].vitals.cardio;

    // The reflex slows with age, and a meal holds blood in the gut for an hour or two after
    // it. Post-prandial hypotension is a real and under-recognised cause of falls, and the
    // two together are what take an old person to the floor rather than either alone.
    // Diagnostically, a systolic fall of more than 20 mmHg within two hours of eating is
    // what post-prandial hypotension means. The old body clears that bar and the young one
    // does not, from the same meal.
    expect(afterMeal(old).orthostaticDropMmHg).toBeGreaterThan(20);
    expect(afterMeal(young).orthostaticDropMmHg).toBeLessThan(20);
    expect(afterMeal(old).orthostaticDropMmHg).toBeGreaterThan(
      afterMeal(young).orthostaticDropMmHg + 5,
    );
    // And both rise from a quiet baseline: it is the meal doing it, not their age alone.
    expect(afterMeal(old).orthostaticDropMmHg).toBeGreaterThan(
      old.steps[idx(700)].vitals.cardio.orthostaticDropMmHg + 8,
    );
    // The old body's perfusion pressure is not lower -- stiffer arteries see to that, and
    // reading the pressure alone would call it the safer of the two. What has gone is the
    // room underneath it: ageing lifts the bottom of the autoregulating range, so the same
    // pressure sits closer to the edge of where flow stops being defended.
    expect(afterMeal(old).autoregulationReserveMmHg).toBeLessThan(
      afterMeal(young).autoregulationReserveMmHg,
    );
  });
});

describe('Acid-base and electrolytes: the loops that tie the organs together', () => {
  const RUN_START = 600; // 10:00
  const RUN_MIN = 40;
  const session = (mets: number): TimelineEvent => ({
    id: 'run',
    type: 'exercise',
    label: 'run',
    timeMin: RUN_START,
    durationMin: RUN_MIN,
    exerciseMets: mets,
  });
  const idx = (min: number) => Math.round(min / STEP_MINUTES);

  it('raises plasma potassium during contraction and clears it within minutes', () => {
    const res = run('k-exercise', [session(9)]);
    const rest = res.steps[idx(RUN_START - 30)].vitals.renal.potassiumMmolL;
    const work = res.steps[idx(RUN_START + 30)].vitals.renal.potassiumMmolL;
    const after = res.steps[idx(RUN_START + RUN_MIN + 15)].vitals.renal.potassiumMmolL;

    // A contracting muscle leaks potassium faster than the pump retrieves it. Five and a half
    // to six and a half is ordinary at the end of a hard effort and would be an emergency at
    // rest, which is exactly why the value has to be read against what the body is doing.
    expectInRange('exercising potassium', work, 5.2, 6.8);
    expect(work).toBeGreaterThan(rest + 0.9);
    // And it comes back within minutes, not hours: the pump catches up as soon as the
    // action potentials stop.
    expect(after).toBeLessThan(rest + 0.4);
  });

  it('drops potassium after a meal, because insulin pumps it into cells', () => {
    const res = run('k-meal', [createMealEventFromFood('korean_bibimbap', 720)]);
    const before = res.steps[idx(700)].vitals.renal.potassiumMmolL;
    const peakInsulin = res.steps[idx(800)].vitals;

    // The same mechanism that treats a dangerous potassium in A&E operates after lunch.
    expect(peakInsulin.metab.insulinUUmL).toBeGreaterThan(25);
    expect(peakInsulin.renal.potassiumMmolL).toBeLessThan(before - 0.25);
    expectInRange('postprandial potassium', peakInsulin.renal.potassiumMmolL, 3.3, 4.2);
  });

  it('produces a wide-gap acidosis in exercise and a normal-gap one at altitude', () => {
    const hard = run('gap-exercise', [session(10)]);
    const high = run('gap-altitude', [], { altitudeM: 4500 });

    const ex = hard.steps[idx(RUN_START + 30)].vitals;
    const exRest = hard.steps[idx(RUN_START - 30)].vitals;
    const alt = high.steps[idx(1380)].vitals;
    const altStart = high.steps[idx(10)].vitals;

    // Lactic acidosis: bicarbonate is titrated by an acid whose anion stays in the plasma, so
    // the gap widens and chloride does not move.
    expect(ex.resp.arterialPh).toBeLessThan(7.37);
    expectInRange('exercising bicarbonate', ex.renal.bicarbonateMmolL, 15, 22);
    expect(ex.renal.anionGapMmolL).toBeGreaterThan(exRest.renal.anionGapMmolL + 3);
    expect(Math.abs(ex.renal.chlorideMmolL - exRest.renal.chlorideMmolL)).toBeLessThan(5);
    expect(ex.renal.baseExcessMmolL).toBeLessThan(-3);

    // Altitude: the kidney throws bicarbonate away to let the hyperventilation continue, and
    // chloride takes its place. Same low bicarbonate, entirely different gap.
    expect(alt.renal.bicarbonateMmolL).toBeLessThan(altStart.renal.bicarbonateMmolL - 3);
    expect(alt.renal.chlorideMmolL).toBeGreaterThan(altStart.renal.chlorideMmolL + 5);
    expect(Math.abs(alt.renal.anionGapMmolL - altStart.renal.anionGapMmolL)).toBeLessThan(3);
    // Which is the whole point of the exercise: it brings the pH back down towards normal.
    expect(alt.resp.arterialPh).toBeLessThan(high.steps[idx(120)].vitals.resp.arterialPh);
  });

  it('compensates a metabolic acidosis through the lung, without overshooting into alkalosis', () => {
    const res = run('compensation', [session(10)]);
    const work = res.steps[idx(RUN_START + 30)].vitals.resp;

    // Blowing off carbon dioxide is how the lung buys back some of the pH. What it must not
    // do is buy back more than was lost: the compensation is partial, because the central
    // chemoreceptors sit behind a barrier that bicarbonate does not cross quickly.
    expect(work.paCo2MmHg).toBeLessThan(41);
    expectInRange('compensating PaCO2', work.paCo2MmHg, 30, 41);
    expect(work.arterialPh).toBeLessThan(7.4);
    expect(work.arterialPh).toBeGreaterThan(7.2);
  });

  it('repairs a lactic acidosis in an hour, not in a day', () => {
    const res = run('repair', [session(10)]);
    const nadir = res.steps[idx(RUN_START + 30)].vitals.renal.bicarbonateMmolL;
    const hourAfter = res.steps[idx(RUN_START + RUN_MIN + 60)].vitals;

    // Oxidising the lactate consumes the proton that came with it and hands the bicarbonate
    // straight back, so this is not the kidney's slow repair. An hour later the base deficit
    // is nearly gone, which is what blood gases after a race actually show.
    expect(hourAfter.metab.lactateMmolL).toBeLessThan(2);
    expect(hourAfter.renal.bicarbonateMmolL).toBeGreaterThan(nadir + 2.5);
    expect(hourAfter.renal.baseExcessMmolL).toBeGreaterThan(-3.5);
  });

  it('lowers ionised calcium when carbon dioxide is blown off', () => {
    const high = run('ica', [], { altitudeM: 4500 });
    const sea = run('ica-sea', []);
    const alk = high.steps[idx(120)].vitals;
    const normal = sea.steps[idx(120)].vitals;

    // Albumin's calcium sites are also proton sites. Take the protons away and the albumin
    // takes the calcium instead, from a total calcium that has not changed at all. It is the
    // tingling and the carpal spasm of a panic attack.
    expect(alk.resp.arterialPh).toBeGreaterThan(7.45);
    expect(alk.renal.ionisedCalciumMmolL).toBeLessThan(normal.renal.ionisedCalciumMmolL - 0.04);
    expectInRange('ionised calcium in alkalosis', alk.renal.ionisedCalciumMmolL, 1.0, 1.21);
  });

  it('keeps a resting day inside the reference ranges for every electrolyte', () => {
    const res = run('electrolyte-baseline', []);
    for (const minute of [360, 660, 1020]) {
      const e = res.steps[idx(minute)].vitals.renal;
      expectInRange(`potassium at ${minute}`, e.potassiumMmolL, 3.5, 5.2);
      expectInRange(`bicarbonate at ${minute}`, e.bicarbonateMmolL, 21, 28);
      expectInRange(`chloride at ${minute}`, e.chlorideMmolL, 96, 110);
      expectInRange(`anion gap at ${minute}`, e.anionGapMmolL, 6, 16);
      expectInRange(`base excess at ${minute}`, e.baseExcessMmolL, -3, 3);
      expectInRange(`ionised calcium at ${minute}`, e.ionisedCalciumMmolL, 1.13, 1.33);
    }
  });
});

describe('Exercise: oxygen uptake kinetics, the lactate threshold and what a session costs', () => {
  const RUN_START = 240; // 10:00
  const RUN_MIN = 40;
  const session = (mets: number): TimelineEvent => ({
    id: 'run',
    type: 'exercise',
    label: 'run',
    timeMin: RUN_START,
    durationMin: RUN_MIN,
    exerciseMets: mets,
  });
  const idx = (min: number) => Math.round(min / STEP_MINUTES);

  it('raises cardiac output by stroke volume as well as rate, the way a trained heart does', () => {
    const res = run('moderate', [session(7)]);
    const rest = res.steps[idx(RUN_START - 30)].vitals.cardio;
    const work = res.steps[idx(RUN_START + 30)].vitals.cardio;

    // Output rises roughly five to six litres per litre of oxygen consumed.
    expect(work.cardiacOutputLMin).toBeGreaterThan(rest.cardiacOutputLMin * 2.4);
    expectInRange('exercising cardiac output', work.cardiacOutputLMin, 12, 22);
    // Both terms contribute. A model that only raises rate ends up with a ventricle that
    // has no time to fill, and then has to beat even faster to make up for it.
    expect(work.heartRateBpm).toBeGreaterThan(rest.heartRateBpm + 60);
    expect(work.strokeVolumeMl).toBeGreaterThan(rest.strokeVolumeMl * 1.1);
    expect(work.heartRateBpm).toBeLessThan(190);
    // Extraction widens towards its ceiling as well: all three terms of Fick move.
    expect(work.o2ExtractionPct).toBeGreaterThan(rest.o2ExtractionPct + 15);
  });

  it('lags oxygen uptake behind the workload and repays the deficit afterwards', () => {
    const res = run('kinetics', [session(8)]);
    const onset = res.steps[idx(RUN_START)].vitals.resp;
    const steady = res.steps[idx(RUN_START + 25)].vitals.resp;
    const after = res.steps[idx(RUN_START + RUN_MIN + 15)].vitals.resp;
    const rest = res.steps[idx(RUN_START - 30)].vitals.resp;

    // Uptake is still climbing in the first minutes: the shortfall is the oxygen deficit.
    expect(onset.vo2PctMax).toBeLessThan(steady.vo2PctMax);
    expect(onset.epocMlKg).toBeGreaterThan(0);
    // After the session uptake stays above rest while the debt is repaid.
    expect(after.vo2MlMin).toBeGreaterThan(rest.vo2MlMin);
    expect(after.epocMlKg).toBeLessThan(steady.epocMlKg);
  });

  it('accumulates lactate only above the threshold, and clears it afterwards', () => {
    const easy = run('easy', [session(4)]);
    const hard = run('hard', [session(9)]);
    const peak = (r: SimulationResult) =>
      Math.max(...r.steps.slice(idx(RUN_START), idx(RUN_START + RUN_MIN)).map((s) => s.vitals.metab.lactateMmolL));

    // Below the threshold production and clearance find a steady state near rest; above it
    // they cannot, which is the whole meaning of a threshold.
    expectInRange('easy effort lactate', peak(easy), 0.6, 2.2);
    expectInRange('hard effort lactate', peak(hard), 3, 12);

    // And it is cleared within the hour, faster than it rose.
    const recovered = hard.steps[idx(RUN_START + RUN_MIN + 60)].vitals.metab.lactateMmolL;
    expect(recovered).toBeLessThan(2);
  });

  it('shifts the fuel mix from fat to carbohydrate as the effort gets harder', () => {
    const easy = run('rer-easy', [session(4)]);
    const hard = run('rer-hard', [session(9)]);
    const at = (r: SimulationResult) => r.steps[idx(RUN_START + 25)].vitals;

    // The crossover: at rest a fasted person burns mostly fat, near maximum almost all of
    // the fuel is carbohydrate.
    expect(at(hard).resp.rer).toBeGreaterThan(at(easy).resp.rer + 0.06);
    expectInRange('hard effort RER', at(hard).resp.rer, 0.9, 1.0);

    // And the carbohydrate comes out of the muscle's own store, at a rate that would empty
    // it in a couple of hours.
    const used = (r: SimulationResult) =>
      r.steps[idx(RUN_START - 5)].vitals.metab.muscleGlycogenG -
      r.steps[idx(RUN_START + RUN_MIN)].vitals.metab.muscleGlycogenG;
    expect(used(hard)).toBeGreaterThan(used(easy) * 1.5);
    expectInRange('glycogen used in 40 min hard', used(hard), 40, 160);
  });

  it('defends core temperature with sweat and settles at a higher regulated plateau', () => {
    const res = run('thermal', [session(7)]);
    const rest = res.steps[idx(RUN_START - 30)].vitals.thermal;
    const work = res.steps[idx(RUN_START + 35)].vitals.thermal;

    // Core temperature climbs to a plateau and holds: the body is not failing to cool, it
    // is regulating around a higher value, as it does in a fever.
    expectInRange('exercising core temp', work.coreTempC, 37.6, 39.2);
    expect(work.coreTempC).toBeGreaterThan(rest.coreTempC + 0.6);
    // Sweat rate reaches the better part of a litre an hour.
    expectInRange('exercising sweat rate', work.sweatRateGMin, 8, 30);
    expect(work.skinBloodFlowPct).toBeGreaterThan(rest.skinBloodFlowPct);

    // And it comes back down afterwards rather than ratcheting.
    const after = res.steps[idx(RUN_START + RUN_MIN + 90)].vitals.thermal;
    expect(after.coreTempC).toBeLessThan(work.coreTempC - 0.5);
  });

  it('leaves the muscle able to take up glucose without insulin for hours afterwards', () => {
    // Identical evening meal; the only difference is a run that morning.
    const evening = createMealEventFromFood('korean_bibimbap', 780);
    const sedentary = run('sed', [evening]);
    const trained = run('ran', [session(7), evening]);

    const auc = (r: SimulationResult, f: (s: SimulationResult['steps'][number]) => number) =>
      r.steps.slice(idx(780), idx(780) + 36).reduce((t, s) => t + f(s) * STEP_MINUTES, 0);

    const gSed = auc(sedentary, (s) => Math.max(0, s.vitals.metab.glucoseMgDl - 90));
    const gRan = auc(trained, (s) => Math.max(0, s.vitals.metab.glucoseMgDl - 90));
    const iSed = auc(sedentary, (s) => s.vitals.metab.insulinUUmL);
    const iRan = auc(trained, (s) => s.vitals.metab.insulinUUmL);

    // Contraction recruits GLUT4 to the membrane without insulin, and the effect outlasts
    // the session: the same meal costs less glucose excursion and less insulin.
    expect(gRan).toBeLessThan(gSed);
    expect(iRan).toBeLessThan(iSed);
  });
});

describe('Systemic inflammation and the repair axis', () => {
  const res = run('inflam');

  it('keeps IL-6 and CRP in the healthy range with a rhythm that peaks before dawn', () => {
    const il6 = res.steps.map((s) => s.vitals.neuro.il6PgMl);
    const crp = res.steps.map((s) => s.vitals.neuro.crpMgL);

    // Healthy adults run IL-6 at 1-5 pg/mL and CRP under 3 mg/L.
    expectInRange('min IL-6', Math.min(...il6), 0.7, 3);
    expectInRange('max IL-6', Math.max(...il6), 1, 6);
    expectInRange('max CRP', Math.max(...crp), 0.1, 3);

    // The cytokine rhythm peaks in the small hours and troughs in the afternoon, which is
    // the opposite phase to cortisol and part of why it is restrained during the day.
    const peak = res.steps[il6.indexOf(Math.max(...il6))];
    const troughHour = Number(res.steps[il6.indexOf(Math.min(...il6))].clockLabel.slice(0, 2));
    const peakHour = Number(peak.clockLabel.slice(0, 2));
    expect(peakHour >= 2 && peakHour <= 7).toBe(true);
    expect(troughHour >= 10 && troughHour <= 20).toBe(true);
  });

  it('lags CRP behind IL-6, as a liver protein with a 19 hour half-life must', () => {
    // CRP cannot track IL-6 minute to minute: it is far smoother, which is exactly why it
    // is the marker clinicians use for the week rather than the hour.
    const swing = (f: (s: (typeof res.steps)[number]) => number) => {
      const v = res.steps.map(f);
      return (Math.max(...v) - Math.min(...v)) / (v.reduce((t, x) => t + x, 0) / v.length);
    };
    expect(swing((s) => s.vitals.neuro.crpMgL)).toBeLessThan(
      swing((s) => s.vitals.neuro.il6PgMl) / 1.5,
    );
  });

  it('carries a short night into the next day as a worse response to the same meal', () => {
    // One identical evening meal; only the previous night differs. The healthy answer is
    // compensatory hyperinsulinaemia: more insulin spent to contain a slightly worse
    // excursion, which is how insulin resistance first shows up.
    const meal = [createMealEventFromFood('korean_bibimbap', 780)];
    const rested = run('rested', meal, { sleepQualityPrev: 0.9, sleepHoursPrev: 8 });
    const tired = run('tired', meal, { sleepQualityPrev: 0.3, sleepHoursPrev: 4 });

    const auc = (r: SimulationResult, f: (s: SimulationResult['steps'][number]) => number) =>
      r.steps.slice(156, 192).reduce((t, s) => t + f(s) * STEP_MINUTES, 0);

    const gRested = auc(rested, (s) => Math.max(0, s.vitals.metab.glucoseMgDl - 90));
    const gTired = auc(tired, (s) => Math.max(0, s.vitals.metab.glucoseMgDl - 90));
    const iRested = auc(rested, (s) => s.vitals.metab.insulinUUmL);
    const iTired = auc(tired, (s) => s.vitals.metab.insulinUUmL);

    expect(gTired).toBeGreaterThan(gRested);
    expect(iTired).toBeGreaterThan(iRested);
    // Real but not dramatic: one bad night, not a diagnosis.
    expectInRange('glucose AUC penalty %', ((gTired - gRested) / gRested) * 100, 1, 25);

    // The mechanism has to be visible too: a short night shows up as a raised evening
    // cortisol, which is the documented signature of sleep restriction.
    const evening = (r: SimulationResult) => atClock(r, 18).vitals.neuro.cortisolNmolL;
    expect(evening(tired)).toBeGreaterThan(evening(rested) * 1.15);
  });
});

describe('Alcohol rewrites the architecture of a night', () => {
  it('buys slow-wave sleep early and pays for it with suppressed REM', () => {
    const sober = run('sober');
    const drunk = run('drunk', [840, 870, 900, 930].map((t) =>
      createMealEventFromFood('samgyeopsal_soju', t)));

    const nightOf = (r: SimulationResult) => r.steps[r.steps.length - 1].vitals.neuro;
    const a = nightOf(sober);
    const b = nightOf(drunk);

    // The classic signature: more deep sleep in the first half, REM strongly suppressed,
    // and a fragmented second half once the alcohol clears.
    expect(b.minutesInDeepSleep).toBeGreaterThan(a.minutesInDeepSleep);
    expect(b.minutesInRem).toBeLessThan(a.minutesInRem / 2);
    expect(b.sleepEfficiencyPct).toBeLessThan(a.sleepEfficiencyPct - 20);

    // And because time awake in bed restores nothing, the sleeper wakes less restored
    // despite having spent the same hours there.
    expect(b.sleepPressure).toBeGreaterThan(a.sleepPressure * 1.4);
  });
});

describe('Oxygen transport obeys the Fick principle', () => {
  it('carries and extracts oxygen at physiological concentrations', () => {
    const res = run('o2');
    for (let i = 0; i < res.steps.length; i += 12) {
      const { cardio, resp } = res.steps[i].vitals;
      const when = res.steps[i].clockLabel;
      // CaO2 = 1.34 x Hb x SaO2 + 0.003 x PaO2; at Hb 15 and 97% that is ~19.8 mL/dL.
      expectInRange(`${when} arterial O2 content`, cardio.arterialO2ContentMlDl, 17, 21);
      expectInRange(`${when} venous O2 content`, cardio.venousO2ContentMlDl, 10, 17);
      expectInRange(`${when} extraction %`, cardio.o2ExtractionPct, 18, 50);

      // The identity has to hold: VO2 = CO x (CaO2 - CvO2) x 10.
      const avDiff = cardio.arterialO2ContentMlDl - cardio.venousO2ContentMlDl;
      const fickVo2 = cardio.cardiacOutputLMin * avDiff * 10;
      expect(Math.abs(fickVo2 - resp.vo2MlMin)).toBeLessThan(Math.max(12, resp.vo2MlMin * 0.06));
    }
  });

  it('defends oxygen delivery with cardiac output as the air thins', () => {
    const sea = run('sea', [], { altitudeM: 0 });
    const high = run('high', [], { altitudeM: 4000 });
    const at14 = (r: SimulationResult) => atClock(r, 14).vitals;

    const low = at14(sea);
    const thin = at14(high);

    // Less oxygen per unit of blood...
    expect(thin.resp.spo2Pct).toBeLessThan(low.resp.spo2Pct - 8);
    expect(thin.cardio.arterialO2ContentMlDl).toBeLessThan(low.cardio.arterialO2ContentMlDl - 1.5);

    // ...answered by sending more blood and taking a larger share out of it, so delivery
    // falls by far less than content does. This is the acute hypoxia response.
    expect(thin.cardio.cardiacOutputLMin).toBeGreaterThan(low.cardio.cardiacOutputLMin);
    expect(thin.cardio.heartRateBpm).toBeGreaterThan(low.cardio.heartRateBpm);

    const delivery = (v: typeof low) =>
      v.cardio.cardiacOutputLMin * 10 * v.cardio.arterialO2ContentMlDl;
    const lossPct = (1 - delivery(thin) / delivery(low)) * 100;
    const contentLossPct = (1 - thin.cardio.arterialO2ContentMlDl / low.cardio.arterialO2ContentMlDl) * 100;
    expect(lossPct).toBeLessThan(contentLossPct);
  });
});

describe('Resting vital signs sit inside adult reference ranges', () => {
  const res = run('rest');

  it('holds every cardiorespiratory, metabolic and renal marker in range all day', () => {
    for (let i = 0; i < res.steps.length; i += 6) {
      const s = res.steps[i];
      const { cardio, resp, thermal, metab, renal } = s.vitals;
      const when = s.clockLabel;

      // Ambulatory monitoring uses separate day and night references for a reason: a
      // healthy sleeper's pressure dips 10-20% overnight, so 100/55 asleep is normal where
      // it would be low awake.
      const asleep = s.isSleeping;
      expectInRange(`${when} heart rate`, cardio.heartRateBpm, asleep ? 42 : 45, 100);
      expectInRange(`${when} systolic`, cardio.systolicBpMmHg, asleep ? 90 : 95, 140);
      expectInRange(`${when} diastolic`, cardio.diastolicBpMmHg, asleep ? 45 : 55, 90);
      expectInRange(`${when} MAP`, cardio.meanArterialPressureMmHg, asleep ? 62 : 70, 105);
      expectInRange(`${when} pulse pressure`, cardio.pulsePressureMmHg, 25, 60);
      expectInRange(`${when} cardiac output`, cardio.cardiacOutputLMin, 3.5, 8);
      expectInRange(`${when} stroke volume`, cardio.strokeVolumeMl, 50, 110);
      expectInRange(`${when} ejection fraction`, cardio.ejectionFractionPct, 50, 75);

      expectInRange(`${when} respiratory rate`, resp.respiratoryRateBpm, 10, 20);
      expectInRange(`${when} tidal volume`, resp.tidalVolumeMl, 350, 750);
      expectInRange(`${when} minute ventilation`, resp.minuteVentilationLMin, 4, 11);
      expectInRange(`${when} PaCO2`, resp.paCo2MmHg, 35, 46);
      // Supine sleep sits a few mmHg lower on both counts, so the awake floor does not apply.
      expectInRange(`${when} PaO2`, resp.paO2MmHg, 74, 105);
      expectInRange(`${when} SpO2`, resp.spo2Pct, 94, 100);
      expectInRange(`${when} arterial pH`, resp.arterialPh, 7.34, 7.45);
      expectInRange(`${when} RER`, resp.respiratoryExchangeRatio, 0.68, 1.0);

      expectInRange(`${when} core temp`, thermal.coreTempC, 36.1, 37.6);
      expectInRange(`${when} skin temp`, thermal.skinTempC, 31, 36.5);
      expect(thermal.skinTempC).toBeLessThan(thermal.coreTempC);

      expectInRange(`${when} glucose`, metab.glucoseMgDl, 70, 100);
      expectInRange(`${when} insulin`, metab.insulinUUmL, 2, 20);
      expectInRange(`${when} lactate`, metab.lactateMmolL, 0.5, 2.2);
      expectInRange(`${when} triglyceride`, metab.triglycerideMgDl, 50, 150);

      expectInRange(`${when} sodium`, renal.sodiumMmolL, 135, 145);
      expectInRange(`${when} potassium`, renal.potassiumMmolL, 3.5, 5.2);
      expectInRange(`${when} osmolality`, renal.plasmaOsmolalityMOsm, 275, 300);
      expectInRange(`${when} GFR`, renal.gfrMlMin, 80, 135);
      expectInRange(`${when} urine osmolality`, renal.urineOsmolalityMOsm, 50, 1300);
    }
  });

  it('produces a day of urine, energy turnover and heat balance of the right magnitude', () => {
    // A resting adult with no fluid intake still makes 0.5-1.5 L of obligate urine
    expectInRange('24 h urine mL', res.summary.urineOutputMl, 400, 1800);
    // Resting expenditure for this subject: BMR 1648 plus waking activity
    expectInRange('24 h expenditure kcal', res.summary.totalExpenditureKcal, 1700, 2800);
    const rest = atClock(res, 11);
    // Heat production and loss track each other closely at rest (≈100 W each)
    expectInRange('heat production W', rest.vitals.thermal.heatProductionW, 70, 160);
    expect(Math.abs(rest.vitals.thermal.heatProductionW - rest.vitals.thermal.heatLossW)).toBeLessThan(
      30,
    );
  });

  it('keeps ventilation consistent with the alveolar ventilation equation', () => {
    // PaCO2 = 863 · VCO2 / VA, and VA = RR · (VT − dead space)
    const body = computeBodyComposition(DEFAULT_USER_PROFILE);
    for (const hour of [9, 14, 19]) {
      const { resp } = atClock(res, hour).vitals;
      const expectedVa = (resp.respiratoryRateBpm * (resp.tidalVolumeMl - body.deadSpaceMl)) / 1000;
      expect(resp.alveolarVentilationLMin).toBeCloseTo(expectedVa, 1);
      expect(resp.alveolarVentilationLMin).toBeLessThan(resp.minuteVentilationLMin);
    }
  });
});

describe('Glucose-insulin dynamics match an oral tolerance test', () => {
  // 75 g of fast carbohydrate on an empty stomach is the standard OGTT load.
  const ogtt = run('ogtt', [
    {
      id: 'ogtt',
      type: 'meal',
      label: 'Glucose load',
      timeMin: 360,
      durationMin: 5,
      mealCarbG: 75,
      mealGlycemicIndex: 100,
      mealFatG: 0,
      mealProteinG: 0,
      mealWaterMl: 300,
    } as TimelineEvent,
  ]);

  const value = (minsAfter: number) => at(ogtt, 360 + minsAfter).vitals.metab;

  it('peaks, clears and returns to baseline on the clinical schedule', () => {
    const fasting = at(ogtt, 355).vitals.metab;
    expectInRange('fasting glucose', fasting.glucoseMgDl, 70, 99); // ADA normal
    expectInRange('fasting insulin', fasting.insulinUUmL, 2, 20);

    // Normal tolerance: peak 120-180 mg/dL somewhere in the first hour
    const peak = Math.max(...[15, 30, 45, 60].map((m) => value(m).glucoseMgDl));
    expectInRange('OGTT peak glucose', peak, 120, 185);
    // 2 h value under 140 mg/dL is the diagnostic cut-off for normal tolerance
    expectInRange('OGTT 2 h glucose', value(120).glucoseMgDl, 70, 140);
    // and by 4 h a healthy subject is back near baseline
    expectInRange('OGTT 4 h glucose', value(240).glucoseMgDl, 65, 105);

    // Insulin peaks after glucose and reaches 40-150 µU/mL for a 75 g load
    const insulinPeak = Math.max(...[15, 30, 45, 60, 90].map((m) => value(m).insulinUUmL));
    expectInRange('OGTT peak insulin', insulinPeak, 40, 160);
    expect(value(240).insulinUUmL).toBeLessThan(insulinPeak * 0.5);
  });

  it('suppresses lipolysis and ketogenesis while insulin is high, and restores them after', () => {
    const fasted = at(ogtt, 355).vitals.metab;
    const fed = value(60);
    expect(fed.ffaMmolL).toBeLessThan(fasted.ffaMmolL);
    expect(fed.glucagonPgMl).toBeLessThan(fasted.glucagonPgMl);
    // Carbohydrate oxidation takes over the fuel mix, lifting RER towards 1.0
    expect(at(ogtt, 420).vitals.resp.respiratoryExchangeRatio).toBeGreaterThan(
      at(ogtt, 355).vitals.resp.respiratoryExchangeRatio,
    );
  });

  it('grades the response by glycaemic load across real meals', () => {
    const boba = run('gl-boba', [meal('dessert_boba', 360)]); // 92 g carb at GI 85
    const salad = run('gl-salad', [meal('salad_chicken', 360)]); // 46 g carb at GI 50, 14 g fibre
    expect(boba.summary.peakGlucoseMgDl).toBeGreaterThan(salad.summary.peakGlucoseMgDl);
    // Neither should leave the physiological envelope for a healthy subject
    expectInRange('boba peak', boba.summary.peakGlucoseMgDl, 110, 190);
    expectInRange('salad peak', salad.summary.peakGlucoseMgDl, 95, 140);
    // A healthy person never goes truly hypoglycaemic after a meal
    expect(boba.summary.minGlucoseMgDl).toBeGreaterThan(54);
    expect(salad.summary.minGlucoseMgDl).toBeGreaterThan(60);
  });
});

describe('Gastric emptying follows the caloric-delivery rule', () => {
  function halfEmptyingMin(res: SimulationResult, mealMin: number): number {
    let peak = 0;
    let peakMin = mealMin;
    for (let m = mealMin; m <= mealMin + 90; m += STEP_MINUTES) {
      const fill = at(res, m).organs.stomachFillPct;
      if (fill > peak) {
        peak = fill;
        peakMin = m;
      }
    }
    for (let m = peakMin; m <= mealMin + 600; m += STEP_MINUTES) {
      if (at(res, m).organs.stomachFillPct <= peak / 2) return m - mealMin;
    }
    return Number.POSITIVE_INFINITY;
  }

  it('empties a fatty meal far more slowly than a light one', () => {
    const fatty = run('ge-fat', [meal('samgyeopsal_soju', 360)]); // 58 g fat
    const light = run('ge-light', [meal('warm_water_probiotic', 360)]); // 4 g fat
    const tHalfFat = halfEmptyingMin(fatty, 360);
    const tHalfLight = halfEmptyingMin(light, 360);

    // Scintigraphic t½ : light/liquid meals 20-60 min, high-fat solids 90-240 min
    expectInRange('light meal t½ min', tHalfLight, 15, 90);
    expectInRange('fatty meal t½ min', tHalfFat, 75, 260);
    expect(tHalfFat).toBeGreaterThan(tHalfLight + 30);
  });

  it('holds caloric delivery to the duodenum near its regulated set point', () => {
    const res = run('ge-rate', [meal('korean_bibimbap', 360)]);
    const rates: number[] = [];
    for (let m = 390; m <= 540; m += STEP_MINUTES) {
      rates.push(at(res, m).vitals.gi.gastricEmptyKcalPerMin);
    }
    const mean = rates.reduce((a, b) => a + b, 0) / rates.length;
    // Healthy duodenal delivery is regulated to roughly 1-4 kcal/min
    expectInRange('mean kcal/min delivered', mean, 1, 4.5);
  });

  it('releases bile in proportion to the fat load', () => {
    const fatty = run('bile-fat', [meal('samgyeopsal_soju', 360)]);
    const lean = run('bile-lean', [meal('warm_water_probiotic', 360)]);
    const ejection = (r: SimulationResult) =>
      100 - Math.min(...[30, 60, 90, 120].map((m) => at(r, 360 + m).vitals.gi.bileAcidPoolPct));
    // Gallbladder ejection fraction after a fatty meal is normally >50%; a near fat-free
    // meal produces only a token contraction.
    expect(ejection(fatty)).toBeGreaterThan(45);
    expect(ejection(lean)).toBeLessThan(ejection(fatty) - 15);
    expect(Math.max(...[30, 60].map((m) => at(fatty, 360 + m).vitals.gi.cckRelative))).toBeGreaterThan(
      Math.max(...[30, 60].map((m) => at(lean, 360 + m).vitals.gi.cckRelative)) + 20,
    );
  });
});

describe('Ethanol kinetics follow Widmark and ALDH2 genetics', () => {
  const soju = run('etoh', [meal('samgyeopsal_soju', 360)]); // 28 g ethanol with food

  it('peaks and clears at the measured whole-body rate', () => {
    // Widmark ceiling: C = A /(r · W) = 28 /(0.68 · 70) = 0.059 %BAC with no elimination and
    // no food; eaten with a fatty meal the observed peak is roughly half to two-thirds of it.
    expectInRange('peak BAC %', soju.summary.peakBloodAlcoholPct, 0.02, 0.055);

    const series = soju.steps
      .map((s, i) => ({ min: i * STEP_MINUTES, bac: s.vitals.metab.bloodAlcoholPct }))
      .filter((p) => p.min >= 360);
    const peak = series.reduce((a, b) => (b.bac > a.bac ? b : a));
    // Absorption peak lands 30-120 min after drinking when taken with food
    expectInRange('time to peak BAC min', peak.min - 360, 25, 150);

    // Elimination is zero-order: 0.10-0.20 g/L per hour, i.e. 0.010-0.020 %BAC per hour
    // Measured over the hour *after* absorption has finished, so residual uptake from the
    // gut is not netting off against elimination.
    const postAbsorptive = series.find((p) => p.min === peak.min + 60);
    const anHourOn = series.find((p) => p.min === peak.min + 120);
    expect(postAbsorptive).toBeDefined();
    expect(anHourOn).toBeDefined();
    const perHour = (postAbsorptive as { bac: number }).bac - (anHourOn as { bac: number }).bac;
    expectInRange('%BAC cleared per hour', perHour, 0.008, 0.022);
    expectInRange('hours to sober', soju.summary.hoursToSoberH, 1, 6);
  });

  it('separates ALDH2 genotypes the way the flushing phenotype does', () => {
    const peakAcet = (activity: UserProfile['aldh2']) => {
      const r = run(
        `aldh2-${activity}`,
        [meal('samgyeopsal_soju', 360)],
        {},
        { ...DEFAULT_USER_PROFILE, aldh2: activity },
      );
      return Math.max(...r.steps.map((s) => s.vitals.metab.acetaldehydeUmolL));
    };
    const normal = peakAcet('normal');
    const intermediate = peakAcet('intermediate');
    const deficient = peakAcet('deficient');

    // Wild-type holds acetaldehyde near a few µmol/L; ALDH2*1/*2 heterozygotes reach the
    // mid-teens to twenties; *2/*2 homozygotes several times that.
    expectInRange('ALDH2 normal peak', normal, 1, 8);
    expectInRange('ALDH2 heterozygote peak', intermediate, 10, 30);
    expect(deficient).toBeGreaterThan(intermediate * 1.8);

    const flush = (activity: UserProfile['aldh2']) =>
      run(
        `flush-${activity}`,
        [meal('samgyeopsal_soju', 360)],
        {},
        { ...DEFAULT_USER_PROFILE, aldh2: activity },
      ).steps.reduce((m, s) => Math.max(m, s.vitals.thermal.facialFlushPct), 0);
    expect(flush('deficient')).toBeGreaterThan(flush('normal') + 15);
  });
});

describe('Circadian and sleep regulation', () => {
  const res = run('circadian');

  it('puts the temperature nadir before waking and the peak in the late afternoon', () => {
    let coldest = { t: '', c: 99 };
    let hottest = { t: '', c: 0 };
    for (const s of res.steps) {
      const c = s.vitals.thermal.coreTempC;
      if (c < coldest.c) coldest = { t: s.clockLabel, c };
      if (c > hottest.c) hottest = { t: s.clockLabel, c };
    }
    const hour = (label: string) => Number(label.slice(0, 2));
    expect(hour(coldest.t)).toBeGreaterThanOrEqual(2);
    expect(hour(coldest.t)).toBeLessThanOrEqual(7);
    expect(hour(hottest.t)).toBeGreaterThanOrEqual(14);
    expect(hour(hottest.t)).toBeLessThanOrEqual(21);
    // The circadian amplitude of core temperature is a few tenths of a degree
    expectInRange('circadian temperature swing', hottest.c - coldest.c, 0.3, 1.2);
  });

  it('reproduces the cortisol awakening response and the evening melatonin rise', () => {
    const waking = atClock(res, 7).vitals.neuro.cortisolNmolL;
    const afternoon = atClock(res, 16).vitals.neuro.cortisolNmolL;
    const midnight = atClock(res, 0).vitals.neuro.cortisolNmolL;
    // Morning peak 300-700 nmol/L falling to a late-evening trough under 150
    expectInRange('morning cortisol', waking, 250, 700);
    expect(afternoon).toBeLessThan(waking);
    expect(midnight).toBeLessThan(afternoon);
    expectInRange('midnight cortisol', midnight, 20, 180);

    const evening = atClock(res, 22).vitals.neuro.melatoninPgMl;
    const noon = atClock(res, 12).vitals.neuro.melatoninPgMl;
    expect(noon).toBeLessThan(10); // daytime melatonin is near zero
    expect(evening).toBeGreaterThan(noon + 10); // DLMO has passed by 22:00
  });

  it('builds sleep pressure across the day and discharges it overnight', () => {
    const morning = atClock(res, 8).vitals.neuro.sleepPressure;
    const night = atClock(res, 23).vitals.neuro.sleepPressure;
    const afterSleep = atClock(res, 5).vitals.neuro.sleepPressure;
    expect(night).toBeGreaterThan(morning);
    expect(afterSleep).toBeLessThan(night);
    for (const s of res.steps) {
      expectInRange('KSS', s.vitals.neuro.kssScore, 1, 9);
      expectInRange('reaction time ms', s.vitals.neuro.reactionTimeMs, 180, 800);
    }
  });

  it('clears caffeine with a half-life of about five hours', () => {
    const coffee = run('caffeine', [
      { id: 'c', type: 'caffeine', label: 'Coffee', timeMin: 120, durationMin: 10, caffeineMg: 200 },
    ]);
    const occupancy = (m: number) => at(coffee, m).vitals.neuro.caffeineOccupancyPct;
    const peakMin = [150, 165, 180, 195, 210, 240].reduce((a, b) =>
      occupancy(b) > occupancy(a) ? b : a,
    );
    // Plasma caffeine peaks 30-90 min after an oral dose
    expectInRange('time to peak caffeine', peakMin - 120, 25, 100);
    const peak = occupancy(peakMin);
    // Receptor occupancy is a saturating function of plasma concentration, so it decays more
    // slowly than the drug itself: one plasma half-life (~5 h) leaves most of the blockade in
    // place, and it takes roughly two before occupancy has halved. Both are asserted so the
    // test still pins the clearance rate rather than merely its direction.
    expectInRange('occupancy left after 5 h', occupancy(peakMin + 300) / peak, 0.55, 0.9);
    expectInRange('occupancy left after 10 h', occupancy(peakMin + 600) / peak, 0.2, 0.6);
    // and it holds alertness up: sleepiness that evening is lower than without it
    const plain = run('no-caffeine');
    expect(atClock(coffee, 21).vitals.neuro.kssScore).toBeLessThanOrEqual(
      atClock(plain, 21).vitals.neuro.kssScore,
    );
  });
});

describe('Exercise, thermoregulation and environment', () => {
  it('mounts a proportionate cardiorespiratory response to activity', () => {
    const walk = run('walk', [
      { id: 'w', type: 'movement', label: 'Walk', timeMin: 420, durationMin: 40, movementPulse: 0.8 },
    ]);
    const rest = atClock(walk, 12).vitals;
    const work = at(walk, 450).vitals;

    expect(work.cardio.heartRateBpm).toBeGreaterThan(rest.cardio.heartRateBpm + 15);
    expect(work.cardio.heartRateBpm).toBeLessThan(
      computeBodyComposition(DEFAULT_USER_PROFILE).hrMaxBpm,
    );
    expect(work.cardio.cardiacOutputLMin).toBeGreaterThan(rest.cardio.cardiacOutputLMin + 1.5);
    expect(work.resp.minuteVentilationLMin).toBeGreaterThan(rest.resp.minuteVentilationLMin + 4);
    // Ventilation stays coupled to CO2 production, so PaCO2 is defended during steady work
    expectInRange('exercise PaCO2', work.resp.paCo2MmHg, 33, 45);
    expectInRange('exercise SpO2', work.resp.spo2Pct, 93, 100);
    expect(work.thermal.coreTempC).toBeGreaterThan(rest.thermal.coreTempC);
    expect(work.thermal.coreTempC).toBeLessThan(39);
    // Recovery: heart rate returns towards rest within half an hour of stopping
    expect(at(walk, 490).vitals.cardio.heartRateBpm).toBeLessThan(
      work.cardio.heartRateBpm - 10,
    );
  });

  it('defends core temperature differently in heat, humidity and cold', () => {
    const hot = run('hot', [], { ambientTempC: 34, relativeHumidityPct: 75 });
    const mild = run('mild', [], { ambientTempC: 22, relativeHumidityPct: 45 });
    const cold = run('cold', [], { ambientTempC: 8, relativeHumidityPct: 45, clothingClo: 1.0 });

    const pick = (r: SimulationResult) => atClock(r, 15).vitals.thermal;
    expect(pick(hot).sweatRateGMin).toBeGreaterThan(pick(mild).sweatRateGMin);
    expect(pick(hot).skinBloodFlowPct).toBeGreaterThan(pick(mild).skinBloodFlowPct);
    expect(pick(hot).skinTempC).toBeGreaterThan(pick(mild).skinTempC);
    expect(pick(cold).skinTempC).toBeLessThan(pick(mild).skinTempC);
    expect(pick(cold).shiveringPct).toBeGreaterThanOrEqual(pick(mild).shiveringPct);

    // Core temperature is the regulated variable: it moves far less than the load does
    for (const r of [hot, mild, cold]) {
      for (const s of r.steps) expectInRange('core temp under load', s.vitals.thermal.coreTempC, 35.8, 38.5);
    }
    // Humid heat blunts evaporative cooling, so the same sweat buys less heat loss
    const humid = run('humid', [], { ambientTempC: 34, relativeHumidityPct: 95 });
    expect(atClock(humid, 15).vitals.thermal.coreTempC).toBeGreaterThan(
      atClock(hot, 15).vitals.thermal.coreTempC - 0.01,
    );
  });

  it('desaturates with altitude by the amount the alveolar gas equation predicts', () => {
    const seaLevel = run('sea', [], { altitudeM: 0 });
    const mountain = run('alt', [], { altitudeM: 3000 });
    const low = atClock(seaLevel, 12).vitals.resp;
    const high = atClock(mountain, 12).vitals.resp;
    expectInRange('sea-level SpO2', low.spo2Pct, 95, 100);
    // At 3000 m barometric pressure is ~700 hPa and resting SpO2 falls to the high 80s/low 90s
    expectInRange('3000 m SpO2', high.spo2Pct, 85, 95);
    expect(high.paO2MmHg).toBeLessThan(low.paO2MmHg - 15);
    // Hypoxic ventilatory drive lowers PaCO2
    expect(high.paCo2MmHg).toBeLessThanOrEqual(low.paCo2MmHg);
  });
});

describe('Spinal loading follows the Nachemson/Wilke pressure ladder', () => {
  it('ranks postures by disc pressure the way in-vivo measurements do', () => {
    const upright = run('spine-stand', [
      { id: 'p', type: 'posture', label: 'Upright', timeMin: 180, durationMin: 300, neckAngleDeg: 5, slouchFactor: 0.05 },
    ]);
    const seated = run('spine-sit', [
      { id: 'p', type: 'posture', label: 'Seated', timeMin: 180, durationMin: 300, neckAngleDeg: 15, slouchFactor: 0.3 },
    ]);
    const slouched = run('spine-slouch', [
      { id: 'p', type: 'posture', label: 'Slouched', timeMin: 180, durationMin: 300, neckAngleDeg: 45, slouchFactor: 0.95 },
    ]);
    const pressure = (r: SimulationResult) => at(r, 300).vitals.msk.discPressureMPa;

    expect(pressure(upright)).toBeLessThan(pressure(seated));
    expect(pressure(seated)).toBeLessThan(pressure(slouched));
    // Wilke's in-vivo L4/L5 range: ~0.5 MPa standing, ~0.5-0.8 sitting, ~1.1-1.8 slouched
    expectInRange('standing disc pressure MPa', pressure(upright), 0.3, 0.8);
    expectInRange('slouched disc pressure MPa', pressure(slouched), 0.8, 2.3);

    // Forward head posture multiplies the cervical moment several-fold
    const neckMoment = (r: SimulationResult) => at(r, 300).vitals.msk.cervicalMomentNm;
    expect(neckMoment(slouched)).toBeGreaterThan(neckMoment(upright) * 2.5);
    expectInRange('cervical extensor force N', at(slouched, 300).vitals.msk.cervicalExtensorForceN, 40, 450);
  });

  it('loses and recovers stature over the day like a real spine', () => {
    const res = run('stature', [
      { id: 'p', type: 'posture', label: 'Desk', timeMin: 60, durationMin: 840, neckAngleDeg: 25, slouchFactor: 0.5 },
    ]);
    // Diurnal variation in standing height is roughly 15-20 mm, most of it recovered in bed
    expectInRange('peak stature loss mm', res.summary.staturalLossMm, 8, 25);
    const beforeBed = atClock(res, 22).vitals.msk.staturalLossMm;
    const onWaking = atClock(res, 5).vitals.msk.staturalLossMm;
    expect(onWaking).toBeLessThan(beforeBed * 0.6);
  });

  it('fatigues and recovers muscle according to the three-compartment model', () => {
    const sustained = run('fatigue', [
      { id: 'p', type: 'posture', label: 'Static', timeMin: 180, durationMin: 420, neckAngleDeg: 26, slouchFactor: 0.45 },
    ]);
    const withBreaks = run('breaks', [
      { id: 'p', type: 'posture', label: 'Static', timeMin: 180, durationMin: 420, neckAngleDeg: 26, slouchFactor: 0.45 },
      { id: 'm1', type: 'movement', label: 'Break', timeMin: 300, durationMin: 10, movementPulse: 0.6 },
      { id: 'm2', type: 'movement', label: 'Break', timeMin: 420, durationMin: 10, movementPulse: 0.6 },
      { id: 'm3', type: 'movement', label: 'Break', timeMin: 540, durationMin: 10, movementPulse: 0.6 },
    ]);
    expect(withBreaks.summary.peakTrapeziusFatiguePct).toBeLessThan(
      sustained.summary.peakTrapeziusFatiguePct,
    );
    // Fatigue accumulates monotonically while the load is held unbroken
    const early = at(sustained, 240).vitals.msk.trapeziusFatiguePct;
    const late = at(sustained, 560).vitals.msk.trapeziusFatiguePct;
    expect(late).toBeGreaterThan(early);
    for (const s of sustained.steps) {
      expectInRange('trapezius fatigue', s.vitals.msk.trapeziusFatiguePct, 0, 100);
      expectInRange('ischemia risk', s.vitals.msk.ischemiaRiskPct, 0, 100);
    }
    // Overnight rest clears most of the accumulated fatigue
    expect(atClock(sustained, 5).vitals.msk.trapeziusFatiguePct).toBeLessThan(late * 0.5);
  });
});

describe('Fluid, electrolyte and renal handling', () => {
  it('matches urine output to water intake', () => {
    const dry = run('dry');
    const wet = run('wet', [
      { id: 'w1', type: 'water', label: 'Water', timeMin: 360, durationMin: 5, waterMl: 600 },
      { id: 'w2', type: 'water', label: 'Water', timeMin: 540, durationMin: 5, waterMl: 600 },
      { id: 'w3', type: 'water', label: 'Water', timeMin: 720, durationMin: 5, waterMl: 600 },
    ]);
    // 1.8 L of extra intake does not become 1.8 L of extra urine: the water-restricted
    // subject is running a deficit the kidney is defending, so part of the drink replaces it.
    expect(wet.summary.urineOutputMl).toBeGreaterThan(dry.summary.urineOutputMl + 600);
    expectInRange('water-restricted urine mL', dry.summary.urineOutputMl, 400, 900);
    expectInRange('well-hydrated urine mL', wet.summary.urineOutputMl, 900, 2600);
    // Drinking dilutes plasma and suppresses ADH and thirst
    expect(atClock(wet, 14).vitals.renal.plasmaOsmolalityMOsm).toBeLessThan(
      atClock(dry, 14).vitals.renal.plasmaOsmolalityMOsm,
    );
    expect(atClock(wet, 14).vitals.renal.adhRelative).toBeLessThan(
      atClock(dry, 14).vitals.renal.adhRelative,
    );
    // Compared mid-afternoon: by the end of a 24 h day both subjects have gone a whole
    // night without drinking, so the daily peak says nothing about their intake.
    expect(atClock(wet, 16).vitals.renal.thirstScore).toBeLessThan(
      atClock(dry, 16).vitals.renal.thirstScore,
    );
    expect(wet.summary.minHydrationPct).toBeGreaterThan(dry.summary.minHydrationPct);
    // A day with no fluid at all costs 1-2% of body mass and concentrates the urine hard,
    // but a healthy kidney still defends plasma sodium inside its reference range.
    expectInRange('dry-day hydration index', dry.summary.minHydrationPct, 75, 95);
    expectInRange('well-hydrated index', wet.summary.minHydrationPct, 93, 100);
    expectInRange('dry-day urine osmolality', atClock(dry, 16).vitals.renal.urineOsmolalityMOsm, 700, 1250);
    // Urine concentration moves the opposite way to volume
    expect(atClock(wet, 14).vitals.renal.urineOsmolalityMOsm).toBeLessThan(
      atClock(dry, 14).vitals.renal.urineOsmolalityMOsm,
    );
  });

  it('retains water against a salt load without breaching the sodium reference range', () => {
    const salty = run('salty', [meal('ramen_spicy', 360)]); // ~1950 mg sodium
    const bland = run('bland', [meal('salad_chicken', 360)]); // ~420 mg sodium
    expect(atClock(salty, 14).vitals.renal.sodiumExcessMg).toBeGreaterThan(
      atClock(bland, 14).vitals.renal.sodiumExcessMg + 300,
    );
    expect(peakOf(salty, (s) => s.vitals.renal.edemaIndex)).toBeGreaterThan(
      peakOf(bland, (s) => s.vitals.renal.edemaIndex),
    );
    expect(peakOf(salty, (s) => s.vitals.renal.thirstScore)).toBeGreaterThan(
      peakOf(bland, (s) => s.vitals.renal.thirstScore),
    );
    // Plasma sodium itself is defended: it barely moves
    for (const s of salty.steps) expectInRange('plasma sodium', s.vitals.renal.sodiumMmolL, 134, 146);
  });

  it('fills and empties the bladder within its physiological capacity', () => {
    const res = run('bladder', [
      { id: 'w', type: 'water', label: 'Water', timeMin: 360, durationMin: 5, waterMl: 750 },
    ]);
    const body = computeBodyComposition(DEFAULT_USER_PROFILE);
    let sawFilling = false;
    for (const s of res.steps) {
      expectInRange('bladder volume', s.vitals.renal.bladderVolumeMl, 0, body.bladderCapacityMl);
      expectInRange('urge', s.vitals.renal.bladderUrgePct, 0, 100);
      if (s.vitals.renal.bladderVolumeMl > 200) sawFilling = true;
    }
    expect(sawFilling).toBe(true);
  });
});

describe('Numerical integrity', () => {
  const scenarios: Array<[string, TimelineEvent[]]> = [
    ['empty', []],
    ['ramen', [meal('ramen_spicy', 360)]],
    ['pork', [meal('samgyeopsal_soju', 1140)]],
    ['stacked', [
      meal('korean_bibimbap', 420),
      meal('spicy_tteokbokki', 780),
      meal('dessert_boba', 900),
      { id: 'c', type: 'caffeine', label: 'Coffee', timeMin: 120, durationMin: 10, caffeineMg: 240 },
      { id: 'p', type: 'posture', label: 'Desk', timeMin: 150, durationMin: 540, neckAngleDeg: 38, slouchFactor: 0.7 },
      { id: 'm', type: 'movement', label: 'Gym', timeMin: 1000, durationMin: 45, movementPulse: 0.9 },
      { id: 's', type: 'stress', label: 'Deadline', timeMin: 600, durationMin: 180, stressLevel: 0.85 },
    ]],
  ];

  it.each(scenarios)('emits 289 finite, well-ordered steps for the %s day', (_name, events) => {
    const res = run(`integrity-${_name}`, events);
    expect(res.steps).toHaveLength(289);

    res.steps.forEach((step, index) => {
      expect(step.timeMin).toBe(index * STEP_MINUTES);
      const walk = (value: unknown, path: string): void => {
        if (typeof value === 'number') {
          expect(Number.isFinite(value), `${path} = ${value}`).toBe(true);
        } else if (value && typeof value === 'object') {
          for (const [k, v] of Object.entries(value)) walk(v, `${path}.${k}`);
        }
      };
      walk(step, `step@${step.clockLabel}`);
    });
    walkFinite(res.summary, 'summary');
    walkFinite(res.longTerm, 'longTerm');
  });

  it('is deterministic', () => {
    const a = run('det', [meal('ramen_spicy', 360)]);
    const b = run('det', [meal('ramen_spicy', 360)]);
    // computeTimeMs is wall-clock, so compare everything else
    expect(JSON.stringify({ ...a.summary, computeTimeMs: 0 })).toBe(
      JSON.stringify({ ...b.summary, computeTimeMs: 0 }),
    );
    expect(JSON.stringify(a.steps)).toBe(JSON.stringify(b.steps));
  });

  it('stays in range across the whole plausible profile space', () => {
    const profiles: UserProfile[] = [
      { ...DEFAULT_USER_PROFILE, age: 19, weightKg: 52, heightCm: 160, sex: 'female', fitnessLevel: 'athlete' },
      { ...DEFAULT_USER_PROFILE, age: 78, weightKg: 95, heightCm: 182, sex: 'male', fitnessLevel: 'sedentary' },
      { ...DEFAULT_USER_PROFILE, age: 45, weightKg: 110, heightCm: 168, sex: 'female', fitnessLevel: 'sedentary' },
      { ...DEFAULT_USER_PROFILE, age: 30, weightKg: 48, heightCm: 150, sex: 'female', fitnessLevel: 'average' },
    ];
    for (const profile of profiles) {
      const res = runSimulation(
        profile,
        scenario('profile-sweep', [meal('ramen_spicy', 360), meal('samgyeopsal_soju', 1080)]),
      );
      const tag = `${profile.age}y ${profile.sex} ${profile.weightKg}kg`;
      for (const s of res.steps) {
        expectInRange(`${tag} HR`, s.vitals.cardio.heartRateBpm, 38, 190);
        // The sweep deliberately includes profiles that are hypertensive in life — a 78
        // year old 95 kg sedentary man runs a mean arterial pressure near 105 and peaks
        // above 125 after a salty meal and alcohol. This bound is here to catch divergence
        // and absurdity, not to insist every body in the space is normotensive.
        expectInRange(`${tag} MAP`, s.vitals.cardio.meanArterialPressureMmHg, 60, 135);
        expectInRange(`${tag} SpO2`, s.vitals.resp.spo2Pct, 88, 100);
        expectInRange(`${tag} pH`, s.vitals.resp.arterialPh, 7.25, 7.55);
        expectInRange(`${tag} glucose`, s.vitals.metab.glucoseMgDl, 50, 260);
        expectInRange(`${tag} core temp`, s.vitals.thermal.coreTempC, 35.5, 39);
        expectInRange(`${tag} sodium`, s.vitals.renal.sodiumMmolL, 130, 150);
      }
      // Calibration must agree with the body model it is handed
      const cal = calibrateProfile(profile);
      expect(cal.body?.bmrKcalDay).toBeCloseTo(computeBodyComposition(profile).bmrKcalDay, 3);
    }
  });
});

function walkFinite(value: unknown, path: string): void {
  if (typeof value === 'number') {
    expect(Number.isFinite(value), `${path} = ${value}`).toBe(true);
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => walkFinite(v, `${path}[${i}]`));
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) walkFinite(v, `${path}.${k}`);
  }
}
