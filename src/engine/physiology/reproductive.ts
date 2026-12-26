import { clamp01, clampNum } from './body';

/**
 * The ovarian cycle, and the rest of the body underneath it.
 *
 * A model that cannot do this cannot simulate half of real bodies. The two hormones are not
 * a reproductive sideshow: progesterone is a respiratory stimulant that resets the PaCO2 the
 * brainstem defends, it moves the hypothalamic temperature set-point by three to five tenths
 * of a degree, and it competes with aldosterone at the mineralocorticoid receptor. Oestradiol
 * changes insulin sensitivity and vascular tone. Every one of those lands on a system this
 * engine already models, which is why the cycle is wired through them rather than reported
 * on its own.
 *
 * Day 1 is the first day of bleeding. Ovulation is placed by counting back from the next
 * period rather than forward from the last, because the luteal phase is the part that holds
 * its length at about fourteen days while the follicular phase is what varies between people.
 */

export type CyclePhase = 'menstrual' | 'follicular' | 'ovulatory' | 'luteal';

export interface ReproductiveState {
  active: boolean;
  cycleDay: number;
  phase: CyclePhase;
  /** Oestradiol (pg/mL): ~30 early follicular, ~300 at the pre-ovulatory peak. */
  oestradiol: number;
  /** Progesterone (ng/mL): <1 follicular, 10-20 at the mid-luteal peak. */
  progesterone: number;
  /** 0 ~ 1 of the luteal hormonal state, which is what most of the body responds to. */
  luteal01: number;
}

export interface ReproductiveParams {
  /** Whole cycle length in days; the luteal half is held at 14 and the rest flexes. */
  cycleLengthDays: number;
  /** Day of the cycle at the start of the simulated day, 1-based. */
  startDay: number;
}

const LUTEAL_DAYS = 14;

/** A bump of unit height centred on `centre`, `width` days wide either side. */
function bump(day: number, centre: number, width: number): number {
  const z = (day - centre) / width;
  return Math.exp(-z * z);
}

export function createReproductiveState(
  active: boolean,
  p: ReproductiveParams,
): ReproductiveState {
  const st: ReproductiveState = {
    active,
    cycleDay: p.startDay,
    phase: 'follicular',
    oestradiol: 40,
    progesterone: 0.3,
    luteal01: 0,
  };
  if (active) updateHormones(st, p);
  return st;
}

function updateHormones(st: ReproductiveState, p: ReproductiveParams): void {
  const len = clampNum(p.cycleLengthDays, 21, 40);
  const day = ((st.cycleDay - 1) % len + len) % len + 1;
  st.cycleDay = day;
  const ovulation = len - LUTEAL_DAYS;

  // Oestradiol: a low follicular plateau, the pre-ovulatory surge that triggers ovulation,
  // and a second, smaller luteal rise from the corpus luteum.
  st.oestradiol = clampNum(
    32 +
      18 * clamp01((day - 2) / Math.max(1, ovulation - 3)) +
      250 * bump(day, ovulation - 1, 1.9) +
      95 * bump(day, ovulation + 7, 4.2),
    18,
    420,
  );

  // Progesterone: flat and negligible until the corpus luteum forms, a broad mid-luteal
  // peak, then collapse, and it is that collapse that brings on the bleeding.
  st.progesterone = clampNum(0.25 + 15.5 * bump(day, ovulation + 7, 4.0), 0.1, 22);

  // Most of the body responds to progesterone rather than to the phase label.
  st.luteal01 = clamp01((st.progesterone - 1.2) / 9);

  st.phase =
    day <= 5 ? 'menstrual'
    : day < ovulation - 1 ? 'follicular'
    : day <= ovulation + 1 ? 'ovulatory'
    : 'luteal';
}

export function stepReproductive(
  st: ReproductiveState,
  p: ReproductiveParams,
  elapsedMinutes: number,
): void {
  if (!st.active) return;
  // A day of simulation is a day of the cycle; the hormones are resolved from the day rather
  // than integrated, because nothing here has a time constant shorter than hours.
  st.cycleDay = p.startDay + Math.floor(elapsedMinutes / 1440);
  updateHormones(st, p);
}

/**
 * The luteal rise in the hypothalamic temperature set-point: three to five tenths of a
 * degree, held until progesterone withdraws. It is the whole basis of tracking a cycle by
 * waking temperature, and it is a set-point shift, not a failure to lose heat -- the body
 * defends the higher value and shivers if it is cooled below it.
 */
export function lutealTempOffsetC(st: ReproductiveState): number {
  return st.active ? 0.42 * st.luteal01 : 0;
}

/**
 * Progesterone is a respiratory stimulant, acting on the central chemoreceptors. The PaCO2 a
 * woman defends in the luteal phase is three to four mmHg lower than in the follicular, and
 * the kidney answers by letting bicarbonate go, so the pH barely moves. The same mechanism,
 * far larger, is why pregnancy runs at a PaCO2 near 30.
 */
export function progesteroneVentilatoryDrive(st: ReproductiveState): number {
  // 2.6 rather than the 3 to 4 mmHg the luteal fall actually measures, because the
  // bicarbonate the kidney lets go of in answer lowers the defended value again by about a
  // third as much. The observed fall is the sum of the two.
  return st.active ? 2.6 * st.luteal01 : 0;
}

/**
 * Progesterone competes with aldosterone at the mineralocorticoid receptor, so it is
 * natriuretic on its own. What is actually observed is mild fluid retention, because the
 * loss of sodium provokes a compensating rise in aldosterone that overshoots.
 */
export function lutealFluidRetention(st: ReproductiveState): number {
  return st.active ? st.luteal01 : 0;
}

/**
 * Insulin sensitivity falls in the luteal phase by roughly a tenth, which is enough to show
 * up in a glucose tolerance test and enough to matter to anyone managing diabetes.
 */
export function cycleInsulinSensitivity(st: ReproductiveState): number {
  return st.active ? 1 - 0.11 * st.luteal01 : 1;
}

/**
 * Sleep is measurably worse in the luteal phase: less slow-wave sleep, more awakenings, and
 * a lower efficiency, with the warmer core temperature part of the reason.
 */
export function lutealSleepPenalty(st: ReproductiveState): number {
  return st.active ? 0.5 * st.luteal01 : 0;
}
