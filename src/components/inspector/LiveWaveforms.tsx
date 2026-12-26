import React, { useEffect, useRef } from 'react';

interface LiveWaveformsProps {
  heartRateBpm: number;
  hrvMs: number;
  respiratoryRateBpm: number;
  stomachMotilityCpm: number;
  stomachFillPct: number;
  systolicMmHg: number;
  diastolicMmHg: number;
  spo2Pct: number;
  skinBloodFlowPct: number;
  potassiumMmolL: number;
  ionisedCalciumMmolL: number;
}

/**
 * Arterial pressure for normalized beat phase u in [0, 1), returned as 0-1 between the
 * diastolic and systolic pressures. The shape is the textbook one: a fast systolic upstroke,
 * a decaying runoff, and the dicrotic notch where the aortic valve shuts.
 */
function sampleArterial(u: number): number {
  if (u < 0.12) return Math.pow(u / 0.12, 0.62);
  const t = (u - 0.12) / 0.88;
  const runoff = Math.exp(-2.7 * t);
  const notch = -0.16 * Math.exp(-Math.pow((u - 0.33) / 0.035, 2));
  const rebound = 0.17 * Math.exp(-Math.pow((u - 0.4) / 0.07, 2));
  return Math.max(0, runoff + notch + rebound);
}

/**
 * Photoplethysmograph for normalized beat phase u in [0, 1). The optical trace lags the
 * pressure wave by roughly a fifth of a cycle at the fingertip and is smoother for it.
 */
function samplePleth(u: number): number {
  const shifted = (u + 0.8) % 1;
  if (shifted < 0.18) return Math.pow(shifted / 0.18, 0.75);
  const t = (shifted - 0.18) / 0.82;
  return Math.max(0, Math.exp(-2.2 * t) + 0.13 * Math.exp(-Math.pow((shifted - 0.45) / 0.1, 2)));
}

/**
 * Generates an authentic single-beat P-QRS-T ECG deflection for normalized beat phase u in [0, 1).
 */
/**
 * One beat, as a sum of Gaussians, shaped by the two electrolytes the myocardium reads.
 *
 * Potassium sets the resting membrane potential, so it rewrites the trace from end to end:
 * as it rises, repolarisation becomes abrupt and the T wave grows tall and narrow, the
 * atria stop depolarising and the P wave flattens away, and conduction slows until the QRS
 * widens towards the sine wave of an arrest. As it falls the T wave flattens instead and a
 * U wave emerges behind it. Ionised calcium sets the length of the plateau, so it moves the
 * T wave in time rather than in size: a low calcium is a long QT.
 *
 * These are the textbook changes clinicians read a strip for, and they come out of the same
 * values the engine is already computing.
 */
function sampleEcg(u: number, potassium: number, ionisedCalcium: number): number {
  const kDev = potassium - 4.25;
  const hyper = Math.max(0, kDev);
  const hypo = Math.max(0, -kDev);

  // Atrial depolarisation fades as potassium climbs, towards atrial standstill.
  const pAmp = Math.max(0, 0.16 - hyper * 0.075);
  // Conduction slows, so the whole QRS is drawn out in time.
  const qrsWiden = 1 + hyper * 0.3;
  // Repolarisation: taller and narrower as potassium rises, flatter as it falls.
  const tAmp = Math.min(1.05, Math.max(0.03, 0.28 + kDev * 0.3));
  const tWidth = Math.max(0.034, 0.075 - hyper * 0.016 + hypo * 0.012);
  // The plateau, and with it the QT interval, lengthens when ionised calcium is low.
  const tCentre = 0.62 + (1.24 - ionisedCalcium) * 0.26;
  // A U wave surfaces behind the T wave in hypokalaemia.
  const uAmp = Math.min(0.14, hypo * 0.1);

  const p = pAmp * Math.exp(-Math.pow((u - 0.16) / 0.045, 2));
  const q = -0.18 * Math.exp(-Math.pow((u - 0.31) / (0.014 * qrsWiden), 2));
  const r = 1.0 * Math.exp(-Math.pow((u - 0.345) / (0.014 * qrsWiden), 2));
  const s = -0.28 * Math.exp(-Math.pow((u - 0.382) / (0.016 * qrsWiden), 2));
  const t = tAmp * Math.exp(-Math.pow((u - tCentre) / tWidth, 2));
  const uw = uAmp * Math.exp(-Math.pow((u - (tCentre + 0.14)) / 0.05, 2));
  return p + q + r + s + t + uw;
}

