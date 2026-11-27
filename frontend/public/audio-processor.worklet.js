/**
 * Mentalint AudioWorkletProcessor: downsamples native browser microphone input
 * (typically 44.1 kHz or 48 kHz) to 16 kHz mono 16-bit signed linear PCM
 * (~100 ms chunks = 1600 samples) for Gemini Live BidiGenerateContent streaming.
 */

const TARGET_SAMPLE_RATE = 16000;
const CHUNK_SAMPLES = 1600;

class PcmDownsamplerProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._muted = false;
    this._buffer = new Int16Array(CHUNK_SAMPLES);
    this._bufferIndex = 0;
    this._resampleOffset = 0;

    this.port.onmessage = (event) => {
      const data = event.data;
      if (data && data.type === "setMuted") {
        this._muted = Boolean(data.muted);
        if (this._muted) {
          this._bufferIndex = 0;
        }
      }
    };
  }

  process(inputs) {
    if (this._muted) {
      return true;
    }
    const input = inputs[0];
    if (!input || input.length === 0) {
      return true;
    }

    const channelData = input[0];
    if (!channelData || channelData.length === 0) {
      return true;
    }

    const ratio = sampleRate / TARGET_SAMPLE_RATE;
    let pos = this._resampleOffset;

    while (pos < channelData.length) {
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const s0 = channelData[idx] ?? 0;
      const s1 = idx + 1 < channelData.length ? channelData[idx + 1] : s0;
      const sample = s0 + (s1 - s0) * frac;
      const clamped = Math.max(-1, Math.min(1, sample));
      this._buffer[this._bufferIndex] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
      this._bufferIndex += 1;

      if (this._bufferIndex >= CHUNK_SAMPLES) {
        const out = this._buffer;
        this.port.postMessage(out.buffer, [out.buffer]);
        this._buffer = new Int16Array(CHUNK_SAMPLES);
        this._bufferIndex = 0;
      }

      pos += ratio;
    }

    this._resampleOffset = pos - channelData.length;
    return true;
  }
}

registerProcessor("pcm-downsampler-processor", PcmDownsamplerProcessor);
