import React, { useState } from 'react';
import {
  Activity,
  Brain,
  Coffee,
  Droplets,
  Pause,
  Play,
  Plus,
  Flame,
  Trash2,
  Utensils,
  X,
} from 'lucide-react';
import { formatSimTime } from '../../engine/calibrator';
import { FOOD_PRESETS, getFoodPatchFromPreset } from '../../engine/foodCatalog';
import type { FoodPresetId, SimulationSummary, TimelineEvent, TimelineEventType } from '../../types/simulator';

interface TimelineEditorProps {
  events: TimelineEvent[];
  currentTimeMin: number;
  isPlaying: boolean;
  speed: number;
  compareEnabled: boolean;
  compareLabel: string;
  summaryA: SimulationSummary;
  summaryB?: SimulationSummary;
  onTimeChange: (min: number) => void;
  onTogglePlay: () => void;
  onSpeedChange: (speed: number) => void;
  onEventsChange: (next: TimelineEvent[]) => void;
}

const EVENT_META: Record<
  TimelineEventType,
  { label: string; colorClass: string; icon: React.ReactNode }
> = {
  meal: { label: '식사', colorClass: 'ev-meal', icon: <Utensils size={12} /> },
  caffeine: { label: '카페인', colorClass: 'ev-caffeine', icon: <Coffee size={12} /> },
  water: { label: '수분', colorClass: 'ev-water', icon: <Droplets size={12} /> },
  posture: { label: '자세', colorClass: 'ev-posture', icon: <Activity size={12} /> },
  movement: { label: '스트레칭', colorClass: 'ev-movement', icon: <Activity size={12} /> },
  exercise: { label: '운동', colorClass: 'ev-exercise', icon: <Flame size={12} /> },
  stress: { label: '스트레스', colorClass: 'ev-stress', icon: <Brain size={12} /> },
};

