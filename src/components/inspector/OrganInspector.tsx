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
import { Hypnogram } from './Hypnogram';

interface OrganInspectorProps {
  step: BioStepState;
  steps: BioStepState[];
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
  bladder: {
    name: '방광',
    en: 'Bladder',
    getStat: (s) => ({
      primary: `${s.vitals.renal.bladderVolumeMl} ml`,
      sub: `요의 ${s.vitals.renal.bladderUrgePct}% · 요flow ${s.vitals.renal.urineFlowMlMin.toFixed(2)} ml/분`,
      pct: s.vitals.renal.bladderUrgePct,
      color: s.vitals.renal.bladderUrgePct > 70 ? '#e6a23c' : '#5aa9c7',
      desc: '신장의 삼투 배설량과 ADH가 소변 농축도를 정하고, 방광은 약 400~500 ml에서 강한 요의를 일으킵니다. 카페인·알코올은 ADH를 억제해 이뇨를 촉진합니다.',
    }),
  },
  brain: {
    name: '뇌 · 각성',
    en: 'Brain',
    getStat: (s) => ({
      primary: `KSS ${s.vitals.neuro.kssScore.toFixed(1)}`,
      sub: `수면압 ${(s.vitals.neuro.sleepPressure * 100).toFixed(0)}% · 반응속도 ${s.vitals.neuro.reactionTimeMs} ms`,
      pct: s.vitals.neuro.sleepPressure * 100,
      color: getBioThermalHex(s.vitals.neuro.sleepPressure * 100),
      desc: 'Borbély 2-process 모델: 항상성 수면압(S)과 일주기 각성리듬(C)의 차이가 졸림을 결정합니다. 카페인은 아데노신 수용체를 경쟁적으로 가릴 뿐 수면압 자체를 낮추지 못합니다.',
    }),
  },
  vessels: {
    name: '혈관 · 혈압',
    en: 'Vasculature',
    getStat: (s) => ({
      primary: `${s.vitals.cardio.systolicBpMmHg}/${s.vitals.cardio.diastolicBpMmHg}`,
      sub: `MAP ${s.vitals.cardio.meanArterialPressureMmHg} · SVR ${s.vitals.cardio.systemicResistanceMmHgMinL.toFixed(1)} · CO ${s.vitals.cardio.cardiacOutputLMin.toFixed(1)} L/분`,
      pct: Math.min(100, ((s.vitals.cardio.systolicBpMmHg - 90) / 70) * 100),
      color: getBioThermalHex(Math.min(100, ((s.vitals.cardio.systolicBpMmHg - 100) / 60) * 100)),
      desc: 'MAP = 심박출량 × 말초혈관저항. 압수용체 반사가 설정점을 지키려 심박·혈관긴장을 조절하고, 식후 내장 혈류·탈수·교감신경이 이 균형을 흔듭니다.',
    }),
  },
  skin: {
    name: '피부 · 체온조절',
    en: 'Skin',
    getStat: (s) => ({
      primary: `${s.vitals.thermal.skinTempC.toFixed(1)}°C`,
      sub: `심부 ${s.vitals.thermal.coreTempC.toFixed(2)}°C · 피부혈류 ${s.vitals.thermal.skinBloodFlowPct}% · 발한 ${s.vitals.thermal.sweatRateGMin.toFixed(2)} g/분`,
      pct: Math.min(100, Math.max(0, (s.vitals.thermal.coreTempC - 36.2) * 90)),
      color: getBioThermalHex(Math.min(100, Math.max(0, (s.vitals.thermal.coreTempC - 36.3) * 100))),
      desc: '심부-피부 열전도와 의복·공기 단열저항으로 열을 버립니다. 식사유발열·알코올 혈관확장·캡사이신이 피부 혈류와 발한을 늘립니다.',
    }),
  },
  cervical_spine: {
    name: '경추 · 승모근',
    en: 'Cervical Spine',
    getStat: (s) => ({
      primary: `${s.effectiveNeckAngleDeg.toFixed(1)}°`,
      sub: `C7 압축 ${s.vitals.msk.c7CompressiveLoadN} N · 승모근 피로 ${s.vitals.msk.trapeziusFatiguePct}%`,
      pct: s.cervicalLoad,
      color: getBioThermalHex(s.cervicalLoad),
      desc: '식곤증·피로가 누적되면 경추가 앞으로 기울며 유효 하중이 중립(5kg) 대비 최대 27kg까지 증가합니다. 근피로는 Xia & Frey Law 3구획 운동단위 모델로 계산합니다.',
    }),
  },
  lumbar_spine: {
    name: '요추 추간판',
    en: 'Lumbar Disc',
    getStat: (s) => ({
      primary: `${s.vitals.msk.discPressureMPa.toFixed(2)} MPa`,
      sub: `L4/L5 압축 ${s.vitals.msk.l4l5CompressiveLoadN} N · 신장감소 ${s.vitals.msk.staturalLossMm.toFixed(1)} mm`,
      pct: Math.min(100, (s.vitals.msk.discPressureMPa / 1.6) * 100),
      color: getBioThermalHex(Math.min(100, (s.vitals.msk.discPressureMPa / 1.5) * 100)),
      desc: 'Nachemson·Wilke의 생체 내 추간판 내압 사다리: 직립 ≈0.5 MPa, 바른 착석 ≈0.6 MPa, 구부정한 착석 ≈1.1 MPa. 지속 하중은 수핵 수분을 밀어내 하루 약 19 mm의 신장 감소를 만듭니다.',
    }),
  },
};

