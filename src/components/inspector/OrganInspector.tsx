import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Info,
  TrendingUp,
} from 'lucide-react';
import { getBioThermalHex } from '../../lib/anatomyGeometry';
import type {
  BioStepState,
  CascadeLogItem,
  InspectableOrganId,
  LongTermProjection,
} from '../../types/simulator';
import { LiveWaveforms } from './LiveWaveforms';

interface OrganInspectorProps {
  step: BioStepState;
  selectedOrgan: InspectableOrganId | null;
  cascadeLogs: CascadeLogItem[];
  longTerm: LongTermProjection;
  onSelectOrgan: (id: InspectableOrganId | null) => void;
  onSelectTime: (min: number) => void;
}

const ORGAN_META: Record<
  InspectableOrganId,
  {
    name: string;
    en: string;
    getStat: (s: BioStepState) => { primary: string; sub: string; pct: number; color: string; desc: string };
  }
> = {
  heart: {
    name: '심장',
    en: 'Heart',
    getStat: (s) => ({
      primary: `${s.organs.heartRateBpm} bpm`,
      sub: `HRV ${s.organs.hrvMs} ms · 교감신경 ${Math.round(s.sympathetic)}`,
      pct: Math.min(100, ((s.organs.heartRateBpm - 50) / 70) * 100),
      color: '#e64c62',
      desc: '식후 소화기 혈류 증가·카페인·알코올·스트레스에 따라 심박수가 상승하고 심박변이도(HRV)가 낮아집니다.',
    }),
  },
  lungs: {
    name: '폐 · 횡격막',
    en: 'Lungs',
    getStat: (s) => ({
      primary: `${s.organs.respiratoryRateBpm.toFixed(1)} 회/분`,
      sub: `횡격막 가동률 ${Math.round(s.organs.diaphragmExcursionPct)}%`,
      pct: 100 - s.organs.diaphragmExcursionPct * 0.65,
      color: '#38a8c7',
      desc: '과식·복압 상승·구부정한 자세는 횡격막 하강을 제한해 호흡을 얕고 빠르게 만듭니다.',
    }),
  },
  stomach: {
    name: '위 · 식도',
    en: 'Stomach',
    getStat: (s) => ({
      primary: `${Math.round(s.organs.stomachFillPct)}%`,
      sub: `연동 ${s.organs.stomachMotilityCpm.toFixed(1)} cpm · 위산 ${Math.round(s.organs.stomachAcidLoad)} · 역류 ${Math.round(s.organs.gerdRefluxRisk)}%`,
      pct: s.organs.stomachFillPct,
      color: getBioThermalHex(Math.max(s.organs.gerdRefluxRisk, s.organs.stomachAcidLoad)),
      desc: '지방이 많으면 위 배출이 지연되고, 매운맛·구부정한 자세가 겹치면 복압 상승으로 역류 위험이 커집니다.',
    }),
  },
  liver: {
    name: '간',
    en: 'Liver',
    getStat: (s) => ({
      primary: `${Math.round(s.organs.liverMetabolicLoad)}`,
      sub: '해독 · 지질 · 글리코겐 부하',
      pct: s.organs.liverMetabolicLoad,
      color: getBioThermalHex(s.organs.liverMetabolicLoad),
      desc: '간문맥을 통해 들어온 당·지질 대사와 알코올 해독(시간당 약 7.5g 정속 분해)을 동시에 처리합니다.',
    }),
  },
  gallbladder: {
    name: '담낭',
    en: 'Gallbladder',
    getStat: (s) => ({
      primary: `${Math.round(s.organs.gallbladderContraction)}%`,
      sub: 'CCK 담즙 분비 수축도',
      pct: s.organs.gallbladderContraction,
      color: s.organs.gallbladderContraction > 55 ? '#10b981' : '#3ca48f',
      desc: '고지방 식사 시 십이지장의 CCK 신호를 받아 강하게 수축하며 담즙을 방출합니다.',
    }),
  },
  pancreas: {
    name: '췌장',
    en: 'Pancreas',
    getStat: (s) => ({
      primary: `${Math.round(s.organs.pancreasSecretion)}`,
      sub: `혈당 ${Math.round(s.glucoseMgDl)} mg/dL · 인슐린 활성`,
      pct: s.organs.pancreasSecretion,
      color: '#d99126',
      desc: '고GL 정제탄수화물을 빠르게 섭취하면 인슐린을 급분비해 약 90~150분 뒤 반응성 식곤증을 유발합니다.',
    }),
  },
  small_intestine: {
    name: '소장',
    en: 'Small Intestine',
    getStat: (s) => ({
      primary: `${Math.round(s.organs.smallIntestineFillPct)}%`,
      sub: `연동 · 분절 강도 ${Math.round(s.organs.smallIntestinePeristalsis)}`,
      pct: s.organs.smallIntestinePeristalsis,
      color: '#d97745',
      desc: '급성 스트레스(교감신경 과활성) 시 연동이 억제되고, 가벼운 보행·스트레칭 시 활발해집니다.',
    }),
  },
  colon: {
    name: '대장',
    en: 'Colon',
    getStat: (s) => ({
      primary: `${Math.round(s.organs.colonMotility)}`,
      sub: `잔여물 충만 ${Math.round(s.organs.colonFillPct)}%`,
      pct: s.organs.colonMotility,
      color: '#2f9e6f',
      desc: '식이섬유·수분 섭취와 식후 위결장 반사가 대장 팽기 연동운동을 촉진합니다.',
    }),
  },
  kidneys: {
    name: '신장',
    en: 'Kidneys',
    getStat: (s) => ({
      primary: `${Math.round(s.organs.kidneyFiltrationLoad)}`,
      sub: `수분 지수 ${Math.round(s.hydrationScore)}`,
      pct: s.organs.kidneyFiltrationLoad,
      color: getBioThermalHex(s.organs.kidneyFiltrationLoad),
      desc: '고나트륨 식사 후 삼투 여과 부하와 체액 저류가 상승하고, 알코올은 이뇨 탈수를 유발합니다.',
    }),
  },
  cervical_spine: {
    name: '경추 · 승모근',
    en: 'Cervical Spine',
    getStat: (s) => ({
      primary: `${s.effectiveNeckAngleDeg.toFixed(1)}°`,
      sub: `유효하중 ${s.effectiveHeadWeightKg.toFixed(1)} kg · 승모근 ${Math.round(s.trapeziusLoad)}`,
      pct: s.cervicalLoad,
      color: getBioThermalHex(s.cervicalLoad),
      desc: '식곤증·피로가 누적되면 경추가 앞으로 기울며 유효 하중이 중립(5kg) 대비 최대 27kg까지 증가합니다.',
    }),
  },
};

