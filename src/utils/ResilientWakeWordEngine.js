import * as ort from 'onnxruntime-web';
import { WakeWordEngine } from 'openwakeword-wasm-browser';

const AUDIO_PROCESSOR_WORKLET = `
class AudioProcessor extends AudioWorkletProcessor {
    bufferSize = 1280;
    _buffer = new Float32Array(this.bufferSize);
    _pos = 0;
    process(inputs) {
        const input = inputs[0][0];
        if (input) {
            for (let i = 0; i < input.length; i++) {
                this._buffer[this._pos++] = input[i];
                if (this._pos === this.bufferSize) {
                    this.port.postMessage(this._buffer);
                    this._pos = 0;
                }
            }
        }
        return true;
    }
}
registerProcessor('audio-processor', AudioProcessor);
`;

const RING_SECONDS = 2.0;

function encodeWavPcm16(samples, sampleRate = 16000) {
  const numSamples = samples.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

export class ResilientWakeWordEngine extends WakeWordEngine {
  constructor(options = {}) {
    super(options);
    this.lastChunkAt = 0;
    this.startedAt = 0;
    this._silenceSinceAt = 0;
    this._pendingChunks = 0;
    this._stopped = true;
    this._workletURL = null;
    this._silentSink = null;
    this._lastVadConfidence = 0;
    this._lastRms = 0;
    this._consecutiveHits = {};
    this._cooldownTimer = null;

    this.maxPendingChunks = Number(options.maxPendingChunks) || 6;
    this.vadThreshold = typeof options.vadThreshold === 'number' ? options.vadThreshold : 0.48;
    this.patience = Math.max(1, Math.min(5, Number(options.patience) || 2));
    this.calibrating = Boolean(options.calibrating);

    // Circular PCM ring buffer for hybrid Whisper wake verification
    this._ringSize = Math.floor((this.config.sampleRate || 16000) * RING_SECONDS);
    this._ringBuffer = new Float32Array(this._ringSize);
    this._ringPos = 0;
    this._ringFilled = 0;
  }

  updateThresholds({ detectionThreshold, vadThreshold, vadHangoverFrames, patience, calibrating } = {}) {
    if (typeof detectionThreshold === 'number' && this.config) {
      this.config.detectionThreshold = detectionThreshold;
    }
    if (typeof vadThreshold === 'number') {
      this.vadThreshold = vadThreshold;
    }
    if (typeof vadHangoverFrames === 'number' && this.config) {
      this.config.vadHangoverFrames = vadHangoverFrames;
    }
    if (typeof patience === 'number') {
      this.patience = Math.max(1, Math.min(5, Math.round(patience)));
    }
    if (typeof calibrating === 'boolean') {
      this.calibrating = calibrating;
    }
  }

  setCooldown(ms = 1400) {
    this._isDetectionCoolingDown = true;
    if (this._cooldownTimer) clearTimeout(this._cooldownTimer);
    this._cooldownTimer = setTimeout(() => {
      this._isDetectionCoolingDown = false;
      this._cooldownTimer = null;
    }, Math.max(200, ms));
  }

  _pushRingSamples(chunk) {
    const n = chunk.length;
    const size = this._ringSize;
    if (n >= size) {
      this._ringBuffer.set(chunk.subarray(n - size), 0);
      this._ringPos = 0;
      this._ringFilled = size;
      return;
    }
    const endSpace = size - this._ringPos;
    if (n <= endSpace) {
      this._ringBuffer.set(chunk, this._ringPos);
    } else {
      this._ringBuffer.set(chunk.subarray(0, endSpace), this._ringPos);
      this._ringBuffer.set(chunk.subarray(endSpace), 0);
    }
    this._ringPos = (this._ringPos + n) % size;
    this._ringFilled = Math.min(size, this._ringFilled + n);
  }

  getRecentWavBlob(seconds = 1.9) {
    const sr = this.config.sampleRate || 16000;
    const want = Math.min(this._ringFilled, Math.floor(sr * seconds));
    if (want < sr * 0.4) return null;
    const out = new Float32Array(want);
    const start = (this._ringPos - want + this._ringSize) % this._ringSize;
    const firstPart = Math.min(want, this._ringSize - start);
    out.set(this._ringBuffer.subarray(start, start + firstPart), 0);
    if (firstPart < want) {
      out.set(this._ringBuffer.subarray(0, want - firstPart), firstPart);
    }
    return encodeWavPcm16(out, sr);
  }

  cloneAudioStream() {
    if (!this._mediaStream) return null;
    const tracks = this._mediaStream.getAudioTracks().filter((t) => t.readyState === 'live');
    if (!tracks.length) return null;
    try {
      return new MediaStream(tracks.map((t) => t.clone()));
    } catch {
      return null;
    }
  }

  async _openMicStream(deviceId) {
    const baseAudio = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    };
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: deviceId ? { ...baseAudio, deviceId: { exact: deviceId } } : baseAudio,
      });
    } catch (err) {
      if (deviceId && (err?.name === 'OverconstrainedError' || err?.name === 'NotFoundError')) {
        console.warn('[ResilientWakeWordEngine] saved device unavailable, falling back to default mic');
        return await navigator.mediaDevices.getUserMedia({ audio: baseAudio });
      }
      throw err;
    }
  }

  async start({ deviceId, gain = 1.0 } = {}) {
    if (!this._loaded) throw new Error('Call load() before start()');
    if (this._workletNode) return;

    this._stopped = false;
    this._pendingChunks = 0;
    this._consecutiveHits = {};
    this._ringPos = 0;
    this._ringFilled = 0;
    this._ringBuffer.fill(0);

    const now = Date.now();
    this.startedAt = now;
    this.lastChunkAt = now;
    this._silenceSinceAt = now;

    this._resetState();
    this._mediaStream = await this._openMicStream(deviceId);

    this._audioContext = new AudioContext({ sampleRate: this.config.sampleRate });
    if (this._audioContext.state === 'suspended') {
      this._audioContext.resume().catch(() => {});
    }

    const source = this._audioContext.createMediaStreamSource(this._mediaStream);
    this._gainNode = this._audioContext.createGain();
    this._gainNode.gain.value = Math.max(0.2, Math.min(4.0, Number(gain) || 1.0));

    const blob = new Blob([AUDIO_PROCESSOR_WORKLET], { type: 'application/javascript' });
    this._workletURL = URL.createObjectURL(blob);
    await this._audioContext.audioWorklet.addModule(this._workletURL);
    this._workletNode = new AudioWorkletNode(this._audioContext, 'audio-processor');

    // Silent sink keeps AudioWorklet pulling frames without ever leaking mic audio to speakers
    this._silentSink = this._audioContext.createGain();
    this._silentSink.gain.value = 0;

    this._workletNode.port.onmessage = (event) => {
      if (this._stopped) return;
      const chunk = event.data;
      if (!chunk) return;
      this.lastChunkAt = Date.now();
      const copy = new Float32Array(chunk);
      this._pushRingSamples(copy);
      if (this._pendingChunks >= this.maxPendingChunks) {
        return;
      }
      this._pendingChunks += 1;
      this._processingQueue = this._processingQueue
        .then(() => {
          if (this._stopped) return;
          return this._processChunk(copy);
        })
        .catch((err) => {
          this._emitter.emit('error', err);
        })
        .finally(() => {
          this._pendingChunks = Math.max(0, this._pendingChunks - 1);
        });
    };

    source.connect(this._gainNode);
    this._gainNode.connect(this._workletNode);
    this._workletNode.connect(this._silentSink);
    this._silentSink.connect(this._audioContext.destination);

    this._audioContext.onstatechange = () => {
      if (this._stopped || !this._audioContext) return;
      const state = this._audioContext.state;
      if (state === 'suspended' || state === 'interrupted') {
        this._audioContext.resume().catch(() => {
          if (!this._stopped) {
            this._emitter.emit('unhealthy', { reason: `audio_context_${state}` });
          }
        });
      }
    };

    for (const track of this._mediaStream.getAudioTracks()) {
      track.onended = () => {
        if (!this._stopped) {
          this._emitter.emit('unhealthy', { reason: 'track_ended' });
        }
      };
    }

    this._debug('Resilient mic started', { deviceId: deviceId || 'default', gain: this._gainNode.gain.value });
  }

  async stop() {
    this._stopped = true;
    if (this._cooldownTimer) {
      clearTimeout(this._cooldownTimer);
      this._cooldownTimer = null;
    }
    if (this._audioContext) {
      this._audioContext.onstatechange = null;
    }
    if (this._mediaStream) {
      for (const track of this._mediaStream.getAudioTracks()) {
        track.onended = null;
      }
    }
    if (this._silentSink) {
      try { this._silentSink.disconnect(); } catch {}
      this._silentSink = null;
    }
    await super.stop();
    if (this._workletURL) {
      try { URL.revokeObjectURL(this._workletURL); } catch {}
      this._workletURL = null;
    }
    this._pendingChunks = 0;
    this._consecutiveHits = {};
  }

  resetVadState() {
    if (this._vadState?.h?.data && this._vadState?.c?.data) {
      this._vadState.h.data.fill(0);
      this._vadState.c.data.fill(0);
    }
  }

  async _runVad(chunk) {
    try {
      const tensor = new ort.Tensor('float32', chunk, [1, chunk.length]);
      const sr = new ort.Tensor('int64', [BigInt(this.config.sampleRate)], []);
      const res = await this._vadModel.run({ input: tensor, sr, h: this._vadState.h, c: this._vadState.c });
      this._vadState.h = res.hn;
      this._vadState.c = res.cn;
      const confidence = res.output.data[0];
      if (!Number.isFinite(confidence)) {
        this.resetVadState();
        this._lastVadConfidence = 0;
        return false;
      }
      this._lastVadConfidence = confidence;
      this._debug('VAD result', { confidence: Number(confidence.toFixed(3)) });
      return confidence > this.vadThreshold;
    } catch (err) {
      this.resetVadState();
      this._lastVadConfidence = 0;
      this._emitter.emit('error', err);
      return false;
    }
  }

  async _runInference(chunk, isSpeechActive, emitEvents) {
    const melspecTensor = new ort.Tensor('float32', chunk, [1, this.config.frameSize]);
    const melspecResults = await this._melspecModel.run({ [this._melspecModel.inputNames[0]]: melspecTensor });
    const newMelData = melspecResults[this._melspecModel.outputNames[0]].data;

    for (let j = 0; j < newMelData.length; j++) {
      newMelData[j] = newMelData[j] / 10.0 + 2.0;
    }
    for (let j = 0; j < 5; j++) {
      this._melBuffer.push(new Float32Array(newMelData.subarray(j * 32, (j + 1) * 32)));
    }

    while (this._melBuffer.length >= 76) {
      const windowFrames = this._melBuffer.slice(0, 76);
      const flattenedMel = new Float32Array(76 * 32);
      for (let j = 0; j < windowFrames.length; j++) {
        flattenedMel.set(windowFrames[j], j * 32);
      }

      const embeddingFeeds = { [this._embeddingModel.inputNames[0]]: new ort.Tensor('float32', flattenedMel, [1, 76, 32, 1]) };
      const embeddingOut = await this._embeddingModel.run(embeddingFeeds);
      const newEmbedding = embeddingOut[this._embeddingModel.outputNames[0]].data;
      const embeddingVector = new Float32Array(newEmbedding);

      const threshold = this.config.detectionThreshold;
      const vadBypassThreshold = Math.max(0.45, threshold * 1.9);
      const instantPassThreshold = Math.max(0.62, threshold * 2.4);

      for (const name of Object.keys(this._keywordModels)) {
        const keywordModel = this._keywordModels[name];
        keywordModel.history.shift();
        keywordModel.history.push(embeddingVector);

        const flattenedEmbeddings = new Float32Array(keywordModel.windowSize * 96);
        for (let j = 0; j < keywordModel.history.length; j++) {
          flattenedEmbeddings.set(keywordModel.history[j], j * 96);
        }
        const finalInput = new ort.Tensor('float32', flattenedEmbeddings, [1, keywordModel.windowSize, 96]);
        const results = await keywordModel.session.run({ [keywordModel.session.inputNames[0]]: finalInput });
        const score = Number(results[keywordModel.session.outputNames[0]].data[0]) || 0;
        keywordModel.scores.shift();
        keywordModel.scores.push(score);

        // Multi-frame confirmation with slight hysteresis to suppress random single-frame spikes
        let hits = this._consecutiveHits[name] || 0;
        if (score >= threshold) {
          hits += 1;
        } else if (score < threshold * 0.85) {
          hits = 0;
        }
        this._consecutiveHits[name] = hits;

        const vadOk = isSpeechActive || score >= vadBypassThreshold;
        const confirmed = hits >= this.patience || score >= instantPassThreshold;

        this._emitter.emit('score', {
          keyword: name,
          score,
          vadConfidence: this._lastVadConfidence,
          vadActive: isSpeechActive,
          rms: this._lastRms,
          hits,
          threshold,
          patience: this.patience,
        });

        this._debug('Keyword score', {
          keyword: name,
          score: Number(score.toFixed(3)),
          hits,
          vadOk,
          threshold,
        });

        const keywordActive = this._activeKeywords.has(name);
        if (
          emitEvents &&
          !this.calibrating &&
          keywordActive &&
          confirmed &&
          vadOk &&
          !this._isDetectionCoolingDown
        ) {
          this._consecutiveHits[name] = 0;
          this.setCooldown(this.config.cooldownMs || 2200);
          const wavBlob = this.getRecentWavBlob(1.9);
          this._emitter.emit('detect', {
            keyword: name,
            score,
            vadConfidence: this._lastVadConfidence,
            vadActive: isSpeechActive,
            at: performance.now(),
            wavBlob,
          });
        }
      }
      this._melBuffer.splice(0, 8);
    }
  }

  async _processChunk(chunk, opts = {}) {
    if (this._stopped) return;
    let sumSq = 0;
    for (let i = 0; i < chunk.length; i++) sumSq += chunk[i] * chunk[i];
    this._lastRms = Math.sqrt(sumSq / chunk.length);

    await super._processChunk(chunk, opts);
    if (this._isSpeechActive) {
      this._silenceSinceAt = Date.now();
    } else if (Date.now() - this._silenceSinceAt >= 45000) {
      this.resetVadState();
      this._silenceSinceAt = Date.now();
    }
  }

  async ensureRunning() {
    if (this._stopped || !this._audioContext) return false;
    if (this._audioContext.state === 'suspended' || this._audioContext.state === 'interrupted') {
      try {
        await this._audioContext.resume();
      } catch {
        return false;
      }
    }
    return this.isHealthy();
  }

  isHealthy(maxStaleMs = 3500) {
    if (this._stopped || !this._audioContext || !this._workletNode || !this._mediaStream) {
      return false;
    }
    if (this._audioContext.state !== 'running') {
      return false;
    }
    const tracks = this._mediaStream.getAudioTracks();
    if (!tracks.length || tracks.every((t) => t.readyState !== 'live')) {
      return false;
    }
    if (Date.now() - this.lastChunkAt > maxStaleMs) {
      return false;
    }
    return true;
  }
}
