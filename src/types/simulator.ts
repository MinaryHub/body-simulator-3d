export type BiologicalSex = 'male' | 'female';

export type EthnicityGroup =
  | 'east_asian'
  | 'south_asian'
  | 'european'
  | 'african'
  | 'other';

export type CaffeineMetabolism = 'fast' | 'normal' | 'slow';

/** Cardiorespiratory conditioning level — drives resting HR, stroke volume, VO2max and recovery. */
export type FitnessLevel = 'sedentary' | 'average' | 'active' | 'athlete';

/**
 * ALDH2 (acetaldehyde dehydrogenase) activity.
 * `deficient` (~40% of East Asians) accumulates acetaldehyde -> strong flush, tachycardia, nausea.
 */
export type Aldh2Activity = 'normal' | 'intermediate' | 'deficient';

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
  /** Cardiorespiratory fitness; defaults to 'average' when omitted. */
  fitnessLevel?: FitnessLevel;
  /** ALDH2 genotype proxy; defaults derive from ethnicity when omitted. */
  aldh2?: Aldh2Activity;
  /**
   * Day of the ovarian cycle at the start of the simulated day, 1-based, where day 1 is the
   * first day of bleeding. Applies to female profiles below the usual age of menopause.
   * Defaults to 1, the early follicular phase, where both hormones are at their floor.
   */
  cycleDay?: number;
  /** Whole cycle length in days (21 ~ 40); the luteal half is held at 14. Defaults to 28. */
  cycleLengthDays?: number;
  overrides: CalibrationOverrides;
}

/**
 * Derived whole-body anthropometry & organ-system capacities.
 * Everything here is computed once per simulation from the `UserProfile`.
 */
