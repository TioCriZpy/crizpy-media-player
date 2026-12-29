import { useState, useEffect, useRef } from 'react';
import { WAKE_PRESETS } from '../hooks/useWakeWord';

export function WakeCalibratorModal({ open, onClose, wake, onToast }) {
  const [devices, setDevices] = useState([]);
  const [live, setLive] = useState({ score: 0, vadConfidence: 0, vadActive: false, rms: 0, hits: 0 });
  const [peak, setPeak] = useState(0);
  const [sampling, setSampling] = useState(false);
  const [samples, setSamples] = useState([]); // peaks from 3 spoken attempts
  const samplePeakRef = useRef(0);
  const sampleTimerRef = useRef(null);

  const loadDevices = async () => {
    try {
      const list = await navigator.mediaDevices?.enumerateDevices?.() || [];
      setDevices(list.filter((d) => d.kind === 'audioinput'));
    } catch {
      setDevices([]);
    }
  };

  useEffect(() => {
    if (!open) return;
    wake.setCalibrating(true);
    loadDevices();
    const unsub = wake.subscribeScore((payload) => {
      const score = Number(payload.score) || 0;
      setLive({
        score,
        vadConfidence: Number(payload.vadConfidence) || 0,
        vadActive: Boolean(payload.vadActive),
        rms: Number(payload.rms) || 0,
        hits: Number(payload.hits) || 0,
      });
      setPeak((p) => (score > p ? score : p));
      if (score > samplePeakRef.current) {
        samplePeakRef.current = score;
      }
    });
    return () => {
      unsub();
      wake.setCalibrating(false);
      if (sampleTimerRef.current) clearTimeout(sampleTimerRef.current);
      setSampling(false);
    };
  }, [open, wake.setCalibrating, wake.subscribeScore]);

  if (!open) return null;

  const captureSample = async () => {
    if (!wake.wakeEnabled) {
      const ok = await wake.ensureWakeRunning();
      if (!ok) return;
      loadDevices();
    }
    setSampling(true);
    samplePeakRef.current = 0;
    if (sampleTimerRef.current) clearTimeout(sampleTimerRef.current);
    sampleTimerRef.current = setTimeout(() => {
      const captured = Math.round(samplePeakRef.current * 100) / 100;
      setSampling(false);
      setSamples((prev) => {
        const next = [...prev, captured].slice(-5);
        return next;
      });
    }, 2200);
  };

  const applyAutoThreshold = () => {
    if (samples.length < 2) {
      onToast?.('Haz al menos 2 pruebas diciendo "Ok CriZpy" primero');
      return;
    }
    const valid = samples.filter((s) => s > 0.05);
    if (!valid.length) {
      onToast?.('Picos muy bajos — sube la ganancia del micrófono o acércate');
      return;
    }
    const minPeak = Math.min(...valid);
    // Keep headroom below your quietest valid try so it catches you reliably
    const recommended = Math.max(0.1, Math.min(0.65, Math.round(minPeak * 0.72 * 100) / 100));
    wake.setWakeThreshold(recommended);
    onToast?.(`🎯 Umbral auto-ajustado a ${recommended.toFixed(2)} (pico mín: ${minPeak.toFixed(2)})`);
  };

  const scorePct = Math.min(100, Math.round(live.score * 100));
  const peakPct = Math.min(100, Math.round(peak * 100));
  const threshPct = Math.min(100, Math.round(wake.wakeThreshold * 100));
  const rmsPct = Math.min(100, Math.round(live.rms * 350));

  return (
    <div className="login-modal-overlay" onClick={onClose}>
      <div className="login-modal wake-cal-modal" onClick={(e) => e.stopPropagation()}>
        <div className="login-modal-header wake-cal-header">
          <span>🎛️ Calibrar &quot;Ok CriZpy&quot;</span>
          <button type="button" className="wake-cal-close" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>

        <div className="wake-cal-body">
          <div className="wake-cal-status">
            <span className={`wake-cal-dot ${wake.wakeEnabled ? 'on' : ''}`} />
            <span>
              {wake.wakeEnabled
                ? 'Escuchando en modo prueba (no ejecuta comandos)'
                : 'Micrófono apagado — pulsa Activar prueba'}
            </span>
            {!wake.wakeEnabled && (
              <button
                type="button"
                className="wake-cal-btn primary"
                disabled={wake.wakeLoading}
                onClick={async () => {
                  await wake.ensureWakeRunning();
                  loadDevices();
                }}
              >
                {wake.wakeLoading ? '⏳ Cargando...' : '▶ Activar prueba'}
              </button>
            )}
          </div>

          <div className="wake-cal-meter-block">
            <div className="wake-cal-row-label">
              <span>Score modelo: <b>{live.score.toFixed(2)}</b></span>
              <span>Pico: <b>{peak.toFixed(2)}</b> <button type="button" className="wake-cal-link" onClick={() => setPeak(0)}>reset</button></span>
            </div>
            <div className="wake-cal-bar">
              <div
                className={`wake-cal-fill ${live.score >= wake.wakeThreshold ? 'hit' : ''}`}
                style={{ width: `${scorePct}%` }}
              />
              <div className="wake-cal-peak" style={{ left: `${peakPct}%` }} title={`Pico ${peak.toFixed(2)}`} />
              <div className="wake-cal-thresh" style={{ left: `${threshPct}%` }} title={`Umbral ${wake.wakeThreshold.toFixed(2)}`} />
            </div>
            <div className="wake-cal-meta">
              <span className={`wake-cal-chip ${live.vadActive ? 'on' : ''}`}>
                VAD: {live.vadActive ? 'Voz' : 'Silencio'} ({live.vadConfidence.toFixed(2)})
              </span>
              <span className="wake-cal-chip">
                Mic: {rmsPct}%
              </span>
              <span className="wake-cal-chip">
                Frames: {live.hits}/{wake.wakePatience}
              </span>
            </div>
          </div>

          <div className="wake-cal-grid">
            <label className="wake-cal-field">
              <span>Micrófono</span>
              <div className="wake-cal-mic-row">
                <select
                  value={wake.wakeDeviceId}
                  onChange={(e) => wake.setWakeDeviceId(e.target.value)}
                >
                  <option value="">Por defecto del sistema</option>
                  {devices.map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId}>
                      {d.label || `Micrófono ${i + 1}`}
                    </option>
                  ))}
                </select>
                <button type="button" className="wake-cal-btn" onClick={loadDevices} title="Actualizar micrófonos">↻</button>
              </div>
            </label>

            <label className="wake-cal-field">
              <span>Ganancia mic: <b>{wake.wakeGain.toFixed(1)}×</b></span>
              <input
                type="range"
                min="0.5"
                max="3.0"
                step="0.1"
                value={wake.wakeGain}
                onChange={(e) => wake.setWakeGain(e.target.value)}
              />
            </label>

            <label className="wake-cal-field">
              <span>Umbral detección: <b>{wake.wakeThreshold.toFixed(2)}</b> ({wake.wakeSensitivity === 'custom' ? 'Custom' : WAKE_PRESETS[wake.wakeSensitivity]?.label})</span>
              <input
                type="range"
                min="0.08"
                max="0.80"
                step="0.01"
                value={wake.wakeThreshold}
                onChange={(e) => wake.setWakeThreshold(e.target.value)}
              />
              <div className="wake-cal-presets">
                {Object.entries(WAKE_PRESETS).map(([key, p]) => (
                  <button
                    key={key}
                    type="button"
                    className={`wake-cal-btn ${wake.wakeSensitivity === key ? 'active' : ''}`}
                    onClick={() => wake.setWakeSensitivity(key)}
                  >
                    {p.label} ({p.detectionThreshold.toFixed(2)})
                  </button>
                ))}
              </div>
            </label>

            <div className="wake-cal-field">
              <span>Confirmación (anti-ruido)</span>
              <div className="wake-cal-presets">
                {[1, 2, 3].map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={`wake-cal-btn ${wake.wakePatience === n ? 'active' : ''}`}
                    onClick={() => wake.setWakePatience(n)}
                  >
                    {n} frame{n > 1 ? 's' : ''}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <label className="wake-cal-toggle">
            <input
              type="checkbox"
              checked={wake.wakeGroqVerify}
              onChange={(e) => wake.setWakeGroqVerify(e.target.checked)}
            />
            <span>
              <b>Verificación híbrida Groq Whisper</b> (elimina falsos disparos en silencio antes de abrir el mic)
            </span>
          </label>

          <div className="wake-cal-test-box">
            <div className="wake-cal-test-actions">
              <button
                type="button"
                className="wake-cal-btn primary"
                disabled={sampling || wake.wakeLoading}
                onClick={captureSample}
              >
                {sampling ? '🎤 Di "Ok CriZpy" ahora...' : '🎤 Probar frase (2s)'}
              </button>
              <button
                type="button"
                className="wake-cal-btn"
                disabled={samples.length < 2}
                onClick={applyAutoThreshold}
              >
                🎯 Auto-ajustar
              </button>
              {samples.length > 0 && (
                <button type="button" className="wake-cal-link" onClick={() => setSamples([])}>limpiar</button>
              )}
            </div>
            {samples.length > 0 && (
              <div className="wake-cal-samples">
                Picos capturados: {samples.map((s, i) => <span key={i} className={`wake-cal-sample ${s >= wake.wakeThreshold ? 'ok' : ''}`}>{s.toFixed(2)}</span>)}
              </div>
            )}
          </div>

          {wake.lastVerify && (
            <div className={`wake-cal-last ${wake.lastVerify.verified ? 'ok' : 'rej'}`}>
              <b>Último Whisper:</b> {wake.lastVerify.verified ? '✅ Aceptado' : '🛑 Rechazado'}
              {wake.lastVerify.fallback ? ' (fallback local)' : ''}
              {wake.lastVerify.transcript ? ` — "${wake.lastVerify.transcript}"` : ''}
              {' '}({Number(wake.lastVerify.score || 0).toFixed(2)})
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