export const LiveWaveforms: React.FC<LiveWaveformsProps> = ({
  heartRateBpm,
  hrvMs,
  respiratoryRateBpm,
  stomachMotilityCpm,
  stomachFillPct,
  systolicMmHg,
  diastolicMmHg,
  spo2Pct,
  skinBloodFlowPct,
  potassiumMmolL,
  ionisedCalciumMmolL,
}) => {
  const ecgCanvasRef = useRef<HTMLCanvasElement>(null);
  const artCanvasRef = useRef<HTMLCanvasElement>(null);
  const respCanvasRef = useRef<HTMLCanvasElement>(null);
  const paramsRef = useRef({
    heartRateBpm,
    hrvMs,
    respiratoryRateBpm,
    stomachMotilityCpm,
    stomachFillPct,
    systolicMmHg,
    diastolicMmHg,
    spo2Pct,
    skinBloodFlowPct,
    potassiumMmolL,
    ionisedCalciumMmolL,
  });

  useEffect(() => {
    paramsRef.current = {
      heartRateBpm,
      hrvMs,
      respiratoryRateBpm,
      stomachMotilityCpm,
      stomachFillPct,
      systolicMmHg,
      diastolicMmHg,
      spo2Pct,
      skinBloodFlowPct,
      potassiumMmolL,
      ionisedCalciumMmolL,
    };
  }, [
    heartRateBpm,
    hrvMs,
    respiratoryRateBpm,
    stomachMotilityCpm,
    stomachFillPct,
    systolicMmHg,
    diastolicMmHg,
    spo2Pct,
    skinBloodFlowPct,
    potassiumMmolL,
    ionisedCalciumMmolL,
  ]);

  useEffect(() => {
    let rafId = 0;
    let timeSec = 0;
    let lastTs = performance.now();

    const draw = (ts: number) => {
      const dt = Math.min(0.05, (ts - lastTs) / 1000);
      lastTs = ts;
      timeSec += dt;

      const p = paramsRef.current;

      // 1. ECG Trace
      const ecgCanvas = ecgCanvasRef.current;
      if (ecgCanvas) {
        const ctx = ecgCanvas.getContext('2d');
        if (ctx) {
          const w = ecgCanvas.width;
          const h = ecgCanvas.height;
          ctx.fillStyle = '#0e141d';
          ctx.fillRect(0, 0, w, h);

          // Subtle baseline
          ctx.strokeStyle = 'rgba(148,163,184,0.14)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(0, h * 0.68);
          ctx.lineTo(w, h * 0.68);
          ctx.stroke();

          ctx.strokeStyle = '#ff5c72';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          const spanSec = 3.2;
          const baseHz = Math.max(0.75, p.heartRateBpm / 60);
          const jitterAmp = Math.min(0.12, p.hrvMs / 650);
          for (let x = 0; x < w; x++) {
            const sampleT = timeSec - (1 - x / w) * spanSec;
            // Subtle respiratory sinus arrhythmia proportional to HRV
            const rsa = 1 + Math.sin(sampleT * (p.respiratoryRateBpm / 60) * Math.PI * 2) * jitterAmp;
            const beatPhase = ((sampleT * baseHz * rsa) % 1 + 1) % 1;
            const val = sampleEcg(beatPhase, p.potassiumMmolL, p.ionisedCalciumMmolL);
            const y = h * 0.68 - val * (h * 0.5);
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
      }

      // 2. Arterial pressure (violet) + fingertip plethysmograph (green)
      const artCanvas = artCanvasRef.current;
      if (artCanvas) {
        const ctx = artCanvas.getContext('2d');
        if (ctx) {
          const w = artCanvas.width;
          const h = artCanvas.height;
          ctx.fillStyle = '#0e141d';
          ctx.fillRect(0, 0, w, h);

          const spanSec = 3.2;
          const baseHz = Math.max(0.75, p.heartRateBpm / 60);
          const jitterAmp = Math.min(0.12, p.hrvMs / 650);

          // The pressure trace is drawn on a fixed 40-180 mmHg scale so the systolic peak and
          // the diastolic trough move up and down the panel as the real pressures do.
          const toY = (mmHg: number) => h - ((mmHg - 40) / 140) * h;
          ctx.strokeStyle = 'rgba(148,163,184,0.14)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(0, toY(p.diastolicMmHg));
          ctx.lineTo(w, toY(p.diastolicMmHg));
          ctx.stroke();

          ctx.strokeStyle = '#a78bfa';
          ctx.lineWidth = 1.7;
          ctx.beginPath();
          for (let x = 0; x < w; x++) {
            const sampleT = timeSec - (1 - x / w) * spanSec;
            const rsa = 1 + Math.sin(sampleT * (p.respiratoryRateBpm / 60) * Math.PI * 2) * jitterAmp;
            const u = ((sampleT * baseHz * rsa) % 1 + 1) % 1;
            const mmHg =
              p.diastolicMmHg + sampleArterial(u) * Math.max(8, p.systolicMmHg - p.diastolicMmHg);
            const y = toY(mmHg);
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();

          // Pulse oximetry: amplitude is the perfusion index, so a vasoconstricted finger
          // gives the flat, low-amplitude trace that makes a real SpO2 reading unreliable.
          const perfusion = Math.max(0.12, Math.min(1, p.skinBloodFlowPct / 45));
          ctx.strokeStyle = '#34d399';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          for (let x = 0; x < w; x++) {
            const sampleT = timeSec - (1 - x / w) * spanSec;
            const rsa = 1 + Math.sin(sampleT * (p.respiratoryRateBpm / 60) * Math.PI * 2) * jitterAmp;
            const u = ((sampleT * baseHz * rsa) % 1 + 1) % 1;
            const y = h * 0.93 - samplePleth(u) * h * 0.3 * perfusion;
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
      }

      // 3. Respiration (teal) + EGG Stomach Motility (amber)
      const respCanvas = respCanvasRef.current;
      if (respCanvas) {
        const ctx = respCanvas.getContext('2d');
        if (ctx) {
          const w = respCanvas.width;
          const h = respCanvas.height;
          ctx.fillStyle = '#0e141d';
          ctx.fillRect(0, 0, w, h);

          ctx.strokeStyle = 'rgba(148,163,184,0.14)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(0, h * 0.5);
          ctx.lineTo(w, h * 0.5);
          ctx.stroke();

          const spanSec = 8.0;
          // Respiratory wave
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          const respHz = Math.max(0.12, p.respiratoryRateBpm / 60);
          for (let x = 0; x < w; x++) {
            const t = timeSec - (1 - x / w) * spanSec;
            const y = h * 0.5 - Math.sin(t * respHz * Math.PI * 2) * (h * 0.3);
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();

          // EGG peristalsis wave (sped up visually relative to cpm for readability)
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          const eggHz = Math.max(0.25, (p.stomachMotilityCpm / 60) * 16);
          const eggAmp = 0.08 + (p.stomachFillPct / 100) * 0.24;
          for (let x = 0; x < w; x++) {
            const t = timeSec - (1 - x / w) * spanSec;
            const y = h * 0.5 - Math.sin(t * eggHz * Math.PI * 2) * (h * eggAmp);
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
      }

      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  return (
    <div className="waveform-block">
      <div className="wave-card">
        <div className="wave-head">
          <span>ECG 심전도</span>
          <span className="tabular wave-meta">
            <strong style={{ color: '#ff6b80' }}>{heartRateBpm} bpm</strong> · HRV {hrvMs} ms
          </span>
        </div>
        <canvas ref={ecgCanvasRef} width={280} height={46} className="wave-canvas" />
      </div>

      <div className="wave-card">
        <div className="wave-head">
          <span>동맥압 · 맥파(SpO₂)</span>
          <span className="tabular wave-meta">
            <strong style={{ color: '#a78bfa' }}>
              {Math.round(systolicMmHg)}/{Math.round(diastolicMmHg)}
            </strong>{' '}
            mmHg · <strong style={{ color: '#34d399' }}>{spo2Pct.toFixed(1)}%</strong>
          </span>
        </div>
        <canvas ref={artCanvasRef} width={280} height={46} className="wave-canvas" />
      </div>

      <div className="wave-card">
        <div className="wave-head">
          <span>호흡 · 위전도(EGG)</span>
          <span className="tabular wave-meta">
            <strong style={{ color: '#38bdf8' }}>{respiratoryRateBpm.toFixed(1)}</strong>/분 ·{' '}
            <strong style={{ color: '#f59e0b' }}>{stomachMotilityCpm.toFixed(1)}</strong> cpm
          </span>
        </div>
        <canvas ref={respCanvasRef} width={280} height={42} className="wave-canvas" />
      </div>
    </div>
  );
};