const LIST_ORDER: InspectableOrganId[] = [
  'brain',
  'heart',
  'vessels',
  'lungs',
  'stomach',
  'liver',
  'gallbladder',
  'pancreas',
  'small_intestine',
  'colon',
  'kidneys',
  'bladder',
  'skin',
  'cervical_spine',
  'lumbar_spine',
];

/**
 * Reference ranges are the usual adult resting clinical intervals; the tile turns amber
 * outside them and red when far outside, so the simulated body can be read like a monitor.
 */
interface VitalTile {
  key: string;
  label: string;
  unit: string;
  low: number;
  high: number;
  get: (s: BioStepState) => { value: number; text: string };
}

const VITAL_TILES: VitalTile[] = [
  {
    key: 'ft3',
    label: '유리 T3',
    unit: ' pmol/L',
    low: 3.5,
    high: 6.5,
    get: (s) => ({
      value: s.vitals.cardio.freeT3PmolL,
      text: s.vitals.cardio.freeT3PmolL.toFixed(2),
    }),
  },
  {
    key: 'tsh',
    label: '갑상선자극호르몬',
    unit: ' mIU/L',
    low: 0.4,
    high: 4,
    get: (s) => ({ value: s.vitals.cardio.tshMIuL, text: s.vitals.cardio.tshMIuL.toFixed(2) }),
  },
  {
    key: 'bmrPct',
    label: '기초대사율',
    unit: ' %',
    low: 96,
    high: 106,
    get: (s) => ({
      value: s.vitals.cardio.metabolicRatePct,
      text: s.vitals.cardio.metabolicRatePct.toFixed(1),
    }),
  },
  {
    key: 'cbf',
    label: '뇌혈류',
    unit: ' mL/100g/분',
    low: 42,
    high: 60,
    get: (s) => ({
      value: s.vitals.cardio.cerebralBloodFlowMlMin100g,
      text: s.vitals.cardio.cerebralBloodFlowMlMin100g.toFixed(1),
    }),
  },
  {
    key: 'autoreserve',
    label: '자동조절 여유',
    unit: ' mmHg',
    low: 8,
    high: 90,
    get: (s) => ({
      value: s.vitals.cardio.autoregulationReserveMmHg,
      text: String(s.vitals.cardio.autoregulationReserveMmHg),
    }),
  },
  {
    key: 'orthostatic',
    label: '기립 시 혈압강하',
    unit: ' mmHg',
    low: 0,
    high: 20,
    get: (s) => ({
      value: s.vitals.cardio.orthostaticDropMmHg,
      text: String(s.vitals.cardio.orthostaticDropMmHg),
    }),
  },
  {
    key: 'potassium',
    label: '칼륨 (K⁺)',
    unit: ' mmol/L',
    low: 3.5,
    high: 5.2,
    get: (s) => ({
      value: s.vitals.renal.potassiumMmolL,
      text: s.vitals.renal.potassiumMmolL.toFixed(2),
    }),
  },
  {
    key: 'hco3',
    label: '중탄산염 (HCO₃⁻)',
    unit: ' mmol/L',
    low: 22,
    high: 27,
    get: (s) => ({
      value: s.vitals.renal.bicarbonateMmolL,
      text: s.vitals.renal.bicarbonateMmolL.toFixed(1),
    }),
  },
  {
    key: 'anionGap',
    label: '음이온차',
    unit: ' mmol/L',
    low: 8,
    high: 14,
    get: (s) => ({
      value: s.vitals.renal.anionGapMmolL,
      text: s.vitals.renal.anionGapMmolL.toFixed(1),
    }),
  },
  {
    key: 'baseExcess',
    label: '염기과잉 (BE)',
    unit: ' mmol/L',
    low: -2,
    high: 2,
    get: (s) => ({
      value: s.vitals.renal.baseExcessMmolL,
      text: s.vitals.renal.baseExcessMmolL.toFixed(1),
    }),
  },
  {
    key: 'chloride',
    label: '염소 (Cl⁻)',
    unit: ' mmol/L',
    low: 98,
    high: 107,
    get: (s) => ({
      value: s.vitals.renal.chlorideMmolL,
      text: s.vitals.renal.chlorideMmolL.toFixed(0),
    }),
  },
  {
    key: 'iCa',
    label: '이온화 칼슘',
    unit: ' mmol/L',
    low: 1.15,
    high: 1.33,
    get: (s) => ({
      value: s.vitals.renal.ionisedCalciumMmolL,
      text: s.vitals.renal.ionisedCalciumMmolL.toFixed(2),
    }),
  },
  {
    key: 'vo2',
    label: 'VO₂ (%최대)',
    unit: ' %',
    low: 0,
    high: 85,
    get: (s) => ({ value: s.vitals.resp.vo2PctMax, text: s.vitals.resp.vo2PctMax.toFixed(0) }),
  },
  {
    key: 'lactate',
    label: '젖산',
    unit: ' mmol/L',
    low: 0.5,
    high: 4,
    get: (s) => ({
      value: s.vitals.metab.lactateMmolL,
      text: s.vitals.metab.lactateMmolL.toFixed(1),
    }),
  },
  {
    key: 'rer',
    label: '호흡교환율 (RER)',
    unit: '',
    low: 0.7,
    high: 1,
    get: (s) => ({ value: s.vitals.resp.rer, text: s.vitals.resp.rer.toFixed(2) }),
  },
  {
    key: 'rpe',
    label: '운동자각도 (Borg)',
    unit: '',
    low: 6,
    high: 15,
    get: (s) => ({ value: s.vitals.resp.rpe, text: String(s.vitals.resp.rpe) }),
  },
  {
    key: 'cao2',
    label: '동맥 산소함량',
    unit: ' mL/dL',
    low: 17,
    high: 21,
    get: (s) => ({
      value: s.vitals.cardio.arterialO2ContentMlDl,
      text: s.vitals.cardio.arterialO2ContentMlDl.toFixed(1),
    }),
  },
  {
    key: 'o2ext',
    label: '산소 추출률',
    unit: ' %',
    low: 20,
    high: 45,
    get: (s) => ({
      value: s.vitals.cardio.o2ExtractionPct,
      text: s.vitals.cardio.o2ExtractionPct.toFixed(0),
    }),
  },
  {
    key: 'il6',
    label: 'IL-6',
    unit: ' pg/mL',
    low: 0.8,
    high: 5,
    get: (s) => ({ value: s.vitals.neuro.il6PgMl, text: s.vitals.neuro.il6PgMl.toFixed(2) }),
  },
  {
    key: 'crp',
    label: 'CRP',
    unit: ' mg/L',
    low: 0,
    high: 3,
    get: (s) => ({ value: s.vitals.neuro.crpMgL, text: s.vitals.neuro.crpMgL.toFixed(2) }),
  },
  {
    key: 'gh',
    label: '성장호르몬',
    unit: ' µg/L',
    low: 0,
    high: 16,
    get: (s) => ({
      value: s.vitals.neuro.growthHormoneUgL,
      text: s.vitals.neuro.growthHormoneUgL.toFixed(1),
    }),
  },
  {
    key: 'bp',
    label: '혈압',
    unit: ' mmHg',
    low: 90,
    high: 130,
    get: (s) => ({
      value: s.vitals.cardio.systolicBpMmHg,
      text: `${s.vitals.cardio.systolicBpMmHg}/${s.vitals.cardio.diastolicBpMmHg}`,
    }),
  },
  {
    key: 'hr',
    label: '심박수',
    unit: ' bpm',
    low: 50,
    high: 100,
    get: (s) => ({ value: s.vitals.cardio.heartRateBpm, text: `${s.vitals.cardio.heartRateBpm}` }),
  },
  {
    key: 'spo2',
    label: 'SpO₂',
    unit: ' %',
    low: 95,
    high: 100,
    get: (s) => ({ value: s.vitals.resp.spo2Pct, text: s.vitals.resp.spo2Pct.toFixed(1) }),
  },
  {
    key: 'rr',
    label: '호흡수',
    unit: ' /분',
    low: 12,
    high: 20,
    get: (s) => ({
      value: s.vitals.resp.respiratoryRateBpm,
      text: s.vitals.resp.respiratoryRateBpm.toFixed(1),
    }),
  },
  {
    key: 'paco2',
    label: 'PaCO₂',
    unit: ' mmHg',
    low: 35,
    high: 45,
    get: (s) => ({ value: s.vitals.resp.paCo2MmHg, text: s.vitals.resp.paCo2MmHg.toFixed(1) }),
  },
  {
    key: 'ph',
    label: '동맥혈 pH',
    unit: '',
    low: 7.35,
    high: 7.45,
    get: (s) => ({ value: s.vitals.resp.arterialPh, text: s.vitals.resp.arterialPh.toFixed(2) }),
  },
  {
    key: 'glu',
    label: '혈당',
    unit: ' mg/dL',
    low: 70,
    high: 140,
    get: (s) => ({ value: s.vitals.metab.glucoseMgDl, text: s.vitals.metab.glucoseMgDl.toFixed(0) }),
  },
  {
    key: 'ins',
    label: '인슐린',
    unit: ' µU/mL',
    low: 2,
    high: 25,
    get: (s) => ({ value: s.vitals.metab.insulinUUmL, text: s.vitals.metab.insulinUUmL.toFixed(1) }),
  },
  {
    key: 'core',
    label: '심부 체온',
    unit: ' °C',
    low: 36.1,
    high: 37.5,
    get: (s) => ({ value: s.vitals.thermal.coreTempC, text: s.vitals.thermal.coreTempC.toFixed(2) }),
  },
  {
    key: 'na',
    label: '혈중 Na⁺',
    unit: ' mmol/L',
    low: 135,
    high: 145,
    get: (s) => ({ value: s.vitals.renal.sodiumMmolL, text: s.vitals.renal.sodiumMmolL.toFixed(1) }),
  },
  {
    key: 'osm',
    label: '혈장 삼투압',
    unit: ' mOsm',
    low: 275,
    high: 295,
    get: (s) => ({
      value: s.vitals.renal.plasmaOsmolalityMOsm,
      text: s.vitals.renal.plasmaOsmolalityMOsm.toFixed(0),
    }),
  },
  {
    key: 'hrv',
    label: 'HRV (RMSSD)',
    unit: ' ms',
    low: 20,
    high: 90,
    get: (s) => ({ value: s.vitals.cardio.hrvRmssdMs, text: `${s.vitals.cardio.hrvRmssdMs}` }),
  },
  {
    key: 'bac',
    label: '혈중알코올',
    unit: ' %',
    low: 0,
    high: 0.03,
    get: (s) => ({
      value: s.vitals.metab.bloodAlcoholPct,
      text: s.vitals.metab.bloodAlcoholPct.toFixed(3),
    }),
  },
  {
    key: 'lactate',
    label: '젖산',
    unit: ' mmol/L',
    low: 0.5,
    high: 2.2,
    get: (s) => ({ value: s.vitals.metab.lactateMmolL, text: s.vitals.metab.lactateMmolL.toFixed(2) }),
  },
  {
    key: 'cort',
    label: '코르티솔',
    unit: ' nmol/L',
    low: 80,
    high: 500,
    get: (s) => ({ value: s.vitals.neuro.cortisolNmolL, text: `${s.vitals.neuro.cortisolNmolL}` }),
  },
  {
    key: 'disc',
    label: 'L4/L5 내압',
    unit: ' MPa',
    low: 0.1,
    high: 0.8,
    get: (s) => ({ value: s.vitals.msk.discPressureMPa, text: s.vitals.msk.discPressureMPa.toFixed(2) }),
  },
];