export interface BodyComposition {
  bmi: number;
  bodyFatPct: number; // Deurenberg
  fatMassKg: number;
  fatFreeMassKg: number;
  skeletalMuscleKg: number;
  idealBodyWeightKg: number; // Devine
  bsaM2: number; // Du Bois
  totalBodyWaterL: number; // Watson
  intracellularWaterL: number;
  extracellularWaterL: number;
  bloodVolumeL: number; // Nadler
  plasmaVolumeL: number;
  hematocrit: number;
  /** Haemoglobin concentration, g/dL — sets how much oxygen a litre of blood can carry. */
  hemoglobinGdL: number;
  /** Visceral adipose mass, kg — the depot that secretes inflammatory cytokines. */
  visceralFatKg: number;
  glucoseSpaceDl: number;
  insulinSpaceMl: number;
  headMassKg: number;
  trunkAboveL5Kg: number;
  hrIntrinsicBpm: number; // Jose
  hrMaxBpm: number; // Tanaka
  strokeVolumeRestMl: number;
  /** Trained-heart multiplier on resting stroke volume (1.0 = untrained reference). */
  strokeVolumeBoost: number;
  arterialComplianceMlPerMmHg: number;
  mapSetpointMmHg: number;
  vo2MaxMlKgMin: number;
  restingVo2MlMin: number;
  tidalVolumeRestMl: number;
  deadSpaceMl: number;
  vitalCapacityL: number;
  liverGlycogenCapacityG: number;
  muscleGlycogenCapacityG: number;
  gfrMlMin: number;
  bladderCapacityMl: number;
  stomachCapacityMl: number;
  heatCapacityKjPerC: number;
  bmrKcalDay: number;
  bmrKcalMin: number;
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
  body: BodyComposition;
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
  | 'exercise'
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
  | 'brain'
  | 'bladder'
  | 'vessels'
  | 'skin'
  | 'cervical_spine'
  | 'lumbar_spine';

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
  // Exercise domain
  /** Metabolic demand of the session in METs: 6 jogging, 10 running, 14 racing. */
  exerciseMets?: number; // 3 ~ 16
  // Psychological domain
  stressLevel?: number; // 0.0 ~ 1.0
  // Metabolic / food domain
  foodPresetId?: FoodPresetId;
  foodOrder?: FoodOrder;
  eatingSpeed?: EatingSpeed;
  mealGlycemicLoad?: number; // 0 ~ 100
  mealProteinFat?: number; // 0.0 ~ 1.0
  /** Absolute available carbohydrate (g). Derived from GL + GI when omitted. */
  mealCarbG?: number; // 0 ~ 220
  /** Glycemic index of the carbohydrate fraction (35 ~ 95). Derived when omitted. */
  mealGlycemicIndex?: number;
  /** Absolute fat (g). Derived from volume x fat ratio when omitted. */
  mealFatG?: number; // 0 ~ 90
  /** Free water contained in the meal itself (ml). */
  mealWaterMl?: number; // 0 ~ 800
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
  /** Hours actually slept the previous night (defaults to 7.5 x sleepQualityPrev scaling). */
  sleepHoursPrev?: number; // 3 ~ 10
  /** Ambient dry-bulb temperature (°C). Defaults to 23. */
  ambientTempC?: number; // 5 ~ 40
  /** Relative humidity (%) — limits evaporative heat loss. Defaults to 50. */
  relativeHumidityPct?: number; // 10 ~ 95
  /** Altitude (m) — lowers inspired PO2 and therefore SpO2. Defaults to 40. */
  altitudeM?: number; // 0 ~ 4000
  /** Clothing insulation (clo). Defaults to 0.8 (light indoor clothing). */
  clothingClo?: number; // 0.2 ~ 2.0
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

/** Closed-loop cardiovascular state (pulsatile pressures derived from SV & arterial compliance). */
export interface CardiovascularState {
  heartRateBpm: number; // 40 ~ 190
  strokeVolumeMl: number; // 40 ~ 130
  cardiacOutputLMin: number; // 3.0 ~ 22
  systolicBpMmHg: number; // 85 ~ 190
  diastolicBpMmHg: number; // 45 ~ 115
  meanArterialPressureMmHg: number; // 60 ~ 130
  pulsePressureMmHg: number; // 25 ~ 80
  systemicResistanceMmHgMinL: number; // 8 ~ 30 (SVR in Wood units)
  /** Oxygen carried per decilitre of arterial blood, mL/dL (normal ~20). */
  arterialO2ContentMlDl: number;
  /** Oxygen still in mixed venous blood, mL/dL (normal ~15). */
  venousO2ContentMlDl: number;
  /** Share of delivered oxygen the tissues take, % (normal ~25 at rest, ~75 maximal). */
  o2ExtractionPct: number;
  ratePressureProduct: number; // HR x SBP / 100 — myocardial O2 demand index
  ejectionFractionPct: number; // 45 ~ 75
  hrvRmssdMs: number; // 10 ~ 110
  hrvSdnnMs: number; // 15 ~ 160
  lfHfRatio: number; // 0.4 ~ 8 — sympathovagal balance
  baroreflexSensitivityMsMmHg: number; // 2 ~ 25
  bloodVolumeL: number;
  cerebralPerfusionIndex: number; // 0 ~ 100 (100 = fully protected autoregulation)
  cycleDay: number; // 0 when not applicable
  cyclePhase: string; // menstrual | follicular | ovulatory | luteal | n/a
  oestradiolPgMl: number;
  tshMIuL: number; // 0.08 ~ 14
  freeT4PmolL: number; // 5 ~ 36
  freeT3PmolL: number; // 1.4 ~ 12
  reverseT3NmolL: number; // 0.08 ~ 1.4
  metabolicRatePct: number; // 68 ~ 140, 100 = unperturbed axis
  progesteroneNgMl: number;
  cerebralBloodFlowMlMin100g: number; // 8 ~ 130 (rest ~50)
  cerebralPerfusionPressureMmHg: number; // 25 ~ 190
  autoregulationReserveMmHg: number; // -60 ~ 90
  presyncopePct: number; // 0 ~ 100
  orthostaticDropMmHg: number; // systolic drop on standing
}

/** Alveolar gas-exchange respiratory state. */
export interface RespiratoryState {
  respiratoryRateBpm: number; // 8 ~ 36
  tidalVolumeMl: number; // 250 ~ 1200
  minuteVentilationLMin: number; // 3.5 ~ 40
  alveolarVentilationLMin: number;
  paCo2MmHg: number; // 28 ~ 52
  paO2MmHg: number; // 70 ~ 110
  spo2Pct: number; // 88 ~ 100
  arterialPh: number; // 7.28 ~ 7.52
  endTidalCo2MmHg: number;
  vo2MlMin: number;
  /** Oxygen uptake as a percentage of this subject's maximum. */
  vo2PctMax: number;
  /** Respiratory exchange ratio: 0.7 pure fat, 1.0 pure carbohydrate. */
  rer: number;
  /** Oxygen owed back after the effort (EPOC), mL/kg. */
  epocMlKg: number;
  /** Borg rating of perceived exertion, 6 ~ 20. */
  rpe: number;
  vco2MlMin: number;
  respiratoryExchangeRatio: number; // 0.7 (fat) ~ 1.0 (carb)
  diaphragmExcursionPct: number; // 40 ~ 100
  thoracicBreathingRatio: number; // 0 = pure diaphragmatic, 1 = pure apical
  inspiratoryReservePct: number;
}

/** Whole-body heat balance. */
export interface ThermalState {
  coreTempC: number; // 35.8 ~ 39.0
  skinTempC: number; // 28 ~ 36.5
  meanBodyTempC: number;
  heatProductionW: number; // 60 ~ 900
  heatLossW: number;
  sweatRateGMin: number; // 0 ~ 25
  skinBloodFlowPct: number; // 0 ~ 100 (vasoconstriction -> vasodilation)
  shiveringPct: number;
  facialFlushPct: number;
  thermalComfort: number; // -3 (cold) ~ +3 (hot)
}

/** Substrate metabolism, hormones and energy balance. */
export interface MetabolicState {
  glucoseMgDl: number; // 55 ~ 230
  insulinUUmL: number; // 2 ~ 140
  insulinActionX: number; // remote insulin action (Bergman X), 1/min
  glucagonPgMl: number; // 40 ~ 180
  glp1Pm: number; // incretin, pmol/L
  liverGlycogenG: number; // 0 ~ 120
  muscleGlycogenG: number; // 0 ~ 600
  ffaMmolL: number; // 0.1 ~ 1.8
  ketonesMmolL: number; // 0.02 ~ 3.0
  lactateMmolL: number; // 0.5 ~ 12
  triglycerideMgDl: number; // 60 ~ 320
  bloodAlcoholPct: number; // g/100ml (0.00 ~ 0.25)
  acetaldehydeUmolL: number; // 0 ~ 60 (flush driver)
  energyExpenditureKcalMin: number;
  thermicEffectKcalMin: number;
  activityMets: number; // 0.9 ~ 10
  carbOxidationPct: number; // 0 ~ 100 of oxidative fuel mix
  fatOxidationPct: number;
  intakeKcal: number; // cumulative
  expenditureKcal: number; // cumulative
  energyBalanceKcal: number;
  ghrelinPgMl: number; // 300 ~ 1400
  leptinNgMl: number;
  hungerScore: number; // 0 ~ 100
  satietyScore: number; // 0 ~ 100
}

/** Fluid compartments, electrolytes, kidney & bladder. */
export interface RenalFluidState {
  totalBodyWaterL: number;
  plasmaVolumeL: number;
  plasmaOsmolalityMOsm: number; // 275 ~ 310
  sodiumMmolL: number; // 128 ~ 150
  potassiumMmolL: number; // 2.2 ~ 8.0
  chlorideMmolL: number; // 88 ~ 120
  bicarbonateMmolL: number; // 8 ~ 38
  baseExcessMmolL: number; // -30 ~ 30
  anionGapMmolL: number; // 3 ~ 40
  ionisedCalciumMmolL: number; // 0.85 ~ 1.5
  gfrMlMin: number; // 55 ~ 150
  urineFlowMlMin: number; // 0.2 ~ 12
  urineOsmolalityMOsm: number; // 60 ~ 1200
  urineColorIndex: number; // 1 (clear) ~ 8 (amber)
  bladderVolumeMl: number; // 0 ~ 650
  bladderUrgePct: number; // 0 ~ 100
  adhRelative: number; // 0 ~ 100
  aldosteroneRelative: number; // 0 ~ 100
  sodiumExcessMg: number;
  waterBalanceMl: number; // cumulative intake - losses
  dehydrationPct: number; // % of body mass lost as water
  thirstScore: number; // 0 ~ 100
  edemaIndex: number; // 0 ~ 100 (interstitial expansion / puffiness)
}

/** Sleep-wake regulation, neurochemistry and cognition. */
/** AASM sleep stages; re-exported so UI code need not reach into the engine. */
export type SleepStage = 'wake' | 'n1' | 'n2' | 'n3' | 'rem';

export interface NeuroState {
  sleepPressure: number; // Process S, 0 ~ 1
  circadianDrive: number; // Process C, 0 ~ 1 (alerting)
  adenosineRelative: number; // 0 ~ 100 effective (post caffeine blockade)
  caffeineOccupancyPct: number; // A1/A2a receptor blockade, 0 ~ 100
  melatoninPgMl: number; // 1 ~ 90
  cortisolNmolL: number; // 60 ~ 700
  adrenalineRelative: number; // 0 ~ 100
  alertnessScore: number; // 0 ~ 100
  kssScore: number; // Karolinska Sleepiness Scale 1 ~ 9
  reactionTimeMs: number; // 200 ~ 600 (PVT proxy)
  workingMemoryPct: number; // 0 ~ 100
  sympatheticIndex: number; // 0 ~ 100
  parasympatheticIndex: number; // 0 ~ 100
  painPerceptionIndex: number; // 0 ~ 100 (nociceptive drive from loaded tissue)
  moodValence: number; // -50 ~ +50
  // ---- Sleep architecture ----
  /** Current AASM stage. 'wake' both before lights-out and during a night-time arousal. */
  sleepStage: SleepStage;
  /** Normalised EEG slow-wave activity, 0 ~ 100. This is what discharges sleep pressure. */
  slowWaveActivityPct: number;
  minutesInDeepSleep: number;
  minutesInRem: number;
  /** Arousals so far tonight. */
  awakenings: number;
  /** Asleep as a percentage of time in bed; below ~85% is clinically poor. */
  sleepEfficiencyPct: number;
  /** Plasma growth hormone, µg/L — pulsatile and locked to slow-wave sleep. */
  growthHormoneUgL: number;
  // ---- Systemic inflammation ----
  /** Interleukin-6, pg/mL. Healthy adults run 1-5. */
  il6PgMl: number;
  /** C-reactive protein, mg/L. Under 1 low risk, 1-3 average, over 3 high. */
  crpMgL: number;
  /** Sickness behaviour: the malaise component of fatigue, 0 ~ 100. */
  sicknessBehaviourPct: number;
}

/** Tissue-level musculoskeletal loading & fatigue. */
export interface MusculoskeletalState {
  cervicalMomentNm: number; // 0 ~ 8
  cervicalExtensorForceN: number; // 30 ~ 350
  c7CompressiveLoadN: number; // 45 ~ 320
  l4l5CompressiveLoadN: number; // 300 ~ 2600
  l4l5ShearN: number; // 20 ~ 450
  discPressureMPa: number; // 0.1 ~ 2.3 (Wilke in-vivo scale)
  trapeziusActivationPct: number; // %MVC
  trapeziusFatiguePct: number; // Xia & Frey Law fatigued motor-unit fraction
  cervicalExtensorFatiguePct: number;
  erectorSpinaeActivationPct: number;
  staturalLossMm: number; // diurnal disc creep (0 ~ 22mm)
  tissueCreepPct: number; // viscoelastic ligament laxity
  ischemiaRiskPct: number; // sustained low-level contraction (Cinderella fibres)
  microdamageIndex: number; // cumulative overload exposure
  postureQualityScore: number; // 0 ~ 100
}

/** Advanced digestive chemistry beyond the legacy `OrganMetricsState`. */
export interface DigestiveState {
  gastricPh: number; // 1.2 ~ 6.5
  gastricEmptyKcalPerMin: number; // duodenal caloric delivery (~2 kcal/min set-point)
  cckRelative: number; // 0 ~ 100
  gastrinRelative: number; // 0 ~ 100
  secretinRelative: number; // 0 ~ 100
  bileAcidPoolPct: number; // 0 ~ 100
  colonGasMl: number; // 20 ~ 600
  scfaRelative: number; // short-chain fatty acid production 0 ~ 100
  smallBowelTransitPct: number; // chyme front progress 0 ~ 100
  lesPressureMmHg: number; // lower esophageal sphincter 3 ~ 30
  carbAbsorptionGMin: number;
  fatAbsorptionGMin: number;
  proteinAbsorptionGMin: number;
}

/** Full multi-system physiological snapshot attached to every simulation step. */
export interface VitalsState {
  cardio: CardiovascularState;
  resp: RespiratoryState;
  thermal: ThermalState;
  metab: MetabolicState;
  renal: RenalFluidState;
  neuro: NeuroState;
  msk: MusculoskeletalState;
  gi: DigestiveState;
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

