import { useEffect, useMemo, useRef, useState } from 'react';
import { GitCompare, ShieldAlert } from 'lucide-react';
import { BioCharts } from './components/charts/BioCharts';
import { FoodLabPanel } from './components/food/FoodLabPanel';
import { ProfilePanel } from './components/profile/ProfilePanel';
import { TimelineEditor } from './components/timeline/TimelineEditor';
import { HumanBody3D } from './components/viewport/HumanBody3D';
import { createMealEventFromFood, FOOD_PRESET_MAP } from './engine/foodCatalog';
import { cloneScenario, DEFAULT_USER_PROFILE, SCENARIO_PRESETS } from './engine/presets';
import { computeInstantPoseLoads, runSimulation, STEP_MINUTES } from './engine/simulator';
import type {
  BodyLayerMode,
  BodyPostureMode,
  CameraPreset,
  FoodPresetId,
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

  // Start at 12:45 (405 min since 06:00, 30m after lunch) in Organs X-Ray Front view
  // so users immediately experience animated 3D stomach, heart, liver, gallbladder, pancreas & intestines!
  const [currentTimeMin, setCurrentTimeMin] = useState<number>(405);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [speed, setSpeed] = useState<number>(30);
  const autoStopAtRef = useRef<number | null>(null);

  const [compareEnabled, setCompareEnabled] = useState<boolean>(true);
  const compareScenario = useMemo<ScenarioConfig>(() => {
    const targetId = activePresetId === 'optimal_routine' ? 'office_standard' : 'optimal_routine';
    return SCENARIO_PRESETS.find((p) => p.id === targetId) ?? SCENARIO_PRESETS[2];
  }, [activePresetId]);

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

  // Determine active lunch food preset for highlighting in FoodLabPanel
  const activeLunchMeal = useMemo(() => {
    const meals = scenario.events
      .filter((e) => e.type === 'meal')
      .sort((a, b) => Math.abs(a.timeMin - LUNCH_TIME_MIN) - Math.abs(b.timeMin - LUNCH_TIME_MIN));
    return meals[0];
  }, [scenario.events]);

  // Playback timer (supports bounded 6h post-meal auto replay)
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
      const newMeal = createMealEventFromFood(presetId, lunchTime, targetLunch?.id ?? 'lab-meal-main');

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

    // Jump to ~30 min post-meal when stomach/gallbladder/liver/blood flow activity surges
    setCurrentTimeMin((activeLunchMeal?.timeMin ?? LUNCH_TIME_MIN) + 30);
    setLayerMode('organs');
    setCameraPreset('organsFront');
  };

  const handleReplayPostMeal = () => {
    const mealStart = activeLunchMeal?.timeMin ?? LUNCH_TIME_MIN;
    setLivePose((prev) => ({ ...prev, enabled: false }));
    setLayerMode('organs');
    setCameraPreset('organsFront');
    setSpeed(30);
    setCurrentTimeMin(Math.max(0, mealStart - 10));
    autoStopAtRef.current = Math.min(1440, mealStart + 360);
    setIsPlaying(true);
  };

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true" />
          <div>
            <h1>3D 인체 생체 상태 디지털 트윈</h1>
            <span className="brand-sub">자세 · 심리 · 음식 · 장기 운동 교차 피드백 시뮬레이터 v1.2</span>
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
            참고용 모델
          </span>
        </div>
      </header>

      <main className="workspace-grid">
        <ProfilePanel
          profile={profile}
          calibration={simA.calibration}
          sleepQualityPrev={scenario.sleepQualityPrev}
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
          onProfileChange={setProfile}
          onSleepQualityChange={(v) =>
            setScenario((prev) => ({ ...prev, sleepQualityPrev: v }))
          }
          onLivePoseChange={(next) => {
            if (next.enabled) setIsPlaying(false);
            setLivePose(next);
          }}
        />

        <div className="main-stage">
          <HumanBody3D
            profile={profile}
            calibration={simA.calibration}
            step={activeStep}
            cameraPreset={cameraPreset}
            layerMode={layerMode}
            postureMode={postureMode}
            isLiveOverride={livePose.enabled}
            onCameraPresetChange={setCameraPreset}
            onLayerModeChange={setLayerMode}
            onPostureModeChange={setPostureMode}
          />

          <FoodLabPanel
            organs={activeStep.organs}
            activeFoodId={activeLunchMeal?.foodPresetId}
            onSelectFood={handleSelectFood}
            onReplayPostMeal={handleReplayPostMeal}
          />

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
      </main>
    </div>
  );
}

export default App;
