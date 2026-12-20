import React, { useState } from 'react';
import { ChevronDown, ChevronUp, RotateCcw, Sliders, User } from 'lucide-react';
import { CAFFEINE_META, ETHNICITY_META } from '../../engine/calibrator';
import type {
  CalibrationResult,
  CaffeineMetabolism,
  EthnicityGroup,
  LivePoseOverride,
  UserProfile,
} from '../../types/simulator';

interface ProfilePanelProps {
  profile: UserProfile;
  calibration: CalibrationResult;
  sleepQualityPrev: number;
  livePose: LivePoseOverride;
  onProfileChange: (next: UserProfile) => void;
  onSleepQualityChange: (v: number) => void;
  onLivePoseChange: (next: LivePoseOverride) => void;
}

export const ProfilePanel: React.FC<ProfilePanelProps> = ({
  profile,
  calibration,
  sleepQualityPrev,
  livePose,
  onProfileChange,
  onSleepQualityChange,
  onLivePoseChange,
}) => {
  const [showOverrides, setShowOverrides] = useState(false);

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

  const resetOverrides = () => {
    onProfileChange({
      ...profile,
      overrides: {},
    });
  };

  return (
    <aside className="side-panel" aria-label="개인화 프로필 및 자세 제어">
      {/* Live 3D Pose Control Section */}
      <section className="panel-section">
        <div className="section-head">
          <div className="section-title">
            <Sliders size={15} />
            <h2>3D 자세 직접 조작</h2>
          </div>
          <label className="toggle-pill" htmlFor="live-pose-toggle">
            <input
              id="live-pose-toggle"
              type="checkbox"
              checked={livePose.enabled}
              onChange={(e) =>
                onLivePoseChange({ ...livePose, enabled: e.target.checked })
              }
            />
            <span>{livePose.enabled ? '직접 제어 중' : '타임라인 연동'}</span>
          </label>
        </div>
        <p className="helper-text">
          슬라이더를 움직이면 즉시 3D 척추 각도와 부하 히트맵을 테스트할 수 있습니다.
        </p>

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
      </section>

      <div className="panel-divider" />

      {/* UserProfile Section */}
      <section className="panel-section">
        <div className="section-head">
          <div className="section-title">
            <User size={15} />
            <h2>인구통계 · 체격 프로필</h2>
          </div>
        </div>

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
              <label htmlFor="profile-height">신장 (3D 비율 반영)</label>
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
              <label htmlFor="profile-weight">체중 (BMI · 농도 보정)</label>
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

          <div className="slider-row">
            <div className="slider-label">
              <label htmlFor="scenario-sleep">전일 수면 질 (초기 상태)</label>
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
      </section>

      <div className="panel-divider" />

      {/* Calibration Readout */}
      <section className="panel-section">
        <div className="section-head">
          <div className="section-title">
            <h2>산출 보정 계수 (Calibration)</h2>
          </div>
          {hasAnyOverride && (
            <button
              id="btn-reset-overrides"
              type="button"
              className="link-reset"
              onClick={resetOverrides}
            >
              초기화
            </button>
          )}
        </div>

        <div className="cal-grid">
          <div className="cal-item">
            <span>기초대사량 BMR</span>
            <strong className="tabular">{calibration.bmrKcal.toLocaleString()} kcal</strong>
          </div>
          <div className="cal-item">
            <span>체질량지수 BMI</span>
            <strong className="tabular">{calibration.bmi.toFixed(1)}</strong>
          </div>
          <div className={`cal-item ${calibration.isOverridden.recoveryMult ? 'is-custom' : ''}`}>
            <span>근골격 회복 계수</span>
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
                <span className="tabular value-tag">
                  ×{calibration.glucoseSensitivity.toFixed(2)}
                  {calibration.isOverridden.glucoseSensitivity ? ' (수동)' : ''}
                </span>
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
                <span className="tabular value-tag">
                  ×{calibration.insulinSensitivity.toFixed(2)}
                  {calibration.isOverridden.insulinSensitivity ? ' (수동)' : ''}
                </span>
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
                <label htmlFor="ov-recovery">근골격 회복 계수</label>
                <span className="tabular value-tag">
                  ×{calibration.recoveryMult.toFixed(2)}
                  {calibration.isOverridden.recoveryMult ? ' (수동)' : ''}
                </span>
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

            <div className="slider-row">
              <div className="slider-label">
                <label htmlFor="ov-caf">카페인 반감기 (h)</label>
                <span className="tabular value-tag">
                  {calibration.caffeineHalfLifeHours.toFixed(1)} h
                  {calibration.isOverridden.caffeineHalfLifeHours ? ' (수동)' : ''}
                </span>
              </div>
              <input
                id="ov-caf"
                type="range"
                min={2.2}
                max={10.5}
                step={0.1}
                value={calibration.caffeineHalfLifeHours}
                onChange={(e) => updateOverride('caffeineHalfLifeHours', Number(e.target.value))}
              />
            </div>
          </div>
        )}

        <p className="disclaimer-note">
          집단 평균은 초기 보정치(Default)로만 적용되며 개별 편차가 큽니다. 교육·시뮬레이션 참고용 모델이며 의학적 진단 도구가 아닙니다.
        </p>
      </section>
    </aside>
  );
};
