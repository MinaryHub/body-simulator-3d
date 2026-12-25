import { useMemo } from 'react';
import type { BioStepState, SleepStage } from '../../types/simulator';

interface HypnogramProps {
  steps: BioStepState[];
  activeMinute: number;
  onSelectTime: (min: number) => void;
}

/** Stage order runs top to bottom the way a clinical hypnogram is drawn: wake at the top. */
const ROWS: Array<{ stage: SleepStage; label: string; color: string }> = [
  { stage: 'wake', label: '각성', color: '#f87171' },
  { stage: 'rem', label: 'REM', color: '#c084fc' },
  { stage: 'n1', label: 'N1', color: '#7dd3fc' },
  { stage: 'n2', label: 'N2', color: '#38bdf8' },
  { stage: 'n3', label: 'N3', color: '#2563eb' },
];

/**
 * The night as a sleep laboratory would chart it: one row per stage, time along the x axis,
 * so the ultradian cycles, the front-loaded deep sleep and any fragmentation are visible at
 * a glance instead of only as totals.
 */
export const Hypnogram = ({ steps, activeMinute, onSelectTime }: HypnogramProps) => {
  const night = useMemo(() => steps.filter((s) => s.isSleeping), [steps]);

  const summary = useMemo(() => {
    if (night.length === 0) return null;
    const last = night[night.length - 1].vitals.neuro;
    return {
      n3: last.minutesInDeepSleep,
      rem: last.minutesInRem,
      awakenings: last.awakenings,
      efficiency: last.sleepEfficiencyPct,
      total: night.length * 5,
    };
  }, [night]);

  if (night.length === 0 || !summary) return null;

  const first = night[0].timeMin;
  const span = Math.max(1, night[night.length - 1].timeMin - first);
  const rowH = 15;
  const h = ROWS.length * rowH;

  return (
    <section className="ins-section">
      <div className="ins-sec-head">
        <h2>수면 구조 (Hypnogram)</h2>
        <span className="section-sub">
          {Math.floor(summary.total / 60)}시간 {summary.total % 60}분 · 효율 {summary.efficiency}% ·
          깊은수면 {summary.n3}분 · REM {summary.rem}분 · 각성 {summary.awakenings}회
        </span>
      </div>
      <svg
        className="hypnogram"
        viewBox={`0 0 100 ${h}`}
        preserveAspectRatio="none"
        role="img"
        aria-label="수면 단계 그래프"
      >
        {ROWS.map((row, ri) => (
          <g key={row.stage}>
            <line
              x1={0}
              x2={100}
              y1={ri * rowH + rowH / 2}
              y2={ri * rowH + rowH / 2}
              stroke="rgba(148,163,184,0.14)"
              strokeWidth={0.5}
            />
            {night.map((s) => {
              if (s.vitals.neuro.sleepStage !== row.stage) return null;
              const x = ((s.timeMin - first) / span) * 100;
              return (
                <rect
                  key={`${row.stage}-${s.timeMin}`}
                  x={x}
                  y={ri * rowH + 3}
                  width={Math.max(0.6, 100 / night.length)}
                  height={rowH - 6}
                  fill={row.color}
                  opacity={0.88}
                  onClick={() => onSelectTime(s.timeMin)}
                  style={{ cursor: 'pointer' }}
                />
              );
            })}
          </g>
        ))}
        {activeMinute >= first && activeMinute <= first + span && (
          <line
            x1={((activeMinute - first) / span) * 100}
            x2={((activeMinute - first) / span) * 100}
            y1={0}
            y2={h}
            stroke="#fbbf24"
            strokeWidth={0.7}
          />
        )}
      </svg>
      <div className="hypno-legend">
        {ROWS.map((r) => (
          <span key={r.stage}>
            <i style={{ background: r.color }} />
            {r.label}
          </span>
        ))}
      </div>
    </section>
  );
};
