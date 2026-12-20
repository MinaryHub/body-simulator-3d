export type BiologicalSex = 'male' | 'female';

export type EthnicityGroup =
  | 'east_asian'
  | 'south_asian'
  | 'european'
  | 'african'
  | 'other';

export type CaffeineMetabolism = 'fast' | 'normal' | 'slow';

export type FoodPresetId =
  | 'ramen_spicy'
  | 'samgyeopsal_soju'
  | 'salad_chicken'
  | 'dessert_boba'
  | 'korean_bibimbap'
  | 'spicy_tteokbokki'
  | 'warm_water_probiotic';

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

export type FoodOrder = 'veggies_protein_first' | 'balanced' | 'carbs_first';
export type EatingSpeed = 'slow' | 'normal' | 'fast';

export type InspectableOrganId =
  | 'heart'
  | 'lungs'
  | 'stomach'
  | 'liver'
  | 'gallbladder'
  | 'pancreas'
  | 'small_intestine'
  | 'colon'
  | 'kidneys'
  | 'cervical_spine';

export type LeftPanelTab = 'food' | 'posture' | 'profile';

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
  foodPresetId?: FoodPresetId;
  foodOrder?: FoodOrder;
  eatingSpeed?: EatingSpeed;
  mealGlycemicLoad?: number; // 0 ~ 100
  mealProteinFat?: number; // 0.0 ~ 1.0
  mealVolumeG?: number; // 100 ~ 900 g
  mealFatRatio?: number; // 0.0 ~ 1.0
  mealProteinG?: number; // 0 ~ 70 g
  mealFiberG?: number; // 0 ~ 25 g
  mealSodiumMg?: number; // 0 ~ 2500 mg
  mealSpiciness?: number; // 0.0 ~ 1.0
  mealAlcoholG?: number; // 0 ~ 60 g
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

export type BolusStage = 'idle' | 'esophagus' | 'stomach' | 'small_intestine' | 'colon';

export interface OrganMetricsState {
  stomachFillPct: number; // 0 ~ 100
  stomachMotilityCpm: number; // 0.5 ~ 4.5 cycles/min
  stomachAcidLoad: number; // 0 ~ 100
  liverMetabolicLoad: number; // 0 ~ 100
  gallbladderContraction: number; // 0 ~ 100
  pancreasSecretion: number; // 0 ~ 100
  smallIntestineFillPct: number; // 0 ~ 100
  smallIntestinePeristalsis: number; // 0 ~ 100
  colonFillPct: number; // 0 ~ 100
  colonMotility: number; // 0 ~ 100
  heartRateBpm: number; // 52 ~ 125
  splanchnicBloodFlowPct: number; // 18 ~ 42%
  kidneyFiltrationLoad: number; // 0 ~ 100
  bodyTempDeltaC: number; // -0.2 ~ 0.8 °C
  abdominalBloatingPct: number; // 0 ~ 100
  // v2.0 advanced posture × digestion & cardiopulmonary metrics
  intraAbdominalPressure: number; // 0 ~ 100
  gerdRefluxRisk: number; // 0 ~ 100
  respiratoryRateBpm: number; // 10 ~ 24
  diaphragmExcursionPct: number; // 40 ~ 100%
  hrvMs: number; // 18 ~ 95 ms (RMSSD estimate)
  facialFlushPct: number; // 0 ~ 100%
  bolusStage: BolusStage;
  bolusProgress: number; // 0 ~ 1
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

  // Visceral organ motility & systemic response domain
  organs: OrganMetricsState;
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
  peakHeartRateBpm: number;
  peakStomachFillPct: number;
  peakLiverLoad: number;
  peakGallbladderContraction: number;
  peakKidneyLoad: number;
  peakBloatingPct: number;
  peakGerdRisk: number;
  minHrvMs: number;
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

export type CameraPreset = 'organsFront' | 'side' | 'threeQuarter' | 'back';
export type BodyLayerMode = 'organs' | 'dual' | 'surface' | 'xray';
export type BodyPostureMode = 'seated' | 'standing';
