import { useState, useRef, useCallback, useEffect } from 'react';

const API_BASE = '/api';
const API_KEY = import.meta.env.VITE_API_KEY || '';

function playBeep(ctx, freq, startOffset, duration, peak = 0.08) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffset);
  gain.gain.setValueAtTime(0.001, ctx.currentTime + startOffset);
  gain.gain.exponentialRampToValueAtTime(peak, ctx.currentTime + startOffset + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + startOffset + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(ctx.currentTime + startOffset);
  osc.stop(ctx.currentTime + startOffset + duration + 0.02);
}

function playFeedbackChime(kind) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    if (kind === 'ok') {
      playBeep(ctx, 1046, 0, 0.06, 0.06);
      playBeep(ctx, 1396, 0.065, 0.09, 0.06);
    } else {
      playBeep(ctx, 330, 0, 0.08, 0.06);
      playBeep(ctx, 247, 0.085, 0.12, 0.06);
    }
    setTimeout(() => ctx.close().catch(() => {}), 380);
  } catch {
    // ignore
  }
}

function speakShort(text) {
  try {
    if (!('speechSynthesis' in window)) return;
    const cleaned = String(text || '')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
      .replace(/[▶⏸⏮⏭⏹🔀🔁🔊🎙️👂❤️💛📻⏩🧹📋🚚👍❌⛔🔌🎶]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 75);
    if (!cleaned) return;
    window.speechSynthesis.cancel();
    const utt = new SpeechSynthesisUtterance(cleaned);
    utt.lang = 'es-ES';
    utt.rate = 1.15;
    utt.volume = 0.85;
    const voices = window.speechSynthesis.getVoices?.() || [];
    const esVoice = voices.find((v) => v.lang?.toLowerCase().startsWith('es'));
    if (esVoice) utt.voice = esVoice;
    window.speechSynthesis.speak(utt);
  } catch {
    // ignore
  }
}

function sendBgNotification(title, body) {
  try {
    if (!document.hidden) return;
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    new Notification(title, { body, icon: '/crizpy-icon-192.png', silent: true });
  } catch {
    // ignore
  }
}

export function useVoiceCommand({ currentVolume, setVolume, onToast, voiceFeedback = false, voiceNotifications = false }) {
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
        const msg = data.detail || `Error de voz (${res.status})`;
        playFeedbackChime('err');
        if (voiceFeedback && document.hidden) speakShort(msg);
        if (voiceNotifications) sendBgNotification('CriZpy Voz — Error', msg);
        onToast?.(msg);
        return;
      }
      if (data.ok) {
        playFeedbackChime('ok');
        if (voiceFeedback && document.hidden) speakShort(data.message);
        if (voiceNotifications) sendBgNotification('CriZpy Voz', `"${data.transcript}" -> ${data.message}`);
        onToast?.(`🎙️ "${data.transcript}" → ${data.message}`);
      } else {
        const msg = data.message || 'No se entendió el comando';
        playFeedbackChime('err');
        if (voiceFeedback && document.hidden) speakShort('No entendí el comando');
        if (voiceNotifications) sendBgNotification('CriZpy Voz', msg);
        onToast?.(`🎙️ ${msg}`);
      }
    } catch {
      playFeedbackChime('err');
      onToast?.('Error enviando comando de voz');
    } finally {
      updateState('idle');
    }
  }, [onToast, restoreVolume, updateState, voiceFeedback, voiceNotifications]);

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

  const startListening = useCallback(async (opts = {}) => {
    const isWakeTriggered = Boolean(opts && opts.fromWake);
    const providedStream = opts && opts.stream ? opts.stream : null;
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
    let stream = providedStream;
    if (!stream || stream.getAudioTracks().every((t) => t.readyState !== 'live')) {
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
    }

    streamRef.current = stream;

    // Duck volume silently if bot audio is audible
    if (typeof currentVolume === 'number' && currentVolume > 20) {
      duckedFromRef.current = currentVolume;
      const duckVol = Math.max(10, Math.round(currentVolume * 0.3));
      setVolume(duckVol, true);
    }

    // Play pleasant 2-tone ding (slightly shorter/quieter when coming from wake word)
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    audioCtxRef.current = ctx;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    if (isWakeTriggered) {
      playBeep(ctx, 988, 0, 0.055, 0.055);
      playBeep(ctx, 1318, 0.05, 0.075, 0.055);
    } else {
      playBeep(ctx, 880, 0, 0.08, 0.08);
      playBeep(ctx, 1318, 0.07, 0.11, 0.08);
    }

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
    let noiseSamples = [];
    let speechThreshold = 0.011;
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
        playFeedbackChime('err');
        updateState('idle');
        onToast?.('🎙️ No se escuchó ningún comando');
        return;
      }
      const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
      if (blob.size < 500) {
        await restoreVolume();
        playFeedbackChime('err');
        updateState('idle');
        onToast?.('🎙️ Audio muy corto');
        return;
      }
      await sendAudio(blob);
    };

    recorder.start(120);
    updateState('listening');

    const dingGuardMs = isWakeTriggered ? 120 : 200;
    vadTimerRef.current = setInterval(() => {
      if (stateRef.current !== 'listening') return;
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
      const rms = Math.sqrt(sum / samples.length);

      const now = Date.now();
      const elapsed = now - startedAtRef.current;
      // Calibrate adaptive noise floor briefly so GPU fans/keyboards don't break VAD
      if (elapsed < dingGuardMs && noiseSamples.length < 4) {
        noiseSamples.push(rms);
        const avgNoise = noiseSamples.reduce((a, b) => a + b, 0) / noiseSamples.length;
        speechThreshold = Math.min(0.028, Math.max(0.009, avgNoise * 1.9));
      }
      if (elapsed >= dingGuardMs && rms > speechThreshold) {
        heardSpeech = true;
        lastSpeechAt = now;
      }

      const silenceMs = now - lastSpeechAt;
      if (heardSpeech && elapsed > 450 && silenceMs >= 950) {
        stopListening(false);
      } else if (!heardSpeech && elapsed >= 4500) {
        stopListening(false);
      } else if (elapsed >= 7500) {
        stopListening(false);
      }
    }, 60);

    return true;
  }, [cleanupCapture, currentVolume, onToast, restoreVolume, sendAudio, setVolume, stopListening, updateState]);

  const startVoice = useCallback((opts = {}) => {
    if (stateRef.current === 'idle') {
      return startListening(opts);
    }
    return Promise.resolve(false);
  }, [startListening]);

  return {
    voiceState,
    toggleVoice: startListening,
    startVoice,
  };
}
