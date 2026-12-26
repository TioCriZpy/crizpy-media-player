import * as ort from 'onnxruntime-web';
import { WakeWordEngine } from 'openwakeword-wasm-browser';

export class ResilientWakeWordEngine extends WakeWordEngine {
  constructor(options = {}) {
    super(options);
    this.lastChunkAt = 0;
    this.startedAt = 0;
    this._silenceSinceAt = 0;
    this._pendingChunks = 0;
    this._stopped = true;
    this.maxPendingChunks = Number(options.maxPendingChunks) || 6;
    this.vadThreshold = typeof options.vadThreshold === 'number' ? options.vadThreshold : 0.5;
  }

  updateThresholds({ detectionThreshold, vadThreshold, vadHangoverFrames } = {}) {
    if (typeof detectionThreshold === 'number' && this.config) {
      this.config.detectionThreshold = detectionThreshold;
    }
    if (typeof vadThreshold === 'number') {
      this.vadThreshold = vadThreshold;
    }
    if (typeof vadHangoverFrames === 'number' && this.config) {
      this.config.vadHangoverFrames = vadHangoverFrames;
    }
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

  async start(opts = {}) {
    this._stopped = false;
    this._pendingChunks = 0;
    const now = Date.now();
    this.startedAt = now;
    this.lastChunkAt = now;
    this._silenceSinceAt = now;

    await super.start(opts);

    if (this._workletNode) {
      this._workletNode.port.onmessage = (event) => {
        if (this._stopped) return;
        const chunk = event.data;
        if (!chunk) return;
        this.lastChunkAt = Date.now();
        if (this._pendingChunks >= this.maxPendingChunks) {
          return;
        }
        const copy = new Float32Array(chunk);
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
    }

    if (this._audioContext) {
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
    }

    if (this._mediaStream) {
      for (const track of this._mediaStream.getAudioTracks()) {
        track.onended = () => {
          if (!this._stopped) {
            this._emitter.emit('unhealthy', { reason: 'track_ended' });
          }
        };
      }
    }
  }

  async stop() {
    this._stopped = true;
    if (this._audioContext) {
      this._audioContext.onstatechange = null;
    }
    if (this._mediaStream) {
      for (const track of this._mediaStream.getAudioTracks()) {
        track.onended = null;
      }
    }
    await super.stop();
    this._pendingChunks = 0;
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
        return false;
      }
      this._debug('VAD result', { confidence: Number(confidence.toFixed(3)) });
      return confidence > this.vadThreshold;
    } catch (err) {
      this.resetVadState();
      this._emitter.emit('error', err);
      return false;
    }
  }

  async _processChunk(chunk, opts = {}) {
    if (this._stopped) return;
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
