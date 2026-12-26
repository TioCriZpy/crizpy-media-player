import { useState, useRef, useEffect, useCallback } from 'react';

const BASE_MODELS_URL = '/openwakeword/models';
const ORT_WASM_CDN = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.23.2/dist/';
const WATCHDOG_INTERVAL_MS = 3500;
const SOFT_RECYCLE_MS = 20 * 60 * 1000;
const RETRY_DELAYS_MS = [400, 1200, 2500];

const SENSITIVITY_PRESETS = {
  alta: { label: 'Alta', detectionThreshold: 0.18, vadThreshold: 0.38, vadHangoverFrames: 26 },
  normal: { label: 'Normal', detectionThreshold: 0.25, vadThreshold: 0.5, vadHangoverFrames: 20 },
  ruidoso: { label: 'Ruidoso', detectionThreshold: 0.35, vadThreshold: 0.62, vadHangoverFrames: 16 },
};

async function hasCustomOkCrizpyModel() {
  try {
    const res = await fetch(`${BASE_MODELS_URL}/ok_crizpy.onnx`, { method: 'HEAD' });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    return res.ok && !ct.includes('text/html');
  } catch {
    return false;
  }
}

export function useWakeWord({ voiceState, onWakeDetected, onToast }) {
  const [wakeEnabled, setWakeEnabled] = useState(false);
  const [wakeLoading, setWakeLoading] = useState(false);
  const [wakeKeyword, setWakeKeyword] = useState('ok_crizpy');
  const [wakeSensitivity, setWakeSensitivityState] = useState(() => {
    const saved = localStorage.getItem('wake_sensitivity');
    return saved && SENSITIVITY_PRESETS[saved] ? saved : 'normal';
  });

  const engineRef = useRef(null);
  const sensitivityRef = useRef(wakeSensitivity);
  sensitivityRef.current = wakeSensitivity;
  const runningRef = useRef(false);
  const enabledRef = useRef(false);
  const loadingRef = useRef(false);
  const detectingRef = useRef(false);
  const voiceStateRef = useRef(voiceState);
  const resumeTimerRef = useRef(null);
  const opQueueRef = useRef(Promise.resolve());
  const onWakeRef = useRef(onWakeDetected);
  const onToastRef = useRef(onToast);

  voiceStateRef.current = voiceState;
  onWakeRef.current = onWakeDetected;
  onToastRef.current = onToast;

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

    const preset = SENSITIVITY_PRESETS[sensitivityRef.current] || SENSITIVITY_PRESETS.normal;
    const engine = new ResilientWakeWordEngine({
      baseAssetUrl: BASE_MODELS_URL,
      ortWasmPath: ORT_WASM_CDN,
      keywords: [keyword],
      modelFiles,
      detectionThreshold: hasCustom ? preset.detectionThreshold : 0.5,
      vadThreshold: preset.vadThreshold,
      vadHangoverFrames: preset.vadHangoverFrames,
      maxPendingChunks: 6,
      cooldownMs: 2200,
      debug: localStorage.getItem('wake_debug') === '1',
    });

    engine.on('detect', async () => {
      if (!enabledRef.current || detectingRef.current) return;
      detectingRef.current = true;
      let clonedStream = null;
      try {
        // Clone live mic track before stopping wake engine to eliminate getUserMedia gap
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
    await engine.start();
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

  const toggleWakeWord = useCallback(async () => {
    if (loadingRef.current) return;

    if (enabledRef.current) {
      enabledRef.current = false;
      setWakeEnabled(false);
      await stopEngine();
      onToastRef.current?.('👂 Escucha continua desactivada');
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      onToastRef.current?.('Tu navegador no permite micrófono aquí (requiere HTTPS)');
      return;
    }

    loadingRef.current = true;
    setWakeLoading(true);
    try {
      await startEngine();
      enabledRef.current = true;
      setWakeEnabled(true);
      const label = engineRef.current?.config?.keywords?.[0] === 'ok_crizpy'
        ? 'Ok CriZpy'
        : 'Hey Jarvis (temporal hasta entrenar ok_crizpy.onnx)';
      onToastRef.current?.(`👂 Manos libres activo: di "${label}"`);
    } catch (err) {
      console.error('[useWakeWord] start failed:', err);
      enabledRef.current = false;
      setWakeEnabled(false);
      await stopEngine();
      onToastRef.current?.('No se pudo activar el micrófono para manos libres');
    } finally {
      loadingRef.current = false;
      setWakeLoading(false);
    }
  }, [startEngine, stopEngine]);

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
      // Check recovery both when returning and shortly after going hidden (gaming/minimized)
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
    if (!SENSITIVITY_PRESETS[mode]) return;
    sensitivityRef.current = mode;
    setWakeSensitivityState(mode);
    localStorage.setItem('wake_sensitivity', mode);
    const preset = SENSITIVITY_PRESETS[mode];
    if (engineRef.current) {
      engineRef.current.updateThresholds({
        detectionThreshold: wakeKeyword === 'ok_crizpy' ? preset.detectionThreshold : 0.5,
        vadThreshold: preset.vadThreshold,
        vadHangoverFrames: preset.vadHangoverFrames,
      });
    }
    onToastRef.current?.(`👂 Sensibilidad "Ok CriZpy": ${preset.label}`);
  }, [wakeKeyword]);

  const wakeLabel = wakeKeyword === 'ok_crizpy' ? 'Ok CriZpy' : 'Hey Jarvis (temporal)';

  return {
    wakeEnabled,
    wakeLoading,
    wakeKeyword,
    wakeLabel,
    wakeSensitivity,
    setWakeSensitivity,
    toggleWakeWord,
  };
}