function rangeStatus(value: number, low: number, high: number): 'ok' | 'warn' | 'alert' {
  if (value >= low && value <= high) return 'ok';
  const span = Math.max(1e-6, high - low);
  const excess = value < low ? (low - value) / span : (value - high) / span;
  return excess > 0.35 ? 'alert' : 'warn';
}

export const OrganInspector: React.FC<OrganInspectorProps> = ({
  step,
  steps,
  selectedOrgan,
  cascadeLogs,
  longTerm,
  onSelectOrgan,
  onSelectTime,
}) => {
  const [showLogs, setShowLogs] = useState(true);
  const o = step.organs;
  const v = step.vitals;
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
        systolicMmHg={v.cardio.systolicBpMmHg}
        diastolicMmHg={v.cardio.diastolicBpMmHg}
        spo2Pct={v.resp.spo2Pct}
        skinBloodFlowPct={v.thermal.skinBloodFlowPct}
        potassiumMmolL={v.renal.potassiumMmolL}
        ionisedCalciumMmolL={v.renal.ionisedCalciumMmolL}
      />

      <Hypnogram steps={steps} activeMinute={step.timeMin} onSelectTime={onSelectTime} />

      {/* Clinical vital signs — reference-range coded */}
      <section className="ins-section">
        <div className="ins-sec-head">
          <h2>임상 생체 지표 (Clinical Vitals)</h2>
        </div>
        <div className="vital-grid">
          {VITAL_TILES.map((t) => {
            const v = t.get(step);
            const status = rangeStatus(v.value, t.low, t.high);
            return (
              <div key={t.key} className={`vital-tile vt-${status}`}>
                <span className="vital-label">{t.label}</span>
                <strong className="tabular vital-value">
                  {v.text}
                  <em>{t.unit}</em>
                </strong>
                <span className="vital-ref tabular">
                  {t.low}–{t.high}
                </span>
              </div>
            );
          })}
        </div>
      </section>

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
        <div className="sys-tile">
          <span>에너지 수지</span>
          <strong className="tabular">
            {step.vitals.metab.energyBalanceKcal >= 0 ? '+' : ''}
            {step.vitals.metab.energyBalanceKcal} kcal
          </strong>
        </div>
        <div className="sys-tile">
          <span>호흡교환율 (RER)</span>
          <strong className="tabular">
            {step.vitals.resp.respiratoryExchangeRatio.toFixed(2)} · 탄수 {step.vitals.metab.carbOxidationPct}%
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
