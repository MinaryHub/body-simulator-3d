import React, { useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Play,
  RotateCcw,
  User,
  Utensils,
} from 'lucide-react';
import { CAFFEINE_META, ETHNICITY_META } from '../../engine/calibrator';
import { ALDH2_LABELS, FITNESS_LABELS, defaultAldh2 } from '../../engine/physiology/body';
import { FOOD_PRESETS, getFoodPreset } from '../../engine/foodCatalog';
import { getBioThermalHex } from '../../lib/anatomyGeometry';
import type {
  CalibrationResult,
  Aldh2Activity,
  CaffeineMetabolism,
  EatingSpeed,
  EthnicityGroup,
  FitnessLevel,
  FoodOrder,
  FoodPresetId,
  LeftPanelTab,
  LivePoseOverride,
  OrganMetricsState,
  UserProfile,
} from '../../types/simulator';

interface LeftStudioPanelProps {
  activeTab: LeftPanelTab;
  onTabChange: (tab: LeftPanelTab) => void;
  // Food tab
  activeFoodId?: FoodPresetId;
  activeFoodOrder: FoodOrder;
  activeEatingSpeed: EatingSpeed;
  onSelectFood: (id: FoodPresetId) => void;
  onFoodOrderChange: (order: FoodOrder) => void;
  onEatingSpeedChange: (speed: EatingSpeed) => void;
  onReplayPostMeal: () => void;
  // Posture tab
  livePose: LivePoseOverride;
  organs: OrganMetricsState;
  onLivePoseChange: (next: LivePoseOverride) => void;
  // Profile tab
  profile: UserProfile;
  environment: EnvironmentSettings;
  calibration: CalibrationResult;
  sleepQualityPrev: number;
  onProfileChange: (next: UserProfile) => void;
  onSleepQualityChange: (v: number) => void;
  onEnvironmentChange: (patch: Partial<EnvironmentSettings>) => void;
}

/** The ambient conditions the body is being simulated in. */
export interface EnvironmentSettings {
  ambientTempC: number;
  relativeHumidityPct: number;
  altitudeM: number;
  clothingClo: number;
}

const ENVIRONMENT_SLIDERS: Array<{
  key: keyof EnvironmentSettings;
  label: string;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  hint: string;
}> = [
  {
    key: 'ambientTempC',
    label: '기온',
    min: 0,
    max: 40,
    step: 0.5,
    format: (v) => `${v.toFixed(1)} °C`,
    hint: '피부 온도와 발한·떨림 임계값을 결정합니다',
  },
  {
    key: 'relativeHumidityPct',
    label: '상대 습도',
    min: 10,
    max: 100,
    step: 1,
    format: (v) => `${Math.round(v)} %`,
    hint: '습할수록 증발 냉각 한계가 낮아져 심부 체온이 오릅니다',
  },
  {
    key: 'altitudeM',
    label: '고도',
    min: 0,
    max: 4500,
    step: 50,
    format: (v) => `${Math.round(v).toLocaleString('ko-KR')} m`,
    hint: '기압이 내려가면 폐포 산소 분압과 SpO₂가 떨어집니다',
  },
  {
    key: 'clothingClo',
    label: '의복 단열',
    min: 0.1,
    max: 2.5,
    step: 0.05,
    format: (v) => `${v.toFixed(2)} clo`,
    hint: '0.5 = 반팔, 1.0 = 긴팔+자켓, 2.0 = 두꺼운 외투',
  },
];

/** The phase a given day falls in, counting the luteal half back from the next period. */
function cyclePhaseLabel(day: number, length: number): string {
  const ovulation = length - 14;
  if (day <= 5) return '월경기';
  if (day < ovulation - 1) return '난포기';
  if (day <= ovulation + 1) return '배란기';
  return '황체기';
}

