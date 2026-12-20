export type BiologicalSex = 'male' | 'female';

export type EthnicityGroup =
  | 'east_asian'
  | 'south_asian'
  | 'european'
  | 'african'
  | 'other';

export type CaffeineMetabolism = 'fast' | 'normal' | 'slow';

export interface CalibrationOverrides {
  glucoseSensitivity?: number | null;
  insulinSensitivity?: number | null;
  recoveryMult?: number | null;
  caffeineHalfLifeHours?: number | null;
}

export interface UserProfile {
  age: number; // 18 ~ 90
  sex: BiologicalSex;
  ethnicityGroup: EthnicityGroup;
  weightKg: number; // 35 ~ 150
  heightCm: number; // 140 ~ 210
  caffeineMetabolism: CaffeineMetabolism;
  overrides: CalibrationOverrides;
}

export interface CalibrationDefaults {
  bmrKcal: number;
  bmi: number;
  recoveryMult: number;
  glucoseSensitivity: number;
  insulinSensitivity: number;
  caffeineHalfLifeHours: number;
  heightMomentMult: number;
  volumeDistMult: number;
  leanMassRatioEst: number;
}

export interface CalibrationResult extends CalibrationDefaults {
  defaults: CalibrationDefaults;
  isOverridden: {
    glucoseSensitivity: boolean;
    insulinSensitivity: boolean;
    recoveryMult: boolean;
    caffeineHalfLifeHours: boolean;
  };
}

export type TimelineEventType =
  | 'meal'
  | 'caffeine'
  | 'water'
  | 'posture'
  | 'movement'
  | 'stress';

export interface TimelineEvent {
  id: string;
  type: TimelineEventType;
  label: string;
  /** Simulation minutes since 06:00 (0 ~ 1440) */
  timeMin: number;
  /** Duration in minutes (15 for bolus intake, 15~360 for windows) */
  durationMin: number;
  // Posture domain
  neckAngleDeg?: number; // 0 ~ 60
  slouchFactor?: number; // 0.0 ~ 1.0
  movementPulse?: number; // 0.0 ~ 1.0
  // Psychological domain
  stressLevel?: number; // 0.0 ~ 1.0
  // Metabolic / food domain
  mealGlycemicLoad?: number; // 0 ~ 100
  mealProteinFat?: number; // 0.0 ~ 1.0
  caffeineMg?: number; // 0 ~ 400 mg
  waterMl?: number; // 0 ~ 1000 ml
}

export interface ScenarioConfig {
  id: string;
  name: string;
  subtitle: string;
  sleepQualityPrev: number; // 0.0 ~ 1.0
  events: TimelineEvent[];
}

export interface BioStepState {
  timeMin: number;
  clockLabel: string;
  isSleeping: boolean;

  // Metabolic domain
  glucoseMgDl: number;
  insulinActivity: number; // 0 ~ 100 relative units
  gutGL: number;
  postprandialDip: number; // 0 ~ 1 (reactive hypoglycemia severity)
  caffeinePlasmaMg: number;
  hydrationScore: number; // 0 ~ 100

  // Neuro-psychological domain
  sympathetic: number; // S_symp: 0 ~ 100
  cortisol: number; // 0 ~ 100
  focusScore: number; // Yerkes-Dodson adjusted: 0 ~ 100
  drowsiness: number; // 0 ~ 100
  activeStress: number; // 0 ~ 1

  // Biomechanical & posture domain
  inputNeckAngleDeg: number;
  effectiveNeckAngleDeg: number; // includes fatigue/drowsiness collapse
  inputSlouchFactor: number;
  effectiveSlouchFactor: number;
  postureCollapseDeg: number;
  movementPulse: number; // 0 ~ 1
  effectiveHeadWeightKg: number; // Hansraj ~5kg -> ~27kg
  cervicalLoad: number; // L_neck: 0 ~ 100
  trapeziusLoad: number; // 0 ~ 100
  lumbarLoad: number; // 0 ~ 100
  pelvicTiltDeg: number; // anterior tilt estimate
}

export interface CascadeLogItem {
  timeMin: number;
  clockLabel: string;
  severity: 'info' | 'warn' | 'critical';
  domainChain: string;
  message: string;
}

export interface LongTermProjection {
  neckDriftDeg30d: number;
  neckDriftDeg90d: number;
  shoulderRiskScore: number; // 0 ~ 100
  metabolicStrainScore: number; // 0 ~ 100
  recoveryDebtScore: number; // 0 ~ 100
  bmrTrendNote: string;
}

export interface SimulationSummary {
  peakGlucoseMgDl: number;
  minGlucoseMgDl: number;
  peakCervicalLoad: number;
  avgCervicalLoad: number;
  peakTrapeziusLoad: number;
  peakLumbarLoad: number;
  avgFocusScore: number;
  peakSympathetic: number;
  totalCaffeineMg: number;
  totalWaterMl: number;
  computeTimeMs: number;
}

export interface SimulationResult {
  steps: BioStepState[];
  cascadeLogs: CascadeLogItem[];
  longTerm: LongTermProjection;
  summary: SimulationSummary;
  calibration: CalibrationResult;
}

export interface LivePoseOverride {
  enabled: boolean;
  neckAngleDeg: number; // 0 ~ 60
  slouchFactor: number; // 0 ~ 1
  movementPulse: number; // 0 ~ 1
  stressLevel: number; // 0 ~ 1
}

export type CameraPreset = 'side' | 'threeQuarter' | 'back';
export type BodyLayerMode = 'dual' | 'surface' | 'xray';
export type BodyPostureMode = 'seated' | 'standing';
