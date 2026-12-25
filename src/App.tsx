import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  GitCompare,
  Pause,
  Play,
  ShieldAlert,
} from 'lucide-react';
import { BioCharts } from './components/charts/BioCharts';
import { LeftStudioPanel } from './components/controls/LeftStudioPanel';
import type { EnvironmentSettings } from './components/controls/LeftStudioPanel';
import { OrganInspector } from './components/inspector/OrganInspector';
import { TimelineEditor } from './components/timeline/TimelineEditor';
import { HumanBody3D } from './components/viewport/HumanBody3D';
import { formatSimTime } from './engine/calibrator';
import { createMealEventFromFood, FOOD_PRESET_MAP } from './engine/foodCatalog';
import { cloneScenario, DEFAULT_USER_PROFILE, SCENARIO_PRESETS } from './engine/presets';
import { computeInstantPoseLoads, runSimulation, STEP_MINUTES } from './engine/simulator';
import type {
  BodyLayerMode,
  BodyPostureMode,
  CameraPreset,
  EatingSpeed,
  FoodOrder,
  FoodPresetId,
  InspectableOrganId,
  LeftPanelTab,
  LivePoseOverride,
  ScenarioConfig,
  UserProfile,
} from './types/simulator';

const LUNCH_TIME_MIN = 375; // 12:15