function createDefaultEvent(type: TimelineEventType, timeMin: number): TimelineEvent {
  const id = `ev-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  switch (type) {
    case 'meal':
      return { id, type, label: '추가 식사', timeMin, durationMin: 25, mealGlycemicLoad: 60, mealProteinFat: 0.4 };
    case 'exercise':
      // A 40 minute run at 9 METs: hard enough to cross the lactate threshold.
      return { id, type, label: '달리기', timeMin, durationMin: 40, exerciseMets: 9 };
    case 'caffeine':
      return { id, type, label: '커피/카페인', timeMin, durationMin: 15, caffeineMg: 150 };
    case 'water':
      return { id, type, label: '물 보충', timeMin, durationMin: 15, waterMl: 350 };
    case 'posture':
      return { id, type, label: '데스크 작업', timeMin, durationMin: 120, neckAngleDeg: 30, slouchFactor: 0.5 };
    case 'movement':
      return { id, type, label: '스트레칭', timeMin, durationMin: 15, movementPulse: 0.85 };
    case 'stress':
      return { id, type, label: '집중 스트레스', timeMin, durationMin: 90, stressLevel: 0.65 };
  }
}

const HOUR_TICKS = [0, 180, 360, 540, 720, 900, 1080, 1260, 1440];

export const TimelineEditor: React.FC<TimelineEditorProps> = ({
  events,
  currentTimeMin,
  isPlaying,
  speed,
  compareEnabled,
  compareLabel,
  summaryA,
  summaryB,
  onTimeChange,
  onTogglePlay,
  onSpeedChange,
  onEventsChange,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showAddMenu, setShowAddMenu] = useState(false);

  const selectedEvent = events.find((e) => e.id === selectedId) ?? null;

  const updateEvent = (id: string, patch: Partial<TimelineEvent>) => {
    onEventsChange(events.map((ev) => (ev.id === id ? { ...ev, ...patch } : ev)));
  };

  const deleteEvent = (id: string) => {
    onEventsChange(events.filter((ev) => ev.id !== id));
    if (selectedId === id) setSelectedId(null);
  };

  const handleAddEvent = (type: TimelineEventType) => {
    const snapped = Math.min(1380, Math.max(0, Math.round(currentTimeMin / 15) * 15));
    const newEv = createDefaultEvent(type, snapped);
    onEventsChange([...events, newEv]);
    setSelectedId(newEv.id);
    setShowAddMenu(false);
  };

  const sortedEvents = [...events].sort((a, b) => a.timeMin - b.timeMin);

  return (
    <section className="card timeline-card" aria-label="24시간 이벤트 타임라인 에디터">
      {/* Transport Bar */}
      <div className="tl-header">
        <div className="tl-transport">
          <button
            id="btn-play-pause"
            type="button"
            className="btn-play"
            onClick={onTogglePlay}
            aria-label={isPlaying ? '일시정지' : '재생'}
          >
            {isPlaying ? <Pause size={15} /> : <Play size={15} />}
          </button>
          <div className="tl-clock-wrap">
            <span className="tl-clock tabular">{formatSimTime(currentTimeMin)}</span>
            <span className="tl-clock-sub">
              {currentTimeMin >= 1020 ? '수면 회복' : '활동 구간'} · 연산{' '}
              <span className="tabular">{summaryA.computeTimeMs.toFixed(1)}ms</span>
            </span>
          </div>
          <div className="segmented speed-seg" role="group" aria-label="재생 배속">
            {[1, 30, 120].map((sp) => (
              <button
                key={sp}
                id={`speed-${sp}`}
                type="button"
                className={speed === sp ? 'is-active' : ''}
                onClick={() => onSpeedChange(sp)}
              >
                {sp}x
              </button>
            ))}
          </div>
        </div>

        <div className="tl-actions">
          {compareEnabled && summaryB && (
            <div className="ab-summary tabular" title={`기준안(${compareLabel}) 대비 현재안 변화`}>
              <span>
                평균 집중력{' '}
                <strong
                  className={
                    summaryA.avgFocusScore >= summaryB.avgFocusScore ? 'delta-good' : 'delta-bad'
                  }
                >
                  {summaryA.avgFocusScore - summaryB.avgFocusScore >= 0 ? '+' : ''}
                  {summaryA.avgFocusScore - summaryB.avgFocusScore}
                </strong>
              </span>
              <span>
                피크 경추{' '}
                <strong
                  className={
                    summaryA.peakCervicalLoad <= summaryB.peakCervicalLoad
                      ? 'delta-good'
                      : 'delta-bad'
                  }
                >
                  {summaryA.peakCervicalLoad - summaryB.peakCervicalLoad >= 0 ? '+' : ''}
                  {summaryA.peakCervicalLoad - summaryB.peakCervicalLoad}
                </strong>
              </span>
            </div>
          )}

          <div className="add-event-wrap">
            <button
              id="btn-add-event"
              type="button"
              className="btn-add-ev"
              onClick={() => setShowAddMenu((s) => !s)}
            >
              <Plus size={14} />
              이벤트 추가
            </button>
            {showAddMenu && (
              <div className="add-event-menu">
                {(Object.keys(EVENT_META) as TimelineEventType[]).map((type) => (
                  <button
                    key={type}
                    id={`add-ev-${type}`}
                    type="button"
                    onClick={() => handleAddEvent(type)}
                  >
                    {EVENT_META[type].icon}
                    <span>{EVENT_META[type].label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 24h Scrubber */}
      <div className="tl-scrubber-wrap">
        <div className="sleep-band" style={{ left: `${(1020 / 1440) * 100}%`, width: `${(420 / 1440) * 100}%` }}>
          <span>수면 회복 (23:00–06:00)</span>
        </div>
        <input
          id="timeline-scrubber"
          type="range"
          min={0}
          max={1440}
          step={5}
          value={currentTimeMin}
          onChange={(e) => onTimeChange(Number(e.target.value))}
          aria-label="24시간 시뮬레이션 시각 탐색"
        />
        <div className="tl-ticks tabular">
          {HOUR_TICKS.map((m) => (
            <span key={m}>{formatSimTime(m)}</span>
          ))}
        </div>
      </div>

      {/* Event Chips */}
      <div className="tl-chips" aria-label="배치된 일과 이벤트 목록">
        {sortedEvents.map((ev) => {
          const meta = EVENT_META[ev.type];
          const isSelected = ev.id === selectedId;
          return (
            <button
              key={ev.id}
              type="button"
              className={`ev-chip ${meta.colorClass} ${isSelected ? 'is-selected' : ''}`}
              onClick={() => {
                setSelectedId(isSelected ? null : ev.id);
                onTimeChange(ev.timeMin);
              }}
            >
              {meta.icon}
              <span className="tabular ev-time">{formatSimTime(ev.timeMin)}</span>
              <span className="ev-name">{ev.label}</span>
            </button>
          );
        })}
      </div>

      {/* Selected Event Editor Drawer */}
      {selectedEvent && (
        <div className="ev-editor">
          <div className="ev-editor-head">
            <div className="ev-editor-title">
              <span className={`ev-dot ${EVENT_META[selectedEvent.type].colorClass}`} />
              <input
                id="ev-edit-label"
                type="text"
                className="ev-label-input"
                value={selectedEvent.label}
                onChange={(e) => updateEvent(selectedEvent.id, { label: e.target.value })}
              />
            </div>
            <div className="ev-editor-actions">
              <button
                id="btn-delete-event"
                type="button"
                className="btn-icon-danger"
                onClick={() => deleteEvent(selectedEvent.id)}
                title="이벤트 삭제"
              >
                <Trash2 size={14} />
              </button>
              <button
                type="button"
                className="btn-icon-ghost"
                onClick={() => setSelectedId(null)}
                title="편집기 닫기"
              >
                <X size={14} />
              </button>
            </div>
          </div>

          <div className="ev-editor-grid">
            <div className="slider-row">
              <div className="slider-label">
                <label htmlFor="ev-edit-time">시각</label>
                <span className="tabular value-tag">{formatSimTime(selectedEvent.timeMin)}</span>
              </div>
              <input
                id="ev-edit-time"
                type="range"
                min={0}
                max={1380}
                step={5}
                value={selectedEvent.timeMin}
                onChange={(e) => {
                  const nextTime = Number(e.target.value);
                  updateEvent(selectedEvent.id, { timeMin: nextTime });
                  onTimeChange(nextTime);
                }}
              />
            </div>

            <div className="slider-row">
              <div className="slider-label">
                <label htmlFor="ev-edit-duration">지속시간</label>
                <span className="tabular value-tag">{selectedEvent.durationMin}분</span>
              </div>
              <input
                id="ev-edit-duration"
                type="range"
                min={15}
                max={selectedEvent.type === 'posture' || selectedEvent.type === 'stress' ? 480 : 60}
                step={5}
                value={selectedEvent.durationMin}
                onChange={(e) => updateEvent(selectedEvent.id, { durationMin: Number(e.target.value) })}
              />
            </div>

            {selectedEvent.type === 'meal' && (
              <>
                <div className="field-stack">
                  <label htmlFor="ev-edit-food-preset" className="field-label">
                    음식 프리셋 빠른 선택
                  </label>
                  <select
                    id="ev-edit-food-preset"
                    value={selectedEvent.foodPresetId ?? ''}
                    onChange={(e) => {
                      const val = e.target.value as FoodPresetId;
                      if (!val) return;
                      updateEvent(selectedEvent.id, getFoodPatchFromPreset(val));
                    }}
                  >
                    <option value="">직접 입력</option>
                    {FOOD_PRESETS.map((fp) => (
                      <option key={fp.id} value={fp.id}>
                        {fp.name} ({fp.tag})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="slider-row">
                  <div className="slider-label">
                    <label htmlFor="ev-edit-gl">혈당 부하 (GL)</label>
                    <span className="tabular value-tag">{selectedEvent.mealGlycemicLoad ?? 50}</span>
                  </div>
                  <input
                    id="ev-edit-gl"
                    type="range"
                    min={10}
                    max={100}
                    step={2}
                    value={selectedEvent.mealGlycemicLoad ?? 50}
                    onChange={(e) =>
                      updateEvent(selectedEvent.id, { mealGlycemicLoad: Number(e.target.value) })
                    }
                  />
                </div>
                <div className="slider-row">
                  <div className="slider-label">
                    <label htmlFor="ev-edit-pf">단백질·지방 복합도</label>
                    <span className="tabular value-tag">
                      {Math.round((selectedEvent.mealProteinFat ?? 0.4) * 100)}%
                    </span>
                  </div>
                  <input
                    id="ev-edit-pf"
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={selectedEvent.mealProteinFat ?? 0.4}
                    onChange={(e) =>
                      updateEvent(selectedEvent.id, { mealProteinFat: Number(e.target.value) })
                    }
                  />
                </div>
                <div className="slider-row">
                  <div className="slider-label">
                    <label htmlFor="ev-edit-vol">식사량 (부피)</label>
                    <span className="tabular value-tag">{selectedEvent.mealVolumeG ?? 480} g</span>
                  </div>
                  <input
                    id="ev-edit-vol"
                    type="range"
                    min={100}
                    max={900}
                    step={20}
                    value={selectedEvent.mealVolumeG ?? 480}
                    onChange={(e) =>
                      updateEvent(selectedEvent.id, { mealVolumeG: Number(e.target.value) })
                    }
                  />
                </div>
                <div className="slider-row">
                  <div className="slider-label">
                    <label htmlFor="ev-edit-fat">지방 비율 (위 배출 지연)</label>
                    <span className="tabular value-tag">
                      {Math.round((selectedEvent.mealFatRatio ?? 0.35) * 100)}%
                    </span>
                  </div>
                  <input
                    id="ev-edit-fat"
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={selectedEvent.mealFatRatio ?? 0.35}
                    onChange={(e) =>
                      updateEvent(selectedEvent.id, { mealFatRatio: Number(e.target.value) })
                    }
                  />
                </div>
                <div className="slider-row">
                  <div className="slider-label">
                    <label htmlFor="ev-edit-fiber">식이섬유 (대장 연동)</label>
                    <span className="tabular value-tag">{selectedEvent.mealFiberG ?? 4} g</span>
                  </div>
                  <input
                    id="ev-edit-fiber"
                    type="range"
                    min={0}
                    max={25}
                    step={1}
                    value={selectedEvent.mealFiberG ?? 4}
                    onChange={(e) =>
                      updateEvent(selectedEvent.id, { mealFiberG: Number(e.target.value) })
                    }
                  />
                </div>
                <div className="slider-row">
                  <div className="slider-label">
                    <label htmlFor="ev-edit-sodium">나트륨 (신장·팽만)</label>
                    <span className="tabular value-tag">{selectedEvent.mealSodiumMg ?? 750} mg</span>
                  </div>
                  <input
                    id="ev-edit-sodium"
                    type="range"
                    min={50}
                    max={2500}
                    step={50}
                    value={selectedEvent.mealSodiumMg ?? 750}
                    onChange={(e) =>
                      updateEvent(selectedEvent.id, { mealSodiumMg: Number(e.target.value) })
                    }
                  />
                </div>
                <div className="slider-row">
                  <div className="slider-label">
                    <label htmlFor="ev-edit-spice">매운맛 (위산·자극)</label>
                    <span className="tabular value-tag">
                      {Math.round((selectedEvent.mealSpiciness ?? 0) * 100)}%
                    </span>
                  </div>
                  <input
                    id="ev-edit-spice"
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={selectedEvent.mealSpiciness ?? 0}
                    onChange={(e) =>
                      updateEvent(selectedEvent.id, { mealSpiciness: Number(e.target.value) })
                    }
                  />
                </div>
                <div className="slider-row">
                  <div className="slider-label">
                    <label htmlFor="ev-edit-alcohol">알코올 (간 해독 부하)</label>
                    <span className="tabular value-tag">{selectedEvent.mealAlcoholG ?? 0} g</span>
                  </div>
                  <input
                    id="ev-edit-alcohol"
                    type="range"
                    min={0}
                    max={60}
                    step={2}
                    value={selectedEvent.mealAlcoholG ?? 0}
                    onChange={(e) =>
                      updateEvent(selectedEvent.id, { mealAlcoholG: Number(e.target.value) })
                    }
                  />
                </div>
              </>
            )}

            {selectedEvent.type === 'caffeine' && (
              <div className="slider-row">
                <div className="slider-label">
                  <label htmlFor="ev-edit-caf">카페인 섭취량</label>
                  <span className="tabular value-tag">{selectedEvent.caffeineMg ?? 150} mg</span>
                </div>
                <input
                  id="ev-edit-caf"
                  type="range"
                  min={20}
                  max={400}
                  step={10}
                  value={selectedEvent.caffeineMg ?? 150}
                  onChange={(e) =>
                    updateEvent(selectedEvent.id, { caffeineMg: Number(e.target.value) })
                  }
                />
              </div>
            )}

            {selectedEvent.type === 'water' && (
              <div className="slider-row">
                <div className="slider-label">
                  <label htmlFor="ev-edit-water">수분 섭취량</label>
                  <span className="tabular value-tag">{selectedEvent.waterMl ?? 300} ml</span>
                </div>
                <input
                  id="ev-edit-water"
                  type="range"
                  min={50}
                  max={1000}
                  step={50}
                  value={selectedEvent.waterMl ?? 300}
                  onChange={(e) =>
                    updateEvent(selectedEvent.id, { waterMl: Number(e.target.value) })
                  }
                />
              </div>
            )}

            {selectedEvent.type === 'posture' && (
              <>
                <div className="slider-row">
                  <div className="slider-label">
                    <label htmlFor="ev-edit-neck">경추 전방 각도</label>
                    <span className="tabular value-tag">{selectedEvent.neckAngleDeg ?? 25}°</span>
                  </div>
                  <input
                    id="ev-edit-neck"
                    type="range"
                    min={0}
                    max={60}
                    step={1}
                    value={selectedEvent.neckAngleDeg ?? 25}
                    onChange={(e) =>
                      updateEvent(selectedEvent.id, { neckAngleDeg: Number(e.target.value) })
                    }
                  />
                </div>
                <div className="slider-row">
                  <div className="slider-label">
                    <label htmlFor="ev-edit-slouch">흉추 굽음</label>
                    <span className="tabular value-tag">
                      {Math.round((selectedEvent.slouchFactor ?? 0.4) * 100)}%
                    </span>
                  </div>
                  <input
                    id="ev-edit-slouch"
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={selectedEvent.slouchFactor ?? 0.4}
                    onChange={(e) =>
                      updateEvent(selectedEvent.id, { slouchFactor: Number(e.target.value) })
                    }
                  />
                </div>
              </>
            )}

            {selectedEvent.type === 'movement' && (
              <div className="slider-row">
                <div className="slider-label">
                  <label htmlFor="ev-edit-mv">회복 활동 강도</label>
                  <span className="tabular value-tag">
                    {Math.round((selectedEvent.movementPulse ?? 0.85) * 100)}%
                  </span>
                </div>
                <input
                  id="ev-edit-mv"
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={selectedEvent.movementPulse ?? 0.85}
                  onChange={(e) =>
                    updateEvent(selectedEvent.id, { movementPulse: Number(e.target.value) })
                  }
                />
              </div>
            )}

            {selectedEvent.type === 'stress' && (
              <div className="slider-row">
                <div className="slider-label">
                  <label htmlFor="ev-edit-stress">스트레스 강도</label>
                  <span className="tabular value-tag">
                    {Math.round((selectedEvent.stressLevel ?? 0.5) * 100)}%
                  </span>
                </div>
                <input
                  id="ev-edit-stress"
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={selectedEvent.stressLevel ?? 0.5}
                  onChange={(e) =>
                    updateEvent(selectedEvent.id, { stressLevel: Number(e.target.value) })
                  }
                />
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
