import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, TrendingUp } from 'lucide-react';
import type { BioStepState, CascadeLogItem, LongTermProjection } from '../../types/simulator';

interface BioChartsProps {
  stepsA: BioStepState[];
  stepsB?: BioStepState[];
  compareEnabled: boolean;
  compareLabel: string;
  currentTimeMin: number;
  cascadeLogs: CascadeLogItem[];
  longTerm: LongTermProjection;
  onSelectTime: (min: number) => void;
}

type ChartTrack = 'organs' | 'musculoskeletal' | 'metabolic' | 'neuro';

const W = 680;
const H = 178;
const PAD = { top: 18, right: 16, bottom: 26, left: 42 };
const PLOT_W = W - PAD.left - PAD.right;
const PLOT_H = H - PAD.top - PAD.bottom;

function toX(timeMin: number): number {
  return PAD.left + (timeMin / 1440) * PLOT_W;
}

function toY(val: number, min: number, max: number): number {
  const clamped = Math.max(min, Math.min(max, val));
  return PAD.top + (1 - (clamped - min) / (max - min)) * PLOT_H;
}

function buildPath(
  steps: BioStepState[],
  getter: (s: BioStepState) => number,
  min: number,
  max: number,
): string {
  return steps
    .map((s, idx) => `${idx === 0 ? 'M' : 'L'}${toX(s.timeMin).toFixed(1)},${toY(getter(s), min, max).toFixed(1)}`)
    .join(' ');
}

