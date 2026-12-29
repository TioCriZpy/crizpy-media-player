import { useState, useRef, useEffect, useCallback } from 'react';

const API_BASE = '/api';
const API_KEY = import.meta.env.VITE_API_KEY || '';
const BASE_MODELS_URL = '/openwakeword/models';
const ORT_WASM_CDN = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.23.2/dist/';
const WATCHDOG_INTERVAL_MS = 3500;
const SOFT_RECYCLE_MS = 20 * 60 * 1000;
const RETRY_DELAYS_MS = [400, 1200, 2500];

export const WAKE_PRESETS = {
  alta: { label: 'Alta', detectionThreshold: 0.16, vadThreshold: 0.35, vadHangoverFrames: 26 },
  normal: { label: 'Normal', detectionThreshold: 0.24, vadThreshold: 0.48, vadHangoverFrames: 20 },
  ruidoso: { label: 'Ruidoso', detectionThreshold: 0.34, vadThreshold: 0.60, vadHangoverFrames: 16 },
};

function readNum(key, fallback, min, max) {
  const n = parseFloat(localStorage.getItem(key) || '');
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

async function hasCustomOkCrizpyModel() {
  try {
    const res = await fetch(`${BASE_MODELS_URL}/ok_crizpy.onnx`, { method: 'HEAD' });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    return res.ok && !ct.includes('text/html');
  } catch {
    return false;
  }
}

async function verifyWakeWithGroq(wavBlob) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3200);
  try {
    const headers = {
      'x-api-key': API_KEY,
      'Content-Type': wavBlob.type || 'audio/wav',
    };
    const token = localStorage.getItem('session_token');
    if (token) headers['x-session-token'] = token;

    const res = await fetch(`${API_BASE}/wake_verify`, {
      method: 'POST',
      headers,
      body: wavBlob,
      signal: ctrl.signal,
    });
    if (!res.ok) {
      return { ok: false, errorStatus: res.status };
    }
    const data = await res.json().catch(() => ({}));
    return { ok: true, verified: Boolean(data.verified), transcript: data.transcript || '', matched: data.matched || '' };
  } catch {
    return { ok: false, errorStatus: 0 };
  } finally {
    clearTimeout(timer);
  }
}