export function App() {
  const [profile, setProfile] = useState<UserProfile>(DEFAULT_USER_PROFILE);
  const [activePresetId, setActivePresetId] = useState<string>('office_standard');
  const [scenario, setScenario] = useState<ScenarioConfig>(() =>
    cloneScenario(SCENARIO_PRESETS[0]),
  );

  // Start at 12:45 (30m post-lunch) in unobstructed standing organs X-ray Fresnel view
  const [currentTimeMin, setCurrentTimeMin] = useState<number>(405);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [speed, setSpeed] = useState<number>(30);
  const autoStopAtRef = useRef<number | null>(null);

  const [leftTab, setLeftTab] = useState<LeftPanelTab>('food');
  const [selectedOrgan, setSelectedOrgan] = useState<InspectableOrganId | null>(null);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);

  const [compareEnabled, setCompareEnabled] = useState<boolean>(true);
  const compareScenario = useMemo<ScenarioConfig>(() => {
    const targetId = activePresetId === 'optimal_routine' ? 'office_standard' : 'optimal_routine';
    return SCENARIO_PRESETS.find((p) => p.id === targetId) ?? SCENARIO_PRESETS[2];
  }, [activePresetId]);

  // Scenario presets may leave the ambient fields unset; the engine's own defaults are
  // mirrored here so the sliders always have a concrete value to show.
  const environment = useMemo<EnvironmentSettings>(
    () => ({
      ambientTempC: scenario.ambientTempC ?? 23,
      relativeHumidityPct: scenario.relativeHumidityPct ?? 50,
      altitudeM: scenario.altitudeM ?? 40,
      clothingClo: scenario.clothingClo ?? 0.8,
    }),
    [scenario.ambientTempC, scenario.relativeHumidityPct, scenario.altitudeM, scenario.clothingClo],
  );

  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('organsFront');
  const [layerMode, setLayerMode] = useState<BodyLayerMode>('organs');
  const [postureMode, setPostureMode] = useState<BodyPostureMode>('standing');

  const [livePose, setLivePose] = useState<LivePoseOverride>({
    enabled: false,
    neckAngleDeg: 28,
    slouchFactor: 0.45,
    movementPulse: 0.0,
    stressLevel: 0.35,
  });

  const simA = useMemo(() => runSimulation(profile, scenario), [profile, scenario]);
  const simB = useMemo(() => runSimulation(profile, compareScenario), [profile, compareScenario]);

  const activeLunchMeal = useMemo(() => {
    const meals = scenario.events
      .filter((e) => e.type === 'meal')
      .sort((a, b) => Math.abs(a.timeMin - LUNCH_TIME_MIN) - Math.abs(b.timeMin - LUNCH_TIME_MIN));
    return meals[0];
  }, [scenario.events]);

  useEffect(() => {
    if (!isPlaying) return;
    const interval = window.setInterval(() => {
      setCurrentTimeMin((prev) => {
        const next = prev + (speed >= 120 ? 10 : 5);
        if (autoStopAtRef.current !== null && next >= autoStopAtRef.current) {
          const stopVal = autoStopAtRef.current;
          autoStopAtRef.current = null;
          setIsPlaying(false);
          return stopVal;
        }
        return next > 1440 ? 0 : next;
      });
    }, speed === 1 ? 1000 : speed === 30 ? 190 : 95);
    return () => window.clearInterval(interval);
  }, [isPlaying, speed]);

  const stepIndex = Math.max(
    0,
    Math.min(simA.steps.length - 1, Math.round(currentTimeMin / STEP_MINUTES)),
  );
  const timelineStep = simA.steps[stepIndex];

  const activeStep = useMemo(() => {
    if (!livePose.enabled) return timelineStep;
    return computeInstantPoseLoads(
      timelineStep,
      livePose.neckAngleDeg,
      livePose.slouchFactor,
      livePose.movementPulse,
      livePose.stressLevel,
      profile.weightKg,
      simA.calibration.heightMomentMult,
    );
  }, [livePose, timelineStep, profile.weightKg, simA.calibration.heightMomentMult]);

  const handleSelectPreset = (presetId: string) => {
    const found = SCENARIO_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    autoStopAtRef.current = null;
    setActivePresetId(presetId);
    setScenario(cloneScenario(found));
    setLivePose((prev) => ({ ...prev, enabled: false }));
  };

  const patchLunchMeal = (patch: { foodOrder?: FoodOrder; eatingSpeed?: EatingSpeed }) => {
    setScenario((prev) => {
      const targetLunch = prev.events
        .filter((e) => e.type === 'meal')
        .sort((a, b) => Math.abs(a.timeMin - LUNCH_TIME_MIN) - Math.abs(b.timeMin - LUNCH_TIME_MIN))[0];
      if (!targetLunch) return prev;
      return {
        ...prev,
        events: prev.events.map((ev) =>
          ev.id === targetLunch.id ? { ...ev, ...patch } : ev,
        ),
      };
    });
  };

  const handleSelectFood = (presetId: FoodPresetId) => {
    const preset = FOOD_PRESET_MAP[presetId];
    autoStopAtRef.current = null;
    setIsPlaying(false);
    setLivePose((prev) => ({ ...prev, enabled: false }));

    setScenario((prev) => {
      const targetLunch = prev.events.find(
        (e) => e.type === 'meal' && Math.abs(e.timeMin - LUNCH_TIME_MIN) <= 60,
      );
      const lunchTime = targetLunch ? targetLunch.timeMin : LUNCH_TIME_MIN;
      const newMeal = {
        ...createMealEventFromFood(presetId, lunchTime, targetLunch?.id ?? 'lab-meal-main'),
        foodOrder: targetLunch?.foodOrder ?? 'balanced',
        eatingSpeed: targetLunch?.eatingSpeed ?? 'normal',
      };

      const filtered = prev.events.filter(
        (e) => e.id !== targetLunch?.id && e.id !== 'lab-paired-water',
      );
      const nextEvents = [...filtered, newMeal];
      if (preset.pairedWaterMl) {
        nextEvents.push({
          id: 'lab-paired-water',
          type: 'water',
          label: '동반 미온수',
          timeMin: lunchTime,
          durationMin: 15,
          waterMl: preset.pairedWaterMl,
        });
      }
      return { ...prev, events: nextEvents };
    });

    setCurrentTimeMin((activeLunchMeal?.timeMin ?? LUNCH_TIME_MIN) + 30);
    setLayerMode('organs');
    setSelectedOrgan(null);
    setCameraPreset('organsFront');
  };

  const handleReplayPostMeal = () => {
    const mealStart = activeLunchMeal?.timeMin ?? LUNCH_TIME_MIN;
    setLivePose((prev) => ({ ...prev, enabled: false }));
    setSelectedOrgan(null);
    setLayerMode('organs');
    setCameraPreset('organsFront');
    setSpeed(30);
    setCurrentTimeMin(Math.max(0, mealStart - 10));
    autoStopAtRef.current = Math.min(1440, mealStart + 360);
    setIsPlaying(true);
  };

  const handleSelectOrgan = (id: InspectableOrganId | null) => {
    setSelectedOrgan(id);
    if (id === 'cervical_spine') {
      setLayerMode((prev) => (prev === 'organs' ? 'dual' : prev));
    }
  };

  return (
    <div className="studio-shell">
      {/* Compact Top Header */}
      <header className="top-bar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true" />
          <div>
            <h1>3D 인체 생체 상태 디지털 트윈</h1>
            <span className="brand-sub">v3.0 · 다계통 생리 엔진 · 실시간 임상 생체 지표 디지털 트윈</span>
          </div>
        </div>

        <nav className="preset-bar" aria-label="시나리오 프리셋">
          {SCENARIO_PRESETS.map((p) => (
            <button
              key={p.id}
              id={`preset-${p.id}`}
              type="button"
              className={`preset-btn ${activePresetId === p.id ? 'is-active' : ''}`}
              onClick={() => handleSelectPreset(p.id)}
              title={p.subtitle}
            >
              {p.name}
            </button>
          ))}
        </nav>

        <div className="top-right">
          <button
            id="btn-compare-ab"
            type="button"
            className={`compare-toggle ${compareEnabled ? 'is-active' : ''}`}
            onClick={() => setCompareEnabled((v) => !v)}
          >
            <GitCompare size={14} />
            <span>A/B 비교</span>
          </button>
          <span className="medical-badge" title="의학적 진단 도구가 아닌 시뮬레이션 참고용 모델입니다">
            <ShieldAlert size={13} />
            참고용
          </span>
        </div>
      </header>

      {/* 3-Column Fixed Studio Workspace */}
      <main className="studio-main">
        <LeftStudioPanel
          activeTab={leftTab}
          onTabChange={setLeftTab}
          activeFoodId={activeLunchMeal?.foodPresetId}
          activeFoodOrder={activeLunchMeal?.foodOrder ?? 'balanced'}
          activeEatingSpeed={activeLunchMeal?.eatingSpeed ?? 'normal'}
          onSelectFood={handleSelectFood}
          onFoodOrderChange={(order) => patchLunchMeal({ foodOrder: order })}
          onEatingSpeedChange={(spd) => patchLunchMeal({ eatingSpeed: spd })}
          onReplayPostMeal={handleReplayPostMeal}
          livePose={
            livePose.enabled
              ? livePose
              : {
                  enabled: false,
                  neckAngleDeg: timelineStep.effectiveNeckAngleDeg,
                  slouchFactor: timelineStep.effectiveSlouchFactor,
                  movementPulse: timelineStep.movementPulse,
                  stressLevel: timelineStep.activeStress,
                }
          }
          organs={activeStep.organs}
          onLivePoseChange={(next) => {
            if (next.enabled) setIsPlaying(false);
            setLivePose(next);
          }}
          profile={profile}
          calibration={simA.calibration}
          sleepQualityPrev={scenario.sleepQualityPrev}
          onProfileChange={setProfile}
          onSleepQualityChange={(v) =>
            setScenario((prev) => ({ ...prev, sleepQualityPrev: v }))
          }
          environment={environment}
          onEnvironmentChange={(patch) => setScenario((prev) => ({ ...prev, ...patch }))}
        />

        <div className="studio-center">
          <HumanBody3D
            profile={profile}
            calibration={simA.calibration}
            step={activeStep}
            cameraPreset={cameraPreset}
            layerMode={layerMode}
            postureMode={postureMode}
            isLiveOverride={livePose.enabled}
            selectedOrgan={selectedOrgan}
            onSelectOrgan={handleSelectOrgan}
            onCameraPresetChange={setCameraPreset}
            onLayerModeChange={setLayerMode}
            onPostureModeChange={setPostureMode}
          />
        </div>

        <OrganInspector
          step={activeStep}
          steps={simA.steps}
          selectedOrgan={selectedOrgan}
          cascadeLogs={simA.cascadeLogs}
          longTerm={simA.longTerm}
          onSelectOrgan={handleSelectOrgan}
          onSelectTime={(min) => {
            autoStopAtRef.current = null;
            setLivePose((prev) => (prev.enabled ? { ...prev, enabled: false } : prev));
            setCurrentTimeMin(min);
          }}
        />
      </main>

      {/* Slide-Up Analytics & Event Editor Drawer */}
      {drawerOpen && (
        <div className="analytics-drawer" aria-label="24시간 차트 및 이벤트 편집 드로어">
          <div className="drawer-inner">
            <TimelineEditor
              events={scenario.events}
              currentTimeMin={currentTimeMin}
              isPlaying={isPlaying}
              speed={speed}
              compareEnabled={compareEnabled}
              compareLabel={compareScenario.name}
              summaryA={simA.summary}
              summaryB={simB.summary}
              onTimeChange={(min) => {
                autoStopAtRef.current = null;
                setLivePose((prev) => (prev.enabled ? { ...prev, enabled: false } : prev));
                setCurrentTimeMin(min);
              }}
              onTogglePlay={() => {
                autoStopAtRef.current = null;
                setLivePose((prev) => (prev.enabled ? { ...prev, enabled: false } : prev));
                setIsPlaying((p) => !p);
              }}
              onSpeedChange={setSpeed}
              onEventsChange={(events) => setScenario((prev) => ({ ...prev, events }))}
            />
            <BioCharts
              stepsA={simA.steps}
              stepsB={simB.steps}
              compareEnabled={compareEnabled}
              compareLabel={compareScenario.name}
              currentTimeMin={currentTimeMin}
              cascadeLogs={simA.cascadeLogs}
              longTerm={simA.longTerm}
              onSelectTime={(min) => {
                autoStopAtRef.current = null;
                setLivePose((prev) => (prev.enabled ? { ...prev, enabled: false } : prev));
                setCurrentTimeMin(min);
              }}
            />
          </div>
        </div>
      )}

      {/* Fixed Bottom Compact Timeline Dock */}
      <footer className="timeline-dock" aria-label="고정 타임라인 컨트롤 독">
        <button
          id="dock-play-pause"
          type="button"
          className="btn-play"
          onClick={() => {
            autoStopAtRef.current = null;
            setLivePose((prev) => (prev.enabled ? { ...prev, enabled: false } : prev));
            setIsPlaying((p) => !p);
          }}
          aria-label={isPlaying ? '일시정지' : '재생'}
        >
          {isPlaying ? <Pause size={15} /> : <Play size={15} />}
        </button>

        <div className="dock-clock">
          <span className="tabular dock-time">{formatSimTime(currentTimeMin)}</span>
          <span className="dock-meta tabular">{simA.summary.computeTimeMs.toFixed(1)}ms</span>
        </div>

        <div className="segmented speed-seg" role="group" aria-label="재생 배속">
          {[1, 30, 120].map((sp) => (
            <button
              key={sp}
              id={`dock-speed-${sp}`}
              type="button"
              className={speed === sp ? 'is-active' : ''}
              onClick={() => setSpeed(sp)}
            >
              {sp}x
            </button>
          ))}
        </div>

        <div className="dock-scrubber">
          {/* Subtle event markers along the 24h track */}
          <div className="dock-markers" aria-hidden="true">
            {scenario.events
              .filter((e) => e.type === 'meal' || e.type === 'caffeine')
              .map((e) => (
                <span
                  key={e.id}
                  className={`dock-dot ${e.type === 'meal' ? 'is-meal' : 'is-caf'}`}
                  style={{ left: `${(e.timeMin / 1440) * 100}%` }}
                  title={`${formatSimTime(e.timeMin)} ${e.label}`}
                />
              ))}
          </div>
          <input
            id="dock-timeline-scrubber"
            type="range"
            min={0}
            max={1440}
            step={5}
            value={currentTimeMin}
            onChange={(e) => {
              autoStopAtRef.current = null;
              setLivePose((prev) => (prev.enabled ? { ...prev, enabled: false } : prev));
              setCurrentTimeMin(Number(e.target.value));
            }}
            aria-label="24시간 타임라인 스크러버"
          />
          <div className="dock-ticks tabular">
            <span>06:00</span>
            <span>12:00</span>
            <span>18:00</span>
            <span>00:00</span>
            <span>06:00</span>
          </div>
        </div>

        {compareEnabled && (
          <div className="dock-delta tabular" title={`기준안(${compareScenario.name}) 대비`}>
            <span>
              집중{' '}
              <strong
                className={
                  simA.summary.avgFocusScore >= simB.summary.avgFocusScore ? 'delta-good' : 'delta-bad'
                }
              >
                {simA.summary.avgFocusScore - simB.summary.avgFocusScore >= 0 ? '+' : ''}
                {simA.summary.avgFocusScore - simB.summary.avgFocusScore}
              </strong>
            </span>
            <span>
              역류{' '}
              <strong
                className={
                  simA.summary.peakGerdRisk <= simB.summary.peakGerdRisk ? 'delta-good' : 'delta-bad'
                }
              >
                {simA.summary.peakGerdRisk - simB.summary.peakGerdRisk >= 0 ? '+' : ''}
                {simA.summary.peakGerdRisk - simB.summary.peakGerdRisk}
              </strong>
            </span>
          </div>
        )}

        <button
          id="btn-toggle-drawer"
          type="button"
          className={`btn-drawer-toggle ${drawerOpen ? 'is-open' : ''}`}
          onClick={() => setDrawerOpen((o) => !o)}
        >
          <span>차트 · 이벤트 편집</span>
          {drawerOpen ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
        </button>
      </footer>
    </div>
  );
}

export default App;