export const BioCharts: React.FC<BioChartsProps> = ({
  stepsA,
  stepsB,
  compareEnabled,
  compareLabel,
  currentTimeMin,
  cascadeLogs,
  longTerm,
  onSelectTime,
}) => {
  const [track, setTrack] = useState<ChartTrack>('organs');

  const cursorX = toX(currentTimeMin);
  const yLabels =
    track === 'metabolic' ? [60, 90, 120, 150, 180] : [0, 25, 50, 75, 100];
  const minVal = track === 'metabolic' ? 60 : 0;
  const maxVal = track === 'metabolic' ? 180 : 100;

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * W;
    const ratio = Math.max(0, Math.min(1, (relX - PAD.left) / PLOT_W));
    onSelectTime(Math.round((ratio * 1440) / 5) * 5);
  };

  return (
    <div className="analytics-grid">
      {/* Multi-domain SVG Chart Card */}
      <section className="card chart-card" aria-label="다중 도메인 24시간 시뮬레이션 차트">
        <div className="chart-head">
          <div className="segmented" role="tablist" aria-label="차트 트랙 선택">
            <button
              id="tab-track-organs"
              role="tab"
              aria-selected={track === 'organs'}
              type="button"
              className={track === 'organs' ? 'is-active' : ''}
              onClick={() => setTrack('organs')}
            >
              장기 운동 · 혈류
            </button>
            <button
              id="tab-track-musc"
              role="tab"
              aria-selected={track === 'musculoskeletal'}
              type="button"
              className={track === 'musculoskeletal' ? 'is-active' : ''}
              onClick={() => setTrack('musculoskeletal')}
            >
              근골격 부하
            </button>
            <button
              id="tab-track-meta"
              role="tab"
              aria-selected={track === 'metabolic'}
              type="button"
              className={track === 'metabolic' ? 'is-active' : ''}
              onClick={() => setTrack('metabolic')}
            >
              혈당 · 카페인
            </button>
            <button
              id="tab-track-neuro"
              role="tab"
              aria-selected={track === 'neuro'}
              type="button"
              className={track === 'neuro' ? 'is-active' : ''}
              onClick={() => setTrack('neuro')}
            >
              집중력 · 각성
            </button>
          </div>

          <div className="chart-legend">
            {track === 'organs' && (
              <>
                <span className="lg-item"><i style={{ background: '#e45728' }} />위 팽만</span>
                <span className="lg-item"><i style={{ background: '#d99126' }} />소장 연동</span>
                <span className="lg-item"><i style={{ background: '#2f9e6f' }} />대장 연동</span>
                <span className="lg-item"><i style={{ background: '#9c2d3e' }} />간 부하</span>
                <span className="lg-item"><i style={{ background: '#0f6e8c' }} />내장혈류</span>
              </>
            )}
            {track === 'musculoskeletal' && (
              <>
                <span className="lg-item"><i style={{ background: '#cf2038' }} />경추</span>
                <span className="lg-item"><i style={{ background: '#e45728' }} />승모근</span>
                <span className="lg-item"><i style={{ background: '#0f6e8c' }} />요추</span>
              </>
            )}
            {track === 'metabolic' && (
              <>
                <span className="lg-item"><i style={{ background: '#0f6e8c' }} />혈당 (mg/dL)</span>
                <span className="lg-item"><i style={{ background: '#a06014' }} />활성 카페인 (상대 스케일)</span>
              </>
            )}
            {track === 'neuro' && (
              <>
                <span className="lg-item"><i style={{ background: '#1a7f64' }} />집중력</span>
                <span className="lg-item"><i style={{ background: '#e45728' }} />교감신경</span>
                <span className="lg-item"><i style={{ background: '#64748b' }} />졸음</span>
              </>
            )}
            {compareEnabled && stepsB && (
              <span className="lg-item lg-dash">점선: {compareLabel}</span>
            )}
          </div>
        </div>

        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="bio-svg"
          onClick={handleSvgClick}
          role="img"
          aria-label="24시간 생체 지표 그래프"
        >
          {/* Sleep shading */}
          <rect
            x={toX(1020)}
            y={PAD.top}
            width={toX(1440) - toX(1020)}
            height={PLOT_H}
            fill="#eef2f6"
          />

          {/* Reactive hypoglycemia zone on metabolic track */}
          {track === 'metabolic' && (
            <rect
              x={PAD.left}
              y={toY(90, 60, 180)}
              width={PLOT_W}
              height={toY(60, 60, 180) - toY(90, 60, 180)}
              fill="#df9e28"
              fillOpacity={0.09}
            />
          )}

          {/* Optimal Yerkes-Dodson arousal band on neuro track */}
          {track === 'neuro' && (
            <rect
              x={PAD.left}
              y={toY(68, 0, 100)}
              width={PLOT_W}
              height={toY(42, 0, 100) - toY(68, 0, 100)}
              fill="#1a7f64"
              fillOpacity={0.08}
            />
          )}

          {/* Horizontal reference ticks */}
          {yLabels.map((val) => {
            const y = toY(val, minVal, maxVal);
            return (
              <g key={val}>
                <line
                  x1={PAD.left}
                  x2={W - PAD.right}
                  y1={y}
                  y2={y}
                  stroke={track === 'metabolic' && val === 90 ? '#c9973e' : '#e5e9f0'}
                  strokeDasharray={track === 'metabolic' && val === 90 ? '4 4' : undefined}
                  strokeWidth={1}
                />
                <text x={PAD.left - 8} y={y + 4} textAnchor="end" className="svg-axis-text">
                  {val}
                </text>
              </g>
            );
          })}

          {/* X-axis labels */}
          {[0, 240, 480, 720, 960, 1200, 1440].map((m) => (
            <text key={m} x={toX(m)} y={H - 8} textAnchor="middle" className="svg-axis-text">
              {String(Math.floor(((m + 360) % 1440) / 60)).padStart(2, '0')}:00
            </text>
          ))}

          {/* Curves - Track A */}
          {track === 'organs' && (
            <>
              <path
                d={buildPath(stepsA, (s) => s.organs.splanchnicBloodFlowPct * 2.1, 0, 100)}
                fill="none"
                stroke="#0f6e8c"
                strokeWidth={1.7}
              />
              <path
                d={buildPath(stepsA, (s) => s.organs.liverMetabolicLoad, 0, 100)}
                fill="none"
                stroke="#9c2d3e"
                strokeWidth={1.9}
              />
              <path
                d={buildPath(stepsA, (s) => s.organs.colonMotility, 0, 100)}
                fill="none"
                stroke="#2f9e6f"
                strokeWidth={2}
              />
              <path
                d={buildPath(stepsA, (s) => s.organs.smallIntestinePeristalsis, 0, 100)}
                fill="none"
                stroke="#d99126"
                strokeWidth={2}
              />
              <path
                d={buildPath(stepsA, (s) => s.organs.stomachFillPct, 0, 100)}
                fill="none"
                stroke="#e45728"
                strokeWidth={2.4}
              />
              {compareEnabled && stepsB && (
                <path
                  d={buildPath(stepsB, (s) => s.organs.stomachFillPct, 0, 100)}
                  fill="none"
                  stroke="#e45728"
                  strokeOpacity={0.42}
                  strokeDasharray="5 4"
                  strokeWidth={1.8}
                />
              )}
            </>
          )}

          {track === 'musculoskeletal' && (
            <>
              <path d={buildPath(stepsA, (s) => s.lumbarLoad, 0, 100)} fill="none" stroke="#0f6e8c" strokeWidth={2} />
              <path d={buildPath(stepsA, (s) => s.trapeziusLoad, 0, 100)} fill="none" stroke="#e45728" strokeWidth={2} />
              <path d={buildPath(stepsA, (s) => s.cervicalLoad, 0, 100)} fill="none" stroke="#cf2038" strokeWidth={2.4} />
              {compareEnabled && stepsB && (
                <path
                  d={buildPath(stepsB, (s) => s.cervicalLoad, 0, 100)}
                  fill="none"
                  stroke="#cf2038"
                  strokeOpacity={0.45}
                  strokeDasharray="5 4"
                  strokeWidth={1.8}
                />
              )}
            </>
          )}

          {track === 'metabolic' && (
            <>
              <path
                d={buildPath(stepsA, (s) => 60 + s.caffeinePlasmaMg * 0.34, 60, 180)}
                fill="none"
                stroke="#a06014"
                strokeWidth={1.8}
              />
              <path
                d={buildPath(stepsA, (s) => s.glucoseMgDl, 60, 180)}
                fill="none"
                stroke="#0f6e8c"
                strokeWidth={2.4}
              />
              {compareEnabled && stepsB && (
                <path
                  d={buildPath(stepsB, (s) => s.glucoseMgDl, 60, 180)}
                  fill="none"
                  stroke="#0f6e8c"
                  strokeOpacity={0.45}
                  strokeDasharray="5 4"
                  strokeWidth={1.8}
                />
              )}
            </>
          )}

          {track === 'neuro' && (
            <>
              <path d={buildPath(stepsA, (s) => s.drowsiness, 0, 100)} fill="none" stroke="#64748b" strokeWidth={1.6} />
              <path d={buildPath(stepsA, (s) => s.sympathetic, 0, 100)} fill="none" stroke="#e45728" strokeWidth={2} />
              <path d={buildPath(stepsA, (s) => s.focusScore, 0, 100)} fill="none" stroke="#1a7f64" strokeWidth={2.4} />
              {compareEnabled && stepsB && (
                <path
                  d={buildPath(stepsB, (s) => s.focusScore, 0, 100)}
                  fill="none"
                  stroke="#1a7f64"
                  strokeOpacity={0.45}
                  strokeDasharray="5 4"
                  strokeWidth={1.8}
                />
              )}
            </>
          )}

          {/* Live Time Cursor */}
          <line x1={cursorX} x2={cursorX} y1={PAD.top} y2={H - PAD.bottom} stroke="#131822" strokeWidth={1.5} />
          <circle cx={cursorX} cy={PAD.top} r={3.5} fill="#131822" />
        </svg>
      </section>

      {/* Cascade Log + Long-Term Projection */}
      <div className="side-insights">
        <section className="card insight-card" aria-label="교차 피드백 연쇄 로그">
          <h2 className="card-title">교차 피드백 연쇄 로그</h2>
          <div className="cascade-list">
            {cascadeLogs.slice(0, 4).map((log, idx) => (
              <button
                key={`${log.timeMin}-${idx}`}
                type="button"
                className={`cascade-item sev-${log.severity}`}
                onClick={() => onSelectTime(log.timeMin)}
              >
                <div className="cascade-meta">
                  {log.severity === 'critical' ? (
                    <AlertTriangle size={13} />
                  ) : log.severity === 'warn' ? (
                    <Info size={13} />
                  ) : (
                    <CheckCircle2 size={13} />
                  )}
                  <span className="tabular">{log.clockLabel}</span>
                  <strong>{log.domainChain}</strong>
                </div>
                <p>{log.message}</p>
              </button>
            ))}
          </div>
        </section>

        <section className="card insight-card" aria-label="장기 체형 및 대사 변화 예측">
          <div className="card-title-row">
            <h2 className="card-title">
              <TrendingUp size={14} /> 30일 / 90일 장기 예측
            </h2>
          </div>
          <div className="lt-grid">
            <div className="lt-stat">
              <span>거북목 고착 예측</span>
              <strong className="tabular">
                +{longTerm.neckDriftDeg30d}° <small>/ 30일</small>
              </strong>
              <span className="lt-sub tabular">90일 누적 +{longTerm.neckDriftDeg90d}°</span>
            </div>
            <div className="lt-stat">
              <span>라운드 숄더 위험</span>
              <strong className="tabular">{longTerm.shoulderRiskScore} <small>/ 100</small></strong>
              <span className="lt-sub">대사 피로 {longTerm.metabolicStrainScore} / 회복 부채 {longTerm.recoveryDebtScore}</span>
            </div>
          </div>
          <p className="lt-note">{longTerm.bmrTrendNote}</p>
        </section>
      </div>
    </div>
  );
};
