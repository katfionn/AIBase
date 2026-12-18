/**
 * 零依赖纯前端/Node WAV 音频合成器（供 Demo 模式语音评测 TTS/ASR 真实可播音频试听）
 * 输出合法 RIFF/WAVE PCM 16-bit data:audio/wav;base64,...，无外网依赖，支持 HTML5 <audio> 播放与进度拖动。
 */

function encodeBase64Bytes(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function createDemoSpeechWavDataUrl(params: {
  seedKey: string;
  durationSec?: number;
  basePitchHz?: number;
  warmth?: number;
}): { dataUrl: string; durationSec: number; sampleRate: number } {
  const sampleRate = 8000;
  const durationSec = Math.max(1.2, Math.min(4.5, Number(params.durationSec) || 2.2));
  const numSamples = Math.floor(sampleRate * durationSec);
  const seed = hashSeed(params.seedKey);

  // 生成类似语调抑扬顿挫的多音节包络（避免刺耳纯正弦波，模拟自然语流韵律）
  const basePitch = params.basePitchHz || 165 + (seed % 75);
  const warmth = Math.max(0.2, Math.min(1, params.warmth ?? 0.65));
  const syllableRate = 3.2 + ((seed >> 4) % 18) * 0.1;

  const dataSize = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const fadeIn = Math.min(1, t / 0.08);
    const fadeOut = Math.min(1, (durationSec - t) / 0.12);
    // 音节停顿与重音调制
    const syllableEnv = Math.pow(0.5 + 0.5 * Math.sin(2 * Math.PI * syllableRate * t + (seed % 7)), 1.6);
    const pauseGate = Math.sin(2 * Math.PI * 0.85 * t + 0.4) > -0.78 ? 1 : 0.15;
    const pitchContour = basePitch * (1 + 0.09 * Math.sin(2 * Math.PI * 1.15 * t + (seed % 5)));

    const f1 = Math.sin(2 * Math.PI * pitchContour * t);
    const f2 = 0.48 * warmth * Math.sin(2 * Math.PI * pitchContour * 2.01 * t + 0.3);
    const f3 = 0.22 * warmth * Math.sin(2 * Math.PI * pitchContour * 3.03 * t + 1.1);
    const sample = (f1 + f2 + f3) * 0.24 * fadeIn * fadeOut * (0.25 + 0.75 * syllableEnv) * pauseGate;
    const clamped = Math.max(-0.95, Math.min(0.95, sample));
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }

  return {
    dataUrl: `data:audio/wav;base64,${encodeBase64Bytes(new Uint8Array(buffer))}`,
    durationSec: Number(durationSec.toFixed(2)),
    sampleRate,
  };
}