  /** v3.0 full-body physiome: cardiovascular, respiratory, thermal, metabolic, renal, neuro, MSK, GI. */
  vitals: VitalsState;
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
  // --- v3.0 projections ---
  weightChangeKg30d: number; // from mean daily energy balance (7700 kcal/kg)
  fatMassChangeKg90d: number;
  cardiovascularLoadIndex: number; // 0 ~ 100 (rate-pressure-product exposure)
  insulinResistanceDrift: number; // relative HOMA-IR trend, 0 ~ 100
  discDegenerationIndex: number; // 0 ~ 100 cumulative compressive dose
  sleepDebtHours: number;
  hepaticStrainIndex: number; // 0 ~ 100 (alcohol + lipid load)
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

  // --- v3.0 physiome summary ---
  peakSystolicBpMmHg: number;
  minSystolicBpMmHg: number;
  avgMeanArterialPressureMmHg: number;
  peakCardiacOutputLMin: number;
  minSpo2Pct: number;
  peakCoreTempC: number;
  peakBloodAlcoholPct: number;
  hoursToSoberH: number;
  urineOutputMl: number;
  minHydrationPct: number;
  peakSleepPressure: number;
  avgAlertnessScore: number;
  peakL4L5LoadN: number;
  peakTrapeziusFatiguePct: number;
  staturalLossMm: number;
  energyBalanceKcal: number;
  totalIntakeKcal: number;
  totalExpenditureKcal: number;
  glucoseTimeInRangePct: number; // % of awake time at 70-140 mg/dL
  glucoseStdDevMgDl: number;
  /** Internal integration sub-steps actually executed (model resolution proof). */
  integrationSteps: number;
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