export const LeftStudioPanel: React.FC<LeftStudioPanelProps> = ({
  activeTab,
  onTabChange,
  activeFoodId,
  activeFoodOrder,
  activeEatingSpeed,
  onSelectFood,
  onFoodOrderChange,
  onEatingSpeedChange,
  onReplayPostMeal,
  livePose,
  organs,
  onLivePoseChange,
  profile,
  calibration,
  sleepQualityPrev,
  environment,
  onProfileChange,
  onSleepQualityChange,
  onEnvironmentChange,
}) => {
  const [showOverrides, setShowOverrides] = useState(false);
  const selectedPreset = getFoodPreset(activeFoodId);

  const hasAnyOverride =
    calibration.isOverridden.glucoseSensitivity ||
    calibration.isOverridden.insulinSensitivity ||
    calibration.isOverridden.recoveryMult ||
    calibration.isOverridden.caffeineHalfLifeHours;

  const updateOverride = (
    key: keyof UserProfile['overrides'],
    value: number | null,
  ) => {
    onProfileChange({
      ...profile,
      overrides: {
        ...profile.overrides,
        [key]: value,
      },
    });
  };

  return (
    <aside className="studio-left" aria-label="음식·자세·프로필 제어 패널">
      {/* 3-Tab Switcher */}
      <div className="left-tabs" role="tablist" aria-label="컨트롤 영역 탭">
        <button
          id="left-tab-food"
          role="tab"
          aria-selected={activeTab === 'food'}
          type="button"
          className={activeTab === 'food' ? 'is-active' : ''}
          onClick={() => onTabChange('food')}
        >
          <Utensils size={13} />
          <span>음식·장기</span>
        </button>
        <button
          id="left-tab-posture"
          role="tab"
          aria-selected={activeTab === 'posture'}
          type="button"
          className={activeTab === 'posture' ? 'is-active' : ''}
          onClick={() => onTabChange('posture')}
        >
          <Activity size={13} />
          <span>자세·척추</span>
        </button>
        <button
          id="left-tab-profile"
          role="tab"
          aria-selected={activeTab === 'profile'}
          type="button"
          className={activeTab === 'profile' ? 'is-active' : ''}
          onClick={() => onTabChange('profile')}
        >
          <User size={13} />
          <span>프로필</span>
        </button>
      </div>

      <div className="left-body">
        {/* === TAB 1: Food & Organ Simulation === */}
        {activeTab === 'food' && (
          <div className="panel-stack">
            <button
              id="btn-replay-post-meal"
              type="button"
              className="btn-replay-digest full-w"
              onClick={onReplayPostMeal}
            >
              <Play size={13} />
              식후 6시간 자동 재생
            </button>

            <div className="field-stack">
              <span className="field-label">식사 순서 (혈당 곡선 · 배출 속도)</span>
              <div className="segmented full-seg" role="group" aria-label="식사 순서">
                <button
                  id="order-veggies"
                  type="button"
                  className={activeFoodOrder === 'veggies_protein_first' ? 'is-active' : ''}
                  onClick={() => onFoodOrderChange('veggies_protein_first')}
                >
                  채소·단백
                </button>
                <button
                  id="order-balanced"
                  type="button"
                  className={activeFoodOrder === 'balanced' ? 'is-active' : ''}
                  onClick={() => onFoodOrderChange('balanced')}
                >
                  일반
                </button>
                <button
                  id="order-carbs"
                  type="button"
                  className={activeFoodOrder === 'carbs_first' ? 'is-active' : ''}
                  onClick={() => onFoodOrderChange('carbs_first')}
                >
                  탄수 먼저
                </button>
              </div>
            </div>

            <div className="field-stack">
              <span className="field-label">식사 속도 (복압 · 역류 위험)</span>
              <div className="segmented full-seg" role="group" aria-label="식사 속도">
                <button
                  id="speed-slow"
                  type="button"
                  className={activeEatingSpeed === 'slow' ? 'is-active' : ''}
                  onClick={() => onEatingSpeedChange('slow')}
                >
                  천천히
                </button>
                <button
                  id="speed-normal"
                  type="button"
                  className={activeEatingSpeed === 'normal' ? 'is-active' : ''}
                  onClick={() => onEatingSpeedChange('normal')}
                >
                  보통
                </button>
                <button
                  id="speed-fast"
                  type="button"
                  className={activeEatingSpeed === 'fast' ? 'is-active' : ''}
                  onClick={() => onEatingSpeedChange('fast')}
                >
                  빠르게
                </button>
              </div>
            </div>

            <div className="panel-divider" />

            <div className="food-list-vertical" role="group" aria-label="음식 프리셋 선택">
              {FOOD_PRESETS.map((food) => {
                const isActive = food.id === activeFoodId;
                return (
                  <button
                    key={food.id}
                    id={`food-preset-${food.id}`}
                    type="button"
                    className={`food-btn compact ${isActive ? 'is-active' : ''}`}
                    onClick={() => onSelectFood(food.id)}
                    style={
                      isActive
                        ? { borderColor: food.accentHex, background: `${food.accentHex}14` }
                        : undefined
                    }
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
              <div className="selected-nutrient-box tabular">
                <p>{selectedPreset.summary}</p>
                <div className="food-pills">
                  <span>{selectedPreset.mealVolumeG}g</span>
                  <span>GL {selectedPreset.mealGlycemicLoad}</span>
                  <span>지방 {Math.round(selectedPreset.mealFatRatio * 100)}%</span>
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
          </div>
        )}

        {/* === TAB 2: Posture & Spine Control === */}
        {activeTab === 'posture' && (
          <div className="panel-stack">
            <div className="section-head">
              <h2>3D 자세 직접 조작</h2>
              <label className="toggle-pill" htmlFor="live-pose-toggle">
                <input
                  id="live-pose-toggle"
                  type="checkbox"
                  checked={livePose.enabled}
                  onChange={(e) =>
                    onLivePoseChange({ ...livePose, enabled: e.target.checked })
                  }
                />
                <span>{livePose.enabled ? '직접 제어' : '타임라인'}</span>
              </label>
            </div>

            <div className="control-list">
              <div className="slider-row">
                <div className="slider-label">
                  <label htmlFor="slider-neck-angle">경추 전방 각도 (거북목)</label>
                  <span className="tabular value-tag">{livePose.neckAngleDeg.toFixed(0)}°</span>
                </div>
                <input
                  id="slider-neck-angle"
                  type="range"
                  min={0}
                  max={60}
                  step={1}
                  value={livePose.neckAngleDeg}
                  onChange={(e) =>
                    onLivePoseChange({
                      ...livePose,
                      enabled: true,
                      neckAngleDeg: Number(e.target.value),
                    })
                  }
                />
              </div>

              <div className="slider-row">
                <div className="slider-label">
                  <label htmlFor="slider-slouch">흉추 굽음 (라운드 숄더)</label>
                  <span className="tabular value-tag">{Math.round(livePose.slouchFactor * 100)}%</span>
                </div>
                <input
                  id="slider-slouch"
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={livePose.slouchFactor}
                  onChange={(e) =>
                    onLivePoseChange({
                      ...livePose,
                      enabled: true,
                      slouchFactor: Number(e.target.value),
                    })
                  }
                />
              </div>

              <div className="slider-row">
                <div className="slider-label">
                  <label htmlFor="slider-movement">스트레칭 · 회복 펄스</label>
                  <span className="tabular value-tag">{Math.round(livePose.movementPulse * 100)}%</span>
                </div>
                <input
                  id="slider-movement"
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={livePose.movementPulse}
                  onChange={(e) =>
                    onLivePoseChange({
                      ...livePose,
                      enabled: true,
                      movementPulse: Number(e.target.value),
                    })
                  }
                />
              </div>

              <div className="slider-row">
                <div className="slider-label">
                  <label htmlFor="slider-stress">급성 스트레스 · 긴장</label>
                  <span className="tabular value-tag">{Math.round(livePose.stressLevel * 100)}%</span>
                </div>
                <input
                  id="slider-stress"
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={livePose.stressLevel}
                  onChange={(e) =>
                    onLivePoseChange({
                      ...livePose,
                      enabled: true,
                      stressLevel: Number(e.target.value),
                    })
                  }
                />
              </div>

              {livePose.enabled && (
                <button
                  id="btn-return-timeline"
                  type="button"
                  className="btn-secondary-full"
                  onClick={() => onLivePoseChange({ ...livePose, enabled: false })}
                >
                  <RotateCcw size={13} />
                  타임라인 시뮬레이션으로 복귀
                </button>
              )}
            </div>

            <div className="panel-divider" />

            {/* Live Posture -> Digestion Coupling Card */}
            <div className="coupling-box">
              <strong>자세 → 소화·호흡 실시간 영향</strong>
              <div className="coupling-row tabular">
                <span>복압 지수</span>
                <strong style={{ color: getBioThermalHex(organs.intraAbdominalPressure) }}>
                  {Math.round(organs.intraAbdominalPressure)} / 100
                </strong>
              </div>
              <div className="coupling-row tabular">
                <span>위식도 역류(GERD)</span>
                <strong style={{ color: getBioThermalHex(organs.gerdRefluxRisk) }}>
                  {Math.round(organs.gerdRefluxRisk)}%
                </strong>
              </div>
              <div className="coupling-row tabular">
                <span>횡격막 하강 가동률</span>
                <strong>{Math.round(organs.diaphragmExcursionPct)}%</strong>
              </div>
              <p className="helper-text">
                식후 상체를 굽히면 복압이 올라 위식도 역류 위험이 높아지고 횡격막 호흡이 얕아집니다.
              </p>
            </div>
          </div>
        )}

        {/* === TAB 3: UserProfile & Calibration === */}
        {activeTab === 'profile' && (
          <div className="panel-stack">
            <div className="control-list">
              <div className="field-row">
                <span className="field-label">생물학적 성별</span>
                <div className="segmented" role="group" aria-label="성별 선택">
                  <button
                    id="sex-male"
                    type="button"
                    className={profile.sex === 'male' ? 'is-active' : ''}
                    onClick={() => onProfileChange({ ...profile, sex: 'male' })}
                  >
                    남성
                  </button>
                  <button
                    id="sex-female"
                    type="button"
                    className={profile.sex === 'female' ? 'is-active' : ''}
                    onClick={() => onProfileChange({ ...profile, sex: 'female' })}
                  >
                    여성
                  </button>
                </div>
              </div>

              {profile.sex === 'female' && profile.age < 52 && (
                <div className="slider-row">
                  <div className="slider-label">
                    <label htmlFor="profile-cycle-day">월경주기 (1일 = 월경 첫날)</label>
                    <span className="tabular value-tag">
                      {profile.cycleDay ?? 1}일 · {cyclePhaseLabel(profile.cycleDay ?? 1, profile.cycleLengthDays ?? 28)}
                    </span>
                  </div>
                  <input
                    id="profile-cycle-day"
                    type="range"
                    min={1}
                    max={profile.cycleLengthDays ?? 28}
                    step={1}
                    value={profile.cycleDay ?? 1}
                    onChange={(e) =>
                      onProfileChange({ ...profile, cycleDay: Number(e.target.value) })
                    }
                  />
                </div>
              )}

              <div className="slider-row">
                <div className="slider-label">
                  <label htmlFor="profile-age">나이</label>
                  <span className="tabular value-tag">{profile.age}세</span>
                </div>
                <input
                  id="profile-age"
                  type="range"
                  min={18}
                  max={90}
                  step={1}
                  value={profile.age}
                  onChange={(e) => onProfileChange({ ...profile, age: Number(e.target.value) })}
                />
              </div>

              <div className="slider-row">
                <div className="slider-label">
                  <label htmlFor="profile-height">신장</label>
                  <span className="tabular value-tag">{profile.heightCm} cm</span>
                </div>
                <input
                  id="profile-height"
                  type="range"
                  min={140}
                  max={210}
                  step={1}
                  value={profile.heightCm}
                  onChange={(e) => onProfileChange({ ...profile, heightCm: Number(e.target.value) })}
                />
              </div>

              <div className="slider-row">
                <div className="slider-label">
                  <label htmlFor="profile-weight">체중</label>
                  <span className="tabular value-tag">{profile.weightKg} kg</span>
                </div>
                <input
                  id="profile-weight"
                  type="range"
                  min={35}
                  max={150}
                  step={1}
                  value={profile.weightKg}
                  onChange={(e) => onProfileChange({ ...profile, weightKg: Number(e.target.value) })}
                />
              </div>

              <div className="field-stack">
                <label htmlFor="profile-ethnicity" className="field-label">
                  유전·대사 배경 그룹 (초기 기본값)
                </label>
                <select
                  id="profile-ethnicity"
                  value={profile.ethnicityGroup}
                  onChange={(e) =>
                    onProfileChange({
                      ...profile,
                      ethnicityGroup: e.target.value as EthnicityGroup,
                    })
                  }
                >
                  {(Object.keys(ETHNICITY_META) as EthnicityGroup[]).map((key) => (
                    <option key={key} value={key}>
                      {ETHNICITY_META[key].label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field-stack">
                <label htmlFor="profile-caffeine" className="field-label">
                  CYP1A2 카페인 대사 유형
                </label>
                <select
                  id="profile-caffeine"
                  value={profile.caffeineMetabolism}
                  onChange={(e) =>
                    onProfileChange({
                      ...profile,
                      caffeineMetabolism: e.target.value as CaffeineMetabolism,
                    })
                  }
                >
                  {(Object.keys(CAFFEINE_META) as CaffeineMetabolism[]).map((key) => (
                    <option key={key} value={key}>
                      {CAFFEINE_META[key].label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field-stack">
                <label htmlFor="profile-fitness" className="field-label">
                  체력 수준 (VO₂max · 1회 박출량 · 회복력)
                </label>
                <select
                  id="profile-fitness"
                  value={profile.fitnessLevel ?? 'average'}
                  onChange={(e) =>
                    onProfileChange({
                      ...profile,
                      fitnessLevel: e.target.value as FitnessLevel,
                    })
                  }
                >
                  {(Object.keys(FITNESS_LABELS) as FitnessLevel[]).map((key) => (
                    <option key={key} value={key}>
                      {FITNESS_LABELS[key]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field-stack">
                <label htmlFor="profile-aldh2" className="field-label">
                  ALDH2 아세트알데하이드 분해 효소
                </label>
                <select
                  id="profile-aldh2"
                  value={profile.aldh2 ?? defaultAldh2(profile.ethnicityGroup)}
                  onChange={(e) =>
                    onProfileChange({
                      ...profile,
                      aldh2: e.target.value as Aldh2Activity,
                    })
                  }
                >
                  {(Object.keys(ALDH2_LABELS) as Aldh2Activity[]).map((key) => (
                    <option key={key} value={key}>
                      {ALDH2_LABELS[key]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="slider-row">
                <div className="slider-label">
                  <label htmlFor="scenario-sleep">전일 수면 질</label>
                  <span className="tabular value-tag">{Math.round(sleepQualityPrev * 100)}%</span>
                </div>
                <input
                  id="scenario-sleep"
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={sleepQualityPrev}
                  onChange={(e) => onSleepQualityChange(Number(e.target.value))}
                />
              </div>
            </div>

            <div className="panel-divider" />

            <div className="section-head">
              <h2>환경 조건</h2>
            </div>
            <p className="section-sub">
              체온 조절·발한·폐포 기체 교환 방정식에 직접 들어갑니다
            </p>
            <div className="control-list">
              {ENVIRONMENT_SLIDERS.map((row) => (
                <div className="slider-row" key={row.key}>
                  <div className="slider-label">
                    <label htmlFor={`env-${row.key}`}>{row.label}</label>
                    <span className="tabular value-tag">{row.format(environment[row.key])}</span>
                  </div>
                  <input
                    id={`env-${row.key}`}
                    type="range"
                    min={row.min}
                    max={row.max}
                    step={row.step}
                    value={environment[row.key]}
                    onChange={(e) =>
                      onEnvironmentChange({ [row.key]: Number(e.target.value) })
                    }
                  />
                  <p className="field-hint">{row.hint}</p>
                </div>
              ))}
            </div>

            <div className="panel-divider" />

            <div className="section-head">
              <h2>산출 보정 계수</h2>
              {hasAnyOverride && (
                <button
                  id="btn-reset-overrides"
                  type="button"
                  className="link-reset"
                  onClick={() => onProfileChange({ ...profile, overrides: {} })}
                >
                  초기화
                </button>
              )}
            </div>

            <div className="cal-grid">
              <div className="cal-item">
                <span>BMR</span>
                <strong className="tabular">{calibration.bmrKcal.toLocaleString()} kcal</strong>
              </div>
              <div className="cal-item">
                <span>BMI</span>
                <strong className="tabular">{calibration.bmi.toFixed(1)}</strong>
              </div>
              <div className={`cal-item ${calibration.isOverridden.recoveryMult ? 'is-custom' : ''}`}>
                <span>회복 계수</span>
                <strong className="tabular">×{calibration.recoveryMult.toFixed(2)}</strong>
              </div>
              <div className={`cal-item ${calibration.isOverridden.glucoseSensitivity ? 'is-custom' : ''}`}>
                <span>혈당 민감도</span>
                <strong className="tabular">×{calibration.glucoseSensitivity.toFixed(2)}</strong>
              </div>
              <div className={`cal-item ${calibration.isOverridden.insulinSensitivity ? 'is-custom' : ''}`}>
                <span>인슐린 감수성</span>
                <strong className="tabular">×{calibration.insulinSensitivity.toFixed(2)}</strong>
              </div>
              <div className={`cal-item ${calibration.isOverridden.caffeineHalfLifeHours ? 'is-custom' : ''}`}>
                <span>카페인 반감기</span>
                <strong className="tabular">{calibration.caffeineHalfLifeHours.toFixed(1)} h</strong>
              </div>
            </div>

            <button
              id="btn-toggle-overrides"
              type="button"
              className="accordion-btn"
              onClick={() => setShowOverrides((s) => !s)}
            >
              <span>수동 민감도 오버라이드</span>
              {showOverrides ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>

            {showOverrides && (
              <div className="override-box">
                <div className="slider-row">
                  <div className="slider-label">
                    <label htmlFor="ov-glucose">혈당 민감도</label>
                    <span className="tabular value-tag">×{calibration.glucoseSensitivity.toFixed(2)}</span>
                  </div>
                  <input
                    id="ov-glucose"
                    type="range"
                    min={0.75}
                    max={1.45}
                    step={0.01}
                    value={calibration.glucoseSensitivity}
                    onChange={(e) => updateOverride('glucoseSensitivity', Number(e.target.value))}
                  />
                </div>
                <div className="slider-row">
                  <div className="slider-label">
                    <label htmlFor="ov-insulin">인슐린 감수성</label>
                    <span className="tabular value-tag">×{calibration.insulinSensitivity.toFixed(2)}</span>
                  </div>
                  <input
                    id="ov-insulin"
                    type="range"
                    min={0.55}
                    max={1.35}
                    step={0.01}
                    value={calibration.insulinSensitivity}
                    onChange={(e) => updateOverride('insulinSensitivity', Number(e.target.value))}
                  />
                </div>
                <div className="slider-row">
                  <div className="slider-label">
                    <label htmlFor="ov-recovery">근골격 회복</label>
                    <span className="tabular value-tag">×{calibration.recoveryMult.toFixed(2)}</span>
                  </div>
                  <input
                    id="ov-recovery"
                    type="range"
                    min={0.55}
                    max={1.2}
                    step={0.01}
                    value={calibration.recoveryMult}
                    onChange={(e) => updateOverride('recoveryMult', Number(e.target.value))}
                  />
                </div>
              </div>
            )}

            <p className="disclaimer-note">
              집단 평균은 초기 보정치이며 개인차가 큽니다. 교육·시뮬레이션 참고용 모델입니다.
            </p>
          </div>
        )}
      </div>
    </aside>
  );
};
