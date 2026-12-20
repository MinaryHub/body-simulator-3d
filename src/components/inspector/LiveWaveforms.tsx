import React, { useEffect, useRef } from 'react';

interface LiveWaveformsProps {
  heartRateBpm: number;
  hrvMs: number;
  respiratoryRateBpm: number;
  stomachMotilityCpm: number;
  stomachFillPct: number;
}

/**
 * Generates an authentic single-beat P-QRS-T ECG deflection for normalized beat phase u in [0, 1).
 */
function sampleEcg(u: number): number {
  const p = 0.16 * Math.exp(-Math.pow((u - 0.16) / 0.045, 2));
  const q = -0.18 * Math.exp(-Math.pow((u - 0.31) / 0.014, 2));
  const r = 1.0 * Math.exp(-Math.pow((u - 0.345) / 0.014, 2));
  const s = -0.28 * Math.exp(-Math.pow((u - 0.382) / 0.016, 2));
  const t = 0.28 * Math.exp(-Math.pow((u - 0.62) / 0.075, 2));
  return p + q + r + s + t;
}

export const LiveWaveforms: React.FC<LiveWaveformsProps> = ({
  heartRateBpm,
  hrvMs,
  respiratoryRateBpm,
  stomachMotilityCpm,
  stomachFillPct,
}) => {
  const ecgCanvasRef = useRef<HTMLCanvasElement>(null);
  const respCanvasRef = useRef<HTMLCanvasElement>(null);
  const paramsRef = useRef({
    heartRateBpm,
    hrvMs,
    respiratoryRateBpm,
    stomachMotilityCpm,
    stomachFillPct,
  });

  useEffect(() => {
    paramsRef.current = {
      heartRateBpm,
      hrvMs,
      respiratoryRateBpm,
      stomachMotilityCpm,
      stomachFillPct,
    };
  }, [heartRateBpm, hrvMs, respiratoryRateBpm, stomachMotilityCpm, stomachFillPct]);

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
            const val = sampleEcg(beatPhase);
            const y = h * 0.68 - val * (h * 0.5);
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
      }

      // 2. Respiration (teal) + EGG Stomach Motility (amber)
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
