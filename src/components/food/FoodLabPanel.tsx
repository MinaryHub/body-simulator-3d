import React from 'react';
import { Flame, Play, Utensils } from 'lucide-react';
import { FOOD_PRESETS, getFoodPreset } from '../../engine/foodCatalog';
import { getBioThermalHex } from '../../lib/anatomyGeometry';
import type { BolusStage, FoodPresetId, OrganMetricsState } from '../../types/simulator';

interface FoodLabPanelProps {
  organs: OrganMetricsState;
  activeFoodId?: FoodPresetId;
  onSelectFood: (presetId: FoodPresetId) => void;
  onReplayPostMeal: () => void;
}

const STAGE_LABEL: Record<BolusStage, string> = {
  idle: '공복 · 안정',
  esophagus: '식도 통과 중',
  stomach: '위 팽만 · 연동 분쇄',
  small_intestine: '소장 유미즙 · 흡수',
  colon: '대장 잔여물 · 연동',
};

export const FoodLabPanel: React.FC<FoodLabPanelProps> = ({
  organs,
  activeFoodId,
  onSelectFood,
  onReplayPostMeal,
}) => {
  const selectedPreset = getFoodPreset(activeFoodId);

  const cards = [
    {
      label: '위 (Stomach)',
      value: `${Math.round(organs.stomachFillPct)}%`,
      sub: `연동 ${organs.stomachMotilityCpm.toFixed(1)} cpm · 위산 ${Math.round(organs.stomachAcidLoad)}`,
      pct: organs.stomachFillPct,
      color: getBioThermalHex(Math.max(organs.stomachAcidLoad, organs.stomachFillPct * 0.85)),
    },
    {
      label: '간 (Liver)',
      value: `${Math.round(organs.liverMetabolicLoad)}`,
      sub: '해독 · 지질 · 당 대사 부하',
      pct: organs.liverMetabolicLoad,
      color: getBioThermalHex(organs.liverMetabolicLoad),
    },
    {
      label: '담낭 (Gallbladder)',
      value: `${Math.round(organs.gallbladderContraction)}%`,
      sub: 'CCK 담즙 분비 수축도',
      pct: organs.gallbladderContraction,
      color: organs.gallbladderContraction > 55 ? '#10b981' : '#3ca48f',
    },
    {
      label: '췌장 (Pancreas)',
      value: `${Math.round(organs.pancreasSecretion)}`,
      sub: '인슐린 · 소화효소 분비',
      pct: organs.pancreasSecretion,
      color: '#d99126',
    },
    {
      label: '소장 (Small Intestine)',
      value: `${Math.round(organs.smallIntestineFillPct)}%`,
      sub: `연동 · 분절 강도 ${Math.round(organs.smallIntestinePeristalsis)}`,
      pct: organs.smallIntestinePeristalsis,
      color: '#d97745',
    },
    {
      label: '대장 (Colon)',
      value: `${Math.round(organs.colonMotility)}`,
      sub: `잔여물 충만 ${Math.round(organs.colonFillPct)}%`,
      pct: organs.colonMotility,
      color: '#2f9e6f',
    },
    {
      label: '심장 · 내장 혈류',
      value: `${organs.heartRateBpm} bpm`,
      sub: `내장 혈류 집중 ${organs.splanchnicBloodFlowPct.toFixed(1)}%`,
      pct: Math.min(100, ((organs.heartRateBpm - 50) / 70) * 100),
      color: '#e04f5f',
    },
    {
      label: '신장 · 전신 변화',
      value: `팽만 ${Math.round(organs.abdominalBloatingPct)}%`,
      sub: `신장 여과 ${Math.round(organs.kidneyFiltrationLoad)} · 체온 ${organs.bodyTempDeltaC >= 0 ? '+' : ''}${organs.bodyTempDeltaC.toFixed(2)}°C`,
      pct: organs.kidneyFiltrationLoad,
      color: getBioThermalHex(Math.max(organs.kidneyFiltrationLoad, organs.abdominalBloatingPct)),
    },
  ];

  return (
    <section className="card food-lab-card" aria-label="음식 섭취 장기 운동 시뮬레이터">
      <div className="food-lab-head">
        <div className="food-lab-title-group">
          <h2 className="card-title">
            <Utensils size={14} /> 음식물 투입 · 장기 운동 실험실
          </h2>
          <span className="bolus-stage-badge">
            <Flame size={12} /> {STAGE_LABEL[organs.bolusStage]}
          </span>
        </div>

        <button
          id="btn-replay-post-meal"
          type="button"
          className="btn-replay-digest"
          onClick={onReplayPostMeal}
        >
          <Play size={13} />
          식후 6시간 자동 재생
        </button>
      </div>

      {/* One-Click Food Preset Buttons */}
      <div className="food-preset-strip" role="group" aria-label="음식 프리셋 선택">
        {FOOD_PRESETS.map((food) => {
          const isActive = food.id === activeFoodId;
          return (
            <button
              key={food.id}
              id={`food-preset-${food.id}`}
              type="button"
              className={`food-btn ${isActive ? 'is-active' : ''}`}
              onClick={() => onSelectFood(food.id)}
              style={isActive ? { borderColor: food.accentHex, background: `${food.accentHex}14` } : undefined}
              title={food.summary}
            >
              <span className="food-dot" style={{ background: food.accentHex }} />
              <span className="food-btn-text">
                <strong>{food.name}</strong>
                <small>{food.tag}</small>
              </span>
            </button>
          );
        })}
      </div>

      {selectedPreset && (
        <div className="food-nutrient-strip tabular">
          <span className="food-desc-text">{selectedPreset.summary}</span>
          <div className="food-pills">
            <span>부피 {selectedPreset.mealVolumeG}g</span>
            <span>GL {selectedPreset.mealGlycemicLoad}</span>
            <span>지방 {Math.round(selectedPreset.mealFatRatio * 100)}%</span>
            <span>단백 {selectedPreset.mealProteinG}g</span>
            <span>섬유 {selectedPreset.mealFiberG}g</span>
            <span>Na {selectedPreset.mealSodiumMg}mg</span>
            {selectedPreset.mealSpiciness > 0 && (
              <span>매움 {Math.round(selectedPreset.mealSpiciness * 100)}%</span>
            )}
            {selectedPreset.mealAlcoholG > 0 && (
              <span>알코올 {selectedPreset.mealAlcoholG}g</span>
            )}
          </div>
        </div>
      )}

      {/* 8-Organ Live Motility Monitor */}
      <div className="organ-grid">
        {cards.map((item) => (
          <div key={item.label} className="organ-card">
            <div className="organ-card-top">
              <span className="organ-name">{item.label}</span>
              <strong className="organ-val tabular" style={{ color: item.color }}>
                {item.value}
              </strong>
            </div>
            <div className="organ-bar-bg">
              <div
                className="organ-bar-fill"
                style={{
                  width: `${Math.max(4, Math.min(100, item.pct))}%`,
                  background: item.color,
                }}
              />
            </div>
            <span className="organ-sub tabular">{item.sub}</span>
          </div>
        ))}
      </div>
    </section>
  );
};
