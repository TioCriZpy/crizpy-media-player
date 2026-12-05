import { useState, useRef, useEffect, useCallback } from 'react';

const BASE_MODELS_URL = '/openwakeword/models';
const ORT_WASM_CDN = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.23.2/dist/';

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

  const engineRef = useRef(null);
  const runningRef = useRef(false);
  const enabledRef = useRef(false);
  const onWakeRef = useRef(onWakeDetected);
  onWakeRef.current = onWakeDetected;

  const stopEngine = useCallback(async () => {
    runningRef.current = false;
    if (engineRef.current) {
      try {
        await engineRef.current.stop();
      } catch {
        // ignore
      }
    }
  }, []);

  const ensureEngineLoaded = useCallback(async () => {
    if (engineRef.current) return engineRef.current;
    const [ort, { default: WakeWordEngine }, hasCustom] = await Promise.all([
      import('onnxruntime-web'),
      import('openwakeword-wasm-browser'),
      hasCustomOkCrizpyModel(),
    ]);
    ort.env.wasm.numThreads = 1;
    const keyword = hasCustom ? 'ok_crizpy' : 'hey_jarvis';
    const modelFiles = hasCustom
      ? { ok_crizpy: 'ok_crizpy.onnx' }
      : { hey_jarvis: 'hey_jarvis_v0.1.onnx' };

    setWakeKeyword(keyword);

    const engine = new WakeWordEngine({
      baseAssetUrl: BASE_MODELS_URL,
      ortWasmPath: ORT_WASM_CDN,
      keywords: [keyword],
      modelFiles,
      detectionThreshold: hasCustom ? 0.25 : 0.5,
      vadHangoverFrames: 20,
      cooldownMs: 2500,
      debug: localStorage.getItem('wake_debug') === '1',
    });

    engine.on('detect', async () => {
      if (!enabledRef.current) return;
      await stopEngine();
      onWakeRef.current?.();
    });

    engine.on('error', (err) => {
      console.error('[useWakeWord] engine error:', err);
    });

    await engine.load();
    engineRef.current = engine;
    return engine;
  }, [stopEngine]);

  const startEngine = useCallback(async () => {
    const engine = await ensureEngineLoaded();
    if (runningRef.current) return;
    await engine.start();
    runningRef.current = true;
  }, [ensureEngineLoaded]);

  const toggleWakeWord = useCallback(async () => {
    if (wakeLoading) return;

    if (enabledRef.current) {
      enabledRef.current = false;
      setWakeEnabled(false);
      await stopEngine();
      onToast?.('👂 Escucha continua desactivada');
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      onToast?.('Tu navegador no permite micrófono aquí (requiere HTTPS)');
      return;
    }

    setWakeLoading(true);
    try {
      await startEngine();
      enabledRef.current = true;
      setWakeEnabled(true);
      const label = engineRef.current?.config?.keywords?.[0] === 'ok_crizpy'
        ? 'Ok CriZpy'
        : 'Hey Jarvis (temporal hasta entrenar ok_crizpy.onnx)';
      onToast?.(`👂 Manos libres activo: di "${label}"`);
    } catch (err) {
      console.error('[useWakeWord] start failed:', err);
      enabledRef.current = false;
      setWakeEnabled(false);
      await stopEngine();
      onToast?.('No se pudo activar el micrófono para manos libres');
    } finally {
      setWakeLoading(false);
    }
  }, [onToast, startEngine, stopEngine, wakeLoading]);

  // Resume wake word listening after voice command finishes
  useEffect(() => {
    if (!wakeEnabled || voiceState !== 'idle' || runningRef.current || wakeLoading) return;
    const timer = setTimeout(() => {
      if (enabledRef.current && voiceState === 'idle' && !runningRef.current) {
        startEngine().catch(() => {});
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [startEngine, voiceState, wakeEnabled, wakeLoading]);

  // Stop wake word if user starts manual push-to-talk
  useEffect(() => {
    if (voiceState !== 'idle' && runningRef.current) {
      stopEngine();
    }
  }, [stopEngine, voiceState]);

  useEffect(() => {
    return () => {
      enabledRef.current = false;
      stopEngine();
    };
  }, [stopEngine]);

  const wakeLabel = wakeKeyword === 'ok_crizpy' ? 'Ok CriZpy' : 'Hey Jarvis (temporal)';

  return {
    wakeEnabled,
    wakeLoading,
    wakeKeyword,
    wakeLabel,
    toggleWakeWord,
  };
}