const LIST_ORDER: InspectableOrganId[] = [
  'stomach',
  'liver',
  'gallbladder',
  'pancreas',
  'small_intestine',
  'colon',
  'kidneys',
  'cervical_spine',
];

export const OrganInspector: React.FC<OrganInspectorProps> = ({
  step,
  selectedOrgan,
  cascadeLogs,
  longTerm,
  onSelectOrgan,
  onSelectTime,
}) => {
  const [showLogs, setShowLogs] = useState(true);
  const o = step.organs;
  const focusedMeta = selectedOrgan ? ORGAN_META[selectedOrgan] : null;
  const focusedStat = focusedMeta ? focusedMeta.getStat(step) : null;

  return (
    <aside className="studio-right" aria-label="실시간 장기 인스펙터 및 생체 파형">
      {/* Selected Organ Focus Card */}
      {selectedOrgan && focusedMeta && focusedStat ? (
        <section className="ins-focus-card" style={{ borderColor: `${focusedStat.color}66` }}>
          <div className="ins-focus-head">
            <div>
              <strong>{focusedMeta.name}</strong>
              <span className="ins-en">{focusedMeta.en}</span>
            </div>
            <button
              id="btn-inspector-unfocus"
              type="button"
              className="link-reset"
              onClick={() => onSelectOrgan(null)}
            >
              전체 보기
            </button>
          </div>
          <div className="ins-focus-val tabular" style={{ color: focusedStat.color }}>
            {focusedStat.primary}
          </div>
          <div className="ins-focus-sub tabular">{focusedStat.sub}</div>
          <p className="ins-focus-desc">{focusedStat.desc}</p>
        </section>
      ) : (
        <div className="ins-tip-banner">
          <Crosshair size={13} />
          <span>3D 장기 또는 아래 항목을 클릭하면 확대·상세 분석됩니다.</span>
        </div>
      )}

      {/* Live ECG / Respiratory / EGG Waveforms */}
      <LiveWaveforms
        heartRateBpm={o.heartRateBpm}
        hrvMs={o.hrvMs}
        respiratoryRateBpm={o.respiratoryRateBpm}
        stomachMotilityCpm={o.stomachMotilityCpm}
        stomachFillPct={o.stomachFillPct}
      />

      {/* Systemic Vitals 2x2 Summary */}
      <div className="sys-grid">
        <div className="sys-tile">
          <span>복압 / 역류(GERD)</span>
          <strong className="tabular" style={{ color: getBioThermalHex(o.gerdRefluxRisk) }}>
            {Math.round(o.intraAbdominalPressure)} / {Math.round(o.gerdRefluxRisk)}%
          </strong>
        </div>
        <div className="sys-tile">
          <span>내장 혈류 집중</span>
          <strong className="tabular">{o.splanchnicBloodFlowPct.toFixed(1)}%</strong>
        </div>
        <div className="sys-tile">
          <span>복부 팽만도</span>
          <strong className="tabular" style={{ color: getBioThermalHex(o.abdominalBloatingPct) }}>
            {Math.round(o.abdominalBloatingPct)}%
          </strong>
        </div>
        <div className="sys-tile">
          <span>체온 / 안면 홍조</span>
          <strong className="tabular">
            {o.bodyTempDeltaC >= 0 ? '+' : ''}
            {o.bodyTempDeltaC.toFixed(2)}°C / {Math.round(o.facialFlushPct)}%
          </strong>
        </div>
      </div>

      {/* Clickable 8-Organ List */}
      <section className="ins-section">
        <div className="ins-sec-head">
          <h2>장기 · 척추 실시간 상태</h2>
        </div>
        <div className="ins-organ-list">
          {LIST_ORDER.map((id) => {
            const meta = ORGAN_META[id];
            const stat = meta.getStat(step);
            const active = selectedOrgan === id;
            return (
              <button
                key={id}
                id={`inspect-organ-${id}`}
                type="button"
                className={`ins-organ-row ${active ? 'is-active' : ''}`}
                onClick={() => onSelectOrgan(active ? null : id)}
              >
                <div className="ins-organ-top">
                  <span className="ins-organ-name">{meta.name}</span>
                  <strong className="tabular" style={{ color: stat.color }}>
                    {stat.primary}
                  </strong>
                </div>
                <div className="organ-bar-bg">
                  <div
                    className="organ-bar-fill"
                    style={{
                      width: `${Math.max(4, Math.min(100, stat.pct))}%`,
                      background: stat.color,
                    }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Collapsible Cascade Logs & 30d/90d Projection */}
      <section className="ins-section">
        <button
          id="btn-toggle-logs"
          type="button"
          className="accordion-btn"
          onClick={() => setShowLogs((v) => !v)}
        >
          <span>교차 피드백 로그 · 장기 예측 ({cascadeLogs.length})</span>
          {showLogs ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>

        {showLogs && (
          <div className="ins-logs-wrap">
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
                      <AlertTriangle size={12} />
                    ) : log.severity === 'warn' ? (
                      <Info size={12} />
                    ) : (
                      <CheckCircle2 size={12} />
                    )}
                    <span className="tabular">{log.clockLabel}</span>
                    <strong>{log.domainChain}</strong>
                  </div>
                  <p>{log.message}</p>
                </button>
              ))}
            </div>

            <div className="lt-mini">
              <div className="lt-mini-title">
                <TrendingUp size={12} /> 30일 / 90일 예측
              </div>
              <div className="lt-mini-row tabular">
                <span>거북목 고착</span>
                <strong>
                  +{longTerm.neckDriftDeg30d}° / +{longTerm.neckDriftDeg90d}°
                </strong>
              </div>
              <div className="lt-mini-row tabular">
                <span>라운드숄더 · 대사피로</span>
                <strong>
                  {longTerm.shoulderRiskScore} / {longTerm.metabolicStrainScore}
                </strong>
              </div>
            </div>
          </div>
        )}
      </section>
    </aside>
  );
};
