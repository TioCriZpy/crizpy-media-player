import { useState, useRef, useCallback, useEffect } from 'react';

const API_BASE = '/api';
const API_KEY = import.meta.env.VITE_API_KEY || '';

function playBeep(ctx, freq, startOffset, duration) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffset);
  gain.gain.setValueAtTime(0.001, ctx.currentTime + startOffset);
  gain.gain.exponentialRampToValueAtTime(0.08, ctx.currentTime + startOffset + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + startOffset + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(ctx.currentTime + startOffset);
  osc.stop(ctx.currentTime + startOffset + duration + 0.02);
}

export function useVoiceCommand({ currentVolume, setVolume, onToast }) {
  const [voiceState, setVoiceState] = useState('idle'); // 'idle' | 'listening' | 'processing'
  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const audioCtxRef = useRef(null);
  const vadTimerRef = useRef(null);
  const duckedFromRef = useRef(null);
  const cancelledRef = useRef(false);
  const startedAtRef = useRef(0);
  const stateRef = useRef('idle');

  const updateState = useCallback((next) => {
    stateRef.current = next;
    setVoiceState(next);
  }, []);

  const restoreVolume = useCallback(async () => {
    if (duckedFromRef.current !== null) {
      const prevVol = duckedFromRef.current;
      duckedFromRef.current = null;
      await setVolume(prevVol, true);
    }
  }, [setVolume]);

  const cleanupCapture = useCallback(() => {
    if (vadTimerRef.current) {
      clearInterval(vadTimerRef.current);
      vadTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    recorderRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      if (recorderRef.current && recorderRef.current.state === 'recording') {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      cleanupCapture();
    };
  }, [cleanupCapture]);

  const sendAudio = useCallback(async (blob) => {
    updateState('processing');
    try {
      await restoreVolume();
      const headers = {
        'x-api-key': API_KEY,
        'Content-Type': blob.type || 'audio/webm',
      };
      const token = localStorage.getItem('session_token');
      if (token) headers['x-session-token'] = token;

      const res = await fetch(`${API_BASE}/voice_command`, {
        method: 'POST',
        headers,
        body: blob,
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onToast?.(data.detail || `Error de voz (${res.status})`);
        return;
      }
      if (data.ok) {
        onToast?.(`🎙️ "${data.transcript}" → ${data.message}`);
      } else {
        onToast?.(`🎙️ ${data.message || 'No se entendió el comando'}`);
      }
    } catch {
      onToast?.('Error enviando comando de voz');
    } finally {
      updateState('idle');
    }
  }, [onToast, restoreVolume, updateState]);

  const stopListening = useCallback((cancel = false) => {
    cancelledRef.current = cancel;
    const rec = recorderRef.current;
    if (rec && rec.state === 'recording') {
      try {
        rec.stop();
      } catch {
        cleanupCapture();
        restoreVolume();
        updateState('idle');
      }
    }
  }, [cleanupCapture, restoreVolume, updateState]);

  const startListening = useCallback(async () => {
    if (stateRef.current === 'processing') return false;
    if (stateRef.current === 'listening') {
      const tooShort = Date.now() - startedAtRef.current < 450;
      stopListening(tooShort);
      if (tooShort) onToast?.('🎙️ Cancelado');
      return false;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      onToast?.('Tu navegador no permite micrófono aquí (requiere HTTPS)');
      return false;
    }

    cancelledRef.current = false;
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch {
      onToast?.('Permite el micrófono en Brave para usar comandos de voz');
      return false;
    }

    streamRef.current = stream;

    // Duck volume silently if bot audio is audible
    if (typeof currentVolume === 'number' && currentVolume > 20) {
      duckedFromRef.current = currentVolume;
      const duckVol = Math.max(10, Math.round(currentVolume * 0.3));
      setVolume(duckVol, true);
    }

    // Play pleasant 2-tone ding
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    audioCtxRef.current = ctx;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    playBeep(ctx, 880, 0, 0.08);
    playBeep(ctx, 1318, 0.07, 0.11);

    const mimeType =
      ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'].find((m) =>
        window.MediaRecorder?.isTypeSupported?.(m)
      ) || '';

    const chunks = [];
    const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    recorderRef.current = recorder;

    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);

    let heardSpeech = false;
    let lastSpeechAt = Date.now();
    startedAtRef.current = lastSpeechAt;

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    recorder.onstop = async () => {
      cleanupCapture();
      if (cancelledRef.current) {
        await restoreVolume();
        updateState('idle');
        return;
      }
      if (!heardSpeech) {
        await restoreVolume();
        updateState('idle');
        onToast?.('🎙️ No se escuchó ningún comando');
        return;
      }
      const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
      if (blob.size < 500) {
        await restoreVolume();
        updateState('idle');
        onToast?.('🎙️ Audio muy corto');
        return;
      }
      await sendAudio(blob);
    };

    recorder.start(150);
    updateState('listening');

    vadTimerRef.current = setInterval(() => {
      if (stateRef.current !== 'listening') return;
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
      const rms = Math.sqrt(sum / samples.length);

      const now = Date.now();
      const elapsed = now - startedAtRef.current;
      // Ignore first 200ms so the start ding on speakers does not trigger heardSpeech
      if (elapsed >= 200 && rms > 0.011) {
        heardSpeech = true;
        lastSpeechAt = now;
      }

      const silenceMs = now - lastSpeechAt;
      if (heardSpeech && elapsed > 450 && silenceMs >= 950) {
        stopListening(false);
      } else if (!heardSpeech && elapsed >= 4500) {
        stopListening(false);
      } else if (elapsed >= 7000) {
        stopListening(false);
      }
    }, 60);

    return true;
  }, [cleanupCapture, currentVolume, onToast, restoreVolume, sendAudio, setVolume, stopListening, updateState]);

  const startVoice = useCallback(() => {
    if (stateRef.current === 'idle') {
      return startListening();
    }
    return Promise.resolve(false);
  }, [startListening]);

  return {
    voiceState,
    toggleVoice: startListening,
    startVoice,
  };
}