export function useWakeWord({ voiceState, onWakeDetected, onToast }) {
  const [wakeEnabled, setWakeEnabled] = useState(false);
  const [wakeLoading, setWakeLoading] = useState(false);
  const [wakeKeyword, setWakeKeyword] = useState('ok_crizpy');
  const [wakeSensitivity, setWakeSensitivityState] = useState(() => {
    const saved = localStorage.getItem('wake_sensitivity');
    return saved && (WAKE_PRESETS[saved] || saved === 'custom') ? saved : 'normal';
  });
  const [wakeThreshold, setWakeThresholdState] = useState(() => {
    const saved = localStorage.getItem('wake_sensitivity');
    const preset = WAKE_PRESETS[saved] || WAKE_PRESETS.normal;
    return readNum('wake_custom_threshold', preset.detectionThreshold, 0.08, 0.85);
  });
  const [wakeGain, setWakeGainState] = useState(() => readNum('wake_gain', 1.2, 0.5, 3.0));
  const [wakeDeviceId, setWakeDeviceIdState] = useState(() => localStorage.getItem('wake_device_id') || '');
  const [wakePatience, setWakePatienceState] = useState(() => Math.round(readNum('wake_patience', 2, 1, 3)));
  const [wakeGroqVerify, setWakeGroqVerifyState] = useState(() => {
    const saved = localStorage.getItem('wake_groq_verify');
    return saved === null ? true : saved === '1';
  });
  const [lastVerify, setLastVerify] = useState(null); // { ok, verified, transcript, score, ts, fallback? }

  const engineRef = useRef(null);
  const sensitivityRef = useRef(wakeSensitivity);
  const thresholdRef = useRef(wakeThreshold);
  const gainRef = useRef(wakeGain);
  const deviceIdRef = useRef(wakeDeviceId);
  const patienceRef = useRef(wakePatience);
  const groqVerifyRef = useRef(wakeGroqVerify);
  const calibratingRef = useRef(false);
  const scoreListenersRef = useRef(new Set());

  sensitivityRef.current = wakeSensitivity;
  thresholdRef.current = wakeThreshold;
  gainRef.current = wakeGain;
  deviceIdRef.current = wakeDeviceId;
  patienceRef.current = wakePatience;
  groqVerifyRef.current = wakeGroqVerify;

  const runningRef = useRef(false);
  const enabledRef = useRef(false);
  const loadingRef = useRef(false);
  const detectingRef = useRef(false);
  const verifyingRef = useRef(false);
  const voiceStateRef = useRef(voiceState);
  const resumeTimerRef = useRef(null);
  const opQueueRef = useRef(Promise.resolve());
  const onWakeRef = useRef(onWakeDetected);
  const onToastRef = useRef(onToast);

  voiceStateRef.current = voiceState;
  onWakeRef.current = onWakeDetected;
  onToastRef.current = onToast;

  const subscribeScore = useCallback((listener) => {
    scoreListenersRef.current.add(listener);
    return () => {
      scoreListenersRef.current.delete(listener);
    };
  }, []);

  const getCurrentPreset = () => WAKE_PRESETS[sensitivityRef.current] || WAKE_PRESETS.normal;

  const runSerialized = useCallback((task) => {
    const next = opQueueRef.current.then(task, task);
    opQueueRef.current = next.catch(() => {});
    return next;
  }, []);

  const clearResumeTimer = useCallback(() => {
    if (resumeTimerRef.current) {
      clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
  }, []);

  const stopEngineRaw = useCallback(async () => {
    runningRef.current = false;
    if (engineRef.current) {
      try {
        await engineRef.current.stop();
      } catch {
        // ignore
      }
    }
  }, []);

  const stopEngine = useCallback(() => {
    clearResumeTimer();
    return runSerialized(stopEngineRaw);
  }, [clearResumeTimer, runSerialized, stopEngineRaw]);

  const scheduleResumeRef = useRef(null);

  const ensureEngineLoaded = useCallback(async () => {
    if (engineRef.current) return engineRef.current;
    const [ort, { ResilientWakeWordEngine }, hasCustom] = await Promise.all([
      import('onnxruntime-web'),
      import('../utils/ResilientWakeWordEngine'),
      hasCustomOkCrizpyModel(),
    ]);
    ort.env.wasm.numThreads = 1;
    const keyword = hasCustom ? 'ok_crizpy' : 'hey_jarvis';
    const modelFiles = hasCustom
      ? { ok_crizpy: 'ok_crizpy.onnx' }
      : { hey_jarvis: 'hey_jarvis_v0.1.onnx' };

    setWakeKeyword(keyword);

    const preset = getCurrentPreset();
    const engine = new ResilientWakeWordEngine({
      baseAssetUrl: BASE_MODELS_URL,
      ortWasmPath: ORT_WASM_CDN,
      keywords: [keyword],
      modelFiles,
      detectionThreshold: hasCustom ? thresholdRef.current : 0.5,
      vadThreshold: preset.vadThreshold,
      vadHangoverFrames: preset.vadHangoverFrames,
      patience: patienceRef.current,
      calibrating: calibratingRef.current,
      maxPendingChunks: 6,
      cooldownMs: 2200,
      debug: localStorage.getItem('wake_debug') === '1',
    });

    engine.on('score', (payload) => {
      if (scoreListenersRef.current.size === 0) return;
      for (const fn of scoreListenersRef.current) {
        try {
          fn(payload);
        } catch {
          // ignore
        }
      }
    });

    engine.on('detect', async ({ keyword: detectedKw, score, wavBlob }) => {
      if (!enabledRef.current || detectingRef.current || verifyingRef.current || calibratingRef.current) return;

      // Hybrid Groq Whisper guard: reject non-"Ok CriZpy" spikes silently without cutting the mic!
      if (groqVerifyRef.current && detectedKw === 'ok_crizpy' && wavBlob) {
        verifyingRef.current = true;
        try {
          const check = await verifyWakeWithGroq(wavBlob);
          if (!enabledRef.current || voiceStateRef.current !== 'idle' || calibratingRef.current) return;

          if (check.ok) {
            setLastVerify({
              ok: true,
              verified: check.verified,
              transcript: check.transcript,
              score,
              ts: Date.now(),
            });
            if (!check.verified) {
              engine.setCooldown(1200);
              return;
            }
          } else {
            // Groq offline / quota / timeout: only trigger on very high local confidence
            const fallbackThreshold = Math.max(0.45, thresholdRef.current * 1.8);
            setLastVerify({
              ok: false,
              verified: score >= fallbackThreshold,
              transcript: '',
              score,
              fallback: true,
              ts: Date.now(),
            });
            if (score < fallbackThreshold) {
              engine.setCooldown(1200);
              return;
            }
          }
        } finally {
          verifyingRef.current = false;
        }
      }

      if (!enabledRef.current || detectingRef.current || calibratingRef.current) return;
      detectingRef.current = true;
      let clonedStream = null;
      try {
        clonedStream = engine.cloneAudioStream?.() || null;
        await stopEngine();
        const started = await onWakeRef.current?.({ fromWake: true, stream: clonedStream });
        if (started === false) {
          if (clonedStream) {
            clonedStream.getTracks().forEach((t) => t.stop());
          }
          if (enabledRef.current && voiceStateRef.current === 'idle') {
            scheduleResumeRef.current?.(400, 0);
          }
        }
      } catch {
        if (clonedStream) {
          clonedStream.getTracks().forEach((t) => t.stop());
        }
      } finally {
        detectingRef.current = false;
      }
    });

    engine.on('unhealthy', () => {
      if (!enabledRef.current || voiceStateRef.current !== 'idle' || detectingRef.current) return;
      runningRef.current = false;
      scheduleResumeRef.current?.(250, 0);
    });

    engine.on('error', (err) => {
      console.error('[useWakeWord] engine error:', err);
    });

    await engine.load();
    engineRef.current = engine;
    return engine;
  }, [stopEngine]);

  const startEngineRaw = useCallback(async () => {
    const engine = await ensureEngineLoaded();
    if (runningRef.current && engine.isHealthy()) return;
    if (runningRef.current) {
      await stopEngineRaw();
    }
    await engine.start({
      deviceId: deviceIdRef.current || undefined,
      gain: gainRef.current,
    });
    runningRef.current = true;
  }, [ensureEngineLoaded, stopEngineRaw]);

  const startEngine = useCallback(() => {
    return runSerialized(startEngineRaw);
  }, [runSerialized, startEngineRaw]);

  const restartEngine = useCallback((reason = 'recovery') => {
    return runSerialized(async () => {
      if (!enabledRef.current || voiceStateRef.current !== 'idle' || detectingRef.current) return;
      console.debug('[useWakeWord] restarting wake engine:', reason);
      await stopEngineRaw();
      await startEngineRaw();
    });
  }, [runSerialized, startEngineRaw, stopEngineRaw]);

  const scheduleResume = useCallback((delayMs = 350, attempt = 0) => {
    clearResumeTimer();
    if (!enabledRef.current || voiceStateRef.current !== 'idle') return;
    resumeTimerRef.current = setTimeout(async () => {
      resumeTimerRef.current = null;
      if (!enabledRef.current || voiceStateRef.current !== 'idle' || loadingRef.current || detectingRef.current) {
        return;
      }
      if (runningRef.current && engineRef.current?.isHealthy()) {
        return;
      }
      try {
        await restartEngine(attempt > 0 ? `retry_${attempt}` : 'resume');
      } catch (err) {
        console.warn('[useWakeWord] resume attempt failed:', attempt, err);
        if (!enabledRef.current || voiceStateRef.current !== 'idle') return;
        if (attempt < RETRY_DELAYS_MS.length) {
          scheduleResume(RETRY_DELAYS_MS[attempt], attempt + 1);
        } else {
          enabledRef.current = false;
          setWakeEnabled(false);
          await stopEngineRaw();
          onToastRef.current?.('👂 Escucha continua se detuvo: no se pudo reactivar el micrófono');
        }
      }
    }, delayMs);
  }, [clearResumeTimer, restartEngine, stopEngineRaw]);

  scheduleResumeRef.current = scheduleResume;

  const ensureWakeRunning = useCallback(async () => {
    if (enabledRef.current && runningRef.current && engineRef.current?.isHealthy()) return true;
    if (loadingRef.current) return false;
    if (!navigator.mediaDevices?.getUserMedia) {
      onToastRef.current?.('Tu navegador no permite micrófono aquí (requiere HTTPS)');
      return false;
    }
    loadingRef.current = true;
    setWakeLoading(true);
    try {
      await startEngine();
      enabledRef.current = true;
      setWakeEnabled(true);
      return true;
    } catch (err) {
      console.error('[useWakeWord] start failed:', err);
      enabledRef.current = false;
      setWakeEnabled(false);
      await stopEngine();
      onToastRef.current?.('No se pudo activar el micrófono para manos libres');
      return false;
    } finally {
      loadingRef.current = false;
      setWakeLoading(false);
    }
  }, [startEngine, stopEngine]);

  const toggleWakeWord = useCallback(async () => {
    if (loadingRef.current) return;

    if (enabledRef.current) {
      enabledRef.current = false;
      setWakeEnabled(false);
      await stopEngine();
      onToastRef.current?.('👂 Escucha continua desactivada');
      return;
    }

    const ok = await ensureWakeRunning();
    if (ok) {
      const label = engineRef.current?.config?.keywords?.[0] === 'ok_crizpy'
        ? 'Ok CriZpy'
        : 'Hey Jarvis (temporal)';
      const extra = groqVerifyRef.current && engineRef.current?.config?.keywords?.[0] === 'ok_crizpy'
        ? ' · Filtro Whisper ON'
        : '';
      onToastRef.current?.(`👂 Manos libres activo: di "${label}"${extra}`);
    }
  }, [ensureWakeRunning, stopEngine]);

  // Resume wake word listening after voice command finishes
  useEffect(() => {
    if (!wakeEnabled || voiceState !== 'idle' || wakeLoading) return;
    if (!runningRef.current) {
      scheduleResume(350, 0);
    }
    return () => clearResumeTimer();
  }, [clearResumeTimer, scheduleResume, voiceState, wakeEnabled, wakeLoading]);

  // Stop wake word if user starts manual push-to-talk
  useEffect(() => {
    if (voiceState !== 'idle' && runningRef.current) {
      stopEngine();
    }
  }, [stopEngine, voiceState]);

  // Watchdog + browser visibility/device recovery while hands-free is active
  useEffect(() => {
    if (!wakeEnabled) return;

    const checkAndRecover = async (reason) => {
      if (!enabledRef.current || voiceStateRef.current !== 'idle' || loadingRef.current || detectingRef.current) {
        return;
      }
      const engine = engineRef.current;
      if (!runningRef.current || !engine) {
        scheduleResume(150, 0);
        return;
      }
      const ok = await engine.ensureRunning();
      if (!ok) {
        runningRef.current = false;
        scheduleResume(150, 0);
        return;
      }
      if (Date.now() - engine.startedAt >= SOFT_RECYCLE_MS && !engine._isSpeechActive) {
        restartEngine(`${reason}_recycle`).catch(() => {
          runningRef.current = false;
          scheduleResume(400, 0);
        });
      }
    };

    const interval = setInterval(() => {
      checkAndRecover('watchdog');
    }, WATCHDOG_INTERVAL_MS);

    const onVisibility = () => {
      setTimeout(() => checkAndRecover(document.hidden ? 'hidden' : 'visibility'), 250);
    };
    const onFocus = () => {
      setTimeout(() => checkAndRecover('focus'), 250);
    };
    const onDeviceChange = () => {
      setTimeout(() => checkAndRecover('devicechange'), 400);
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    navigator.mediaDevices?.addEventListener?.('devicechange', onDeviceChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      navigator.mediaDevices?.removeEventListener?.('devicechange', onDeviceChange);
    };
  }, [restartEngine, scheduleResume, wakeEnabled]);

  useEffect(() => {
    return () => {
      enabledRef.current = false;
      clearResumeTimer();
      stopEngine();
    };
  }, [clearResumeTimer, stopEngine]);

  const setWakeSensitivity = useCallback((mode) => {
    if (!WAKE_PRESETS[mode]) return;
    const preset = WAKE_PRESETS[mode];
    sensitivityRef.current = mode;
    thresholdRef.current = preset.detectionThreshold;
    setWakeSensitivityState(mode);
    setWakeThresholdState(preset.detectionThreshold);
    localStorage.setItem('wake_sensitivity', mode);
    localStorage.setItem('wake_custom_threshold', String(preset.detectionThreshold));
    if (engineRef.current) {
      engineRef.current.updateThresholds({
        detectionThreshold: wakeKeyword === 'ok_crizpy' ? preset.detectionThreshold : 0.5,
        vadThreshold: preset.vadThreshold,
        vadHangoverFrames: preset.vadHangoverFrames,
      });
    }
    onToastRef.current?.(`👂 Sensibilidad "Ok CriZpy": ${preset.label} (${preset.detectionThreshold.toFixed(2)})`);
  }, [wakeKeyword]);

  const setWakeThreshold = useCallback((val) => {
    const n = Math.max(0.08, Math.min(0.85, Number(val)));
    if (!Number.isFinite(n)) return;
    const rounded = Math.round(n * 100) / 100;
    thresholdRef.current = rounded;
    sensitivityRef.current = 'custom';
    setWakeThresholdState(rounded);
    setWakeSensitivityState('custom');
    localStorage.setItem('wake_sensitivity', 'custom');
    localStorage.setItem('wake_custom_threshold', String(rounded));
    if (engineRef.current) {
      engineRef.current.updateThresholds({
        detectionThreshold: wakeKeyword === 'ok_crizpy' ? rounded : 0.5,
      });
    }
  }, [wakeKeyword]);

  const setWakeGain = useCallback((val) => {
    const n = Math.max(0.5, Math.min(3.0, Number(val)));
    if (!Number.isFinite(n)) return;
    const rounded = Math.round(n * 10) / 10;
    gainRef.current = rounded;
    setWakeGainState(rounded);
    localStorage.setItem('wake_gain', String(rounded));
    engineRef.current?.setGain?.(rounded);
  }, []);

  const setWakePatience = useCallback((val) => {
    const n = Math.max(1, Math.min(3, Math.round(Number(val))));
    if (!Number.isFinite(n)) return;
    patienceRef.current = n;
    setWakePatienceState(n);
    localStorage.setItem('wake_patience', String(n));
    engineRef.current?.updateThresholds?.({ patience: n });
  }, []);

  const setWakeGroqVerify = useCallback((enabled) => {
    const next = Boolean(enabled);
    groqVerifyRef.current = next;
    setWakeGroqVerifyState(next);
    localStorage.setItem('wake_groq_verify', next ? '1' : '0');
    onToastRef.current?.(`🛡️ Filtro Groq Whisper: ${next ? 'ON (silencioso)' : 'OFF (solo local)'}`);
  }, []);

  const setWakeDeviceId = useCallback(async (id) => {
    const next = String(id || '');
    deviceIdRef.current = next;
    setWakeDeviceIdState(next);
    localStorage.setItem('wake_device_id', next);
    if (enabledRef.current && runningRef.current) {
      await restartEngine('device_change');
    }
  }, [restartEngine]);

  const setCalibrating = useCallback((active) => {
    const next = Boolean(active);
    calibratingRef.current = next;
    engineRef.current?.updateThresholds?.({ calibrating: next });
  }, []);

  const wakeLabel = wakeKeyword === 'ok_crizpy' ? 'Ok CriZpy' : 'Hey Jarvis (temporal)';

  return {
    wakeEnabled,
    wakeLoading,
    wakeKeyword,
    wakeLabel,
    wakeSensitivity,
    setWakeSensitivity,
    wakeThreshold,
    setWakeThreshold,
    wakeGain,
    setWakeGain,
    wakeDeviceId,
    setWakeDeviceId,
    wakePatience,
    setWakePatience,
    wakeGroqVerify,
    setWakeGroqVerify,
    lastVerify,
    subscribeScore,
    setCalibrating,
    ensureWakeRunning,
    toggleWakeWord,
  };
}
