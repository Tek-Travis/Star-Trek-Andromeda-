/**
 * Standalone Web Audio alien voice effect chain.
 *
 * Completely independent of Kokoro so pre-recorded or external AudioBuffers
 * can be routed through the exact same character DSP pipeline later.
 *
 * Signal order per voice profile:
 *   1. RMS loudness normalization (buffered)
 *   2. Primary buffer playback at playbackRate = scale
 *   3. Dual delay-line pitch shifter (pitch semitones; skipped if |pitch| < 0.05)
 *   4. Ring modulation (ringHz, ringMix)
 *   5. BiquadFilter (filt, fFreq, fQ; skipped if "none")
 *   6. WaveShaper distortion with 4x oversampling (dist; skipped if 0)
 *   7. Warble tremolo (tremHz, tremDepth)
 *   8. Parallel second voice at scale * 2^(layerCents/1200) at level layerMix
 *      through identical filter, summed before chorus
 *   9. Chorus (chorusHz, chorusMs, chorusMix)
 *  10. Echo (echoTime, echoFb, echoMix)
 *  11. Convolution Reverb (revSec, revMix)
 *  12. Loudness-balanced DynamicsCompressor + output gain * masterVolume
 */

const clamp = (value, lo, hi, fallback = lo) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fallback;
};

const impulseCache = new Map();
const distortionCurveCache = new Map();
const pitchControlCache = new Map();

function normalizeMonoAudioBuffer(audioCtx, sourceBuffer, targetRms = 0.145) {
  const channels = sourceBuffer.numberOfChannels || 1;
  const length = sourceBuffer.length;
  const sampleRate = sourceBuffer.sampleRate;
  const outBuffer = audioCtx.createBuffer(channels, length, sampleRate);

  let sumSq = 0;
  let peak = 0;
  const srcData = sourceBuffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    const raw = srcData[i];
    const s = Number.isFinite(raw) ? raw : 0;
    sumSq += s * s;
    const abs = Math.abs(s);
    if (abs > peak) peak = abs;
  }

  const rms = length > 0 ? Math.sqrt(sumSq / length) : 0;
  let normGain = rms > 0.002 ? targetRms / rms : 1.0;
  if (!Number.isFinite(normGain)) normGain = 1.0;
  normGain = Math.max(0.45, Math.min(2.4, normGain));
  if (peak > 0 && peak * normGain > 0.88) {
    normGain = 0.88 / peak;
  }

  for (let ch = 0; ch < channels; ch += 1) {
    const input = sourceBuffer.getChannelData(ch);
    const output = outBuffer.getChannelData(ch);
    for (let i = 0; i < length; i += 1) {
      const raw = input[i];
      output[i] = (Number.isFinite(raw) ? raw : 0) * normGain;
    }
  }
  return { buffer: outBuffer, inputPeak: peak, inputRms: rms, normGain };
}

function getDistortionCurve(dist) {
  const key = dist.toFixed(4);
  if (distortionCurveCache.has(key)) return distortionCurveCache.get(key);

  const samples = 2048;
  const curve = new Float32Array(samples);
  const drive = dist <= 1 ? 1 + dist * 28 : 1 + Math.min(dist, 40);
  const denom = Math.tanh(drive) || 1;
  for (let i = 0; i < samples; i += 1) {
    const x = (i * 2) / (samples - 1) - 1;
    curve[i] = Math.tanh(drive * x) / denom;
  }
  distortionCurveCache.set(key, curve);
  return curve;
}

function getImpulseResponse(audioCtx, revSec) {
  const safeSec = clamp(revSec, 0.05, 6.0, 0.5);
  const key = `${audioCtx.sampleRate}:${safeSec.toFixed(3)}`;
  if (impulseCache.has(key)) return impulseCache.get(key);

  const length = Math.max(1, Math.round(audioCtx.sampleRate * safeSec));
  const buffer = audioCtx.createBuffer(2, length, audioCtx.sampleRate);
  for (let ch = 0; ch < 2; ch += 1) {
    const data = buffer.getChannelData(ch);
    let state = (ch + 1) * 0x9e3779b1;
    for (let i = 0; i < length; i += 1) {
      state = (state * 1664525 + 1013904223) >>> 0;
      const white = (state / 0xffffffff) * 2 - 1;
      const env = Math.exp((-5.2 * i) / length);
      data[i] = white * env;
    }
  }
  impulseCache.set(key, buffer);
  return buffer;
}

/**
 * Generates sample-accurate sawtooth delay ramps and 50%-overlap raised-cosine
 * crossfade window buffers (~0.10 s cycle, ~0.05 s crossfade) for the dual
 * delay-line pitch shifter.
 */
function getPitchControlBuffers(audioCtx, semitones) {
  const ratio = Math.pow(2, semitones / 12);
  const key = `${audioCtx.sampleRate}:${semitones.toFixed(3)}`;
  if (pitchControlCache.has(key)) return pitchControlCache.get(key);

  const cycleSec = 0.10;
  const length = Math.max(64, Math.round(audioCtx.sampleRate * cycleSec));
  const delta = (1 - ratio) * cycleSec;
  const minDelay = 0.008;
  const startDelay = delta < 0 ? minDelay - delta : minDelay;
  const maxDelay = Math.max(0.25, Math.abs(delta) + minDelay + 0.04);

  const delayBufA = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
  const delayBufB = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
  const gainBufA = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
  const gainBufB = audioCtx.createBuffer(1, length, audioCtx.sampleRate);

  const dA = delayBufA.getChannelData(0);
  const dB = delayBufB.getChannelData(0);
  const gA = gainBufA.getChannelData(0);
  const gB = gainBufB.getChannelData(0);

  for (let i = 0; i < length; i += 1) {
    const pA = i / length;
    const pB = (pA + 0.5) % 1;
    dA[i] = startDelay + delta * pA;
    dB[i] = startDelay + delta * pB;
    gA[i] = 0.5 * (1 - Math.cos(2 * Math.PI * pA));
    gB[i] = 0.5 * (1 - Math.cos(2 * Math.PI * pB));
  }

  const entry = { delayBufA, delayBufB, gainBufA, gainBufB, maxDelay };
  pitchControlCache.set(key, entry);
  return entry;
}

function createOptionalFilter(audioCtx, profile) {
  const filtType = String(profile?.filt || 'none').toLowerCase();
  if (!['lowpass', 'highpass', 'bandpass'].includes(filtType)) {
    return null;
  }
  const filter = audioCtx.createBiquadFilter();
  filter.type = filtType;
  filter.frequency.value = clamp(profile?.fFreq, 20, Math.min(20000, audioCtx.sampleRate * 0.48), 2000);
  filter.Q.value = clamp(profile?.fQ, 0.0001, 30, 1);
  return filter;
}

/**
 * Plays any decoded AudioBuffer through a race's Web Audio effect chain.
 * @param {AudioContext} audioCtx
 * @param {AudioBuffer} rawAudioBuffer
 * @param {object} profile
 * @param {{ masterVolume?: number, onEnded?: () => void }} [options]
 */
export function playBufferWithAlienEffects(audioCtx, rawAudioBuffer, profile = {}, options = {}) {
  const { masterVolume = 0.85, effectStage = 'full', onEnded } = options;
  const stage = ['bypass', 'pitch', 'filter', 'chorus', 'full'].includes(effectStage)
    ? effectStage
    : 'full';
  const startTime = audioCtx.currentTime + 0.015;
  const normInfo = normalizeMonoAudioBuffer(audioCtx, rawAudioBuffer);
  const normalizedBuffer = normInfo.buffer;

  const scale = stage === 'bypass' ? 1.0 : clamp(profile.scale, 0.25, 3.0, 1.0);
  const pitch = ['pitch', 'filter', 'chorus', 'full'].includes(stage) ? clamp(profile.pitch, -24, 24, 0) : 0;
  const ringHz = ['filter', 'chorus', 'full'].includes(stage) ? clamp(profile.ringHz, 0, 8000, 0) : 0;
  const ringMix = ['filter', 'chorus', 'full'].includes(stage) ? clamp(profile.ringMix, 0, 1, 0) : 0;
  const dist = ['filter', 'chorus', 'full'].includes(stage) ? clamp(profile.dist, 0, 100, 0) : 0;
  const tremHz = ['filter', 'chorus', 'full'].includes(stage) ? clamp(profile.tremHz, 0, 60, 0) : 0;
  const tremDepth = ['filter', 'chorus', 'full'].includes(stage) ? clamp(profile.tremDepth, 0, 1, 0) : 0;
  const layerCents = ['chorus', 'full'].includes(stage) ? clamp(profile.layerCents, -3600, 3600, 0) : 0;
  const layerMix = ['chorus', 'full'].includes(stage) ? clamp(profile.layerMix, 0, 1.5, 0) : 0;
  const chorusMix = ['chorus', 'full'].includes(stage) ? clamp(profile.chorusMix, 0, 1.5, 0) : 0;
  const chorusHz = clamp(profile.chorusHz, 0.05, 20, 0.8);
  const chorusMs = ['chorus', 'full'].includes(stage) ? clamp(profile.chorusMs, 0, 40, 0) : 0;
  const echoTime = stage === 'full' ? clamp(profile.echoTime, 0, 2.0, 0.18) : 0;
  const echoFb = stage === 'full' ? clamp(profile.echoFb, 0, 0.9, 0) : 0;
  const echoMix = stage === 'full' ? clamp(profile.echoMix, 0, 1.5, 0) : 0;
  const revSec = stage === 'full' ? clamp(profile.revSec, 0, 6.0, 0) : 0;
  const revMix = stage === 'full' ? clamp(profile.revMix, 0, 1.5, 0) : 0;
  const profileGain = stage === 'bypass' ? 1.0 : clamp(profile.gain, 0, 2.5, 1.0);
  const safeMasterVolume = clamp(masterVolume, 0, 1, 0.85);
  const finalOutputGain = profileGain * safeMasterVolume;

  console.log('[voice] [dsp] Playing buffer:', {
    effectStage: stage,
    audioContextState: audioCtx.state,
    sampleRate: rawAudioBuffer.sampleRate,
    inputSamples: rawAudioBuffer.length,
    inputPeak: Number(normInfo.inputPeak.toFixed(4)),
    normGain: Number(normInfo.normGain.toFixed(3)),
    scale,
    pitch,
    filt: stage === 'bypass' || stage === 'pitch' ? 'none' : (profile?.filt || 'none'),
    profileGain,
    masterVolume: safeMasterVolume,
    finalOutputGain: Number(finalOutputGain.toFixed(3))
  });
  if (!Number.isFinite(finalOutputGain)) {
    console.error('[voice] [dsp] INVALID finalOutputGain (NaN/Infinity)!', { profileGain, masterVolume });
  }

  const stoppables = [];
  const allNodes = [];
  const track = node => {
    allNodes.push(node);
    return node;
  };
  const trackSource = src => {
    stoppables.push(src);
    allNodes.push(src);
    return src;
  };

  // 1. Primary voice source at playbackRate = scale
  const primarySource = trackSource(audioCtx.createBufferSource());
  primarySource.buffer = stage === 'bypass' ? rawAudioBuffer : normalizedBuffer;
  primarySource.playbackRate.value = scale;

  let cursor = primarySource;

  // 2. Dual delay-line pitch shifter (skipped if |pitch| < 0.05)
  if (Math.abs(pitch) >= 0.05) {
    const ctrl = getPitchControlBuffers(audioCtx, pitch);
    const delayA = track(audioCtx.createDelay(ctrl.maxDelay));
    const delayB = track(audioCtx.createDelay(ctrl.maxDelay));
    delayA.delayTime.value = 0;
    delayB.delayTime.value = 0;

    const gainA = track(audioCtx.createGain());
    const gainB = track(audioCtx.createGain());
    gainA.gain.value = 0;
    gainB.gain.value = 0;

    const modDelayA = trackSource(audioCtx.createBufferSource());
    modDelayA.buffer = ctrl.delayBufA;
    modDelayA.loop = true;
    modDelayA.connect(delayA.delayTime);

    const modDelayB = trackSource(audioCtx.createBufferSource());
    modDelayB.buffer = ctrl.delayBufB;
    modDelayB.loop = true;
    modDelayB.connect(delayB.delayTime);

    const modGainA = trackSource(audioCtx.createBufferSource());
    modGainA.buffer = ctrl.gainBufA;
    modGainA.loop = true;
    modGainA.connect(gainA.gain);

    const modGainB = trackSource(audioCtx.createBufferSource());
    modGainB.buffer = ctrl.gainBufB;
    modGainB.loop = true;
    modGainB.connect(gainB.gain);

    const pitchSum = track(audioCtx.createGain());
    pitchSum.gain.value = 1;

    cursor.connect(delayA);
    cursor.connect(delayB);
    delayA.connect(gainA);
    delayB.connect(gainB);
    gainA.connect(pitchSum);
    gainB.connect(pitchSum);
    cursor = pitchSum;
  }

  // 3. Ring modulation (sine at ringHz blended by ringMix)
  if (ringHz > 0 && ringMix > 0) {
    const ringSum = track(audioCtx.createGain());
    const ringDry = track(audioCtx.createGain());
    ringDry.gain.value = 1 - ringMix;

    const ringWet = track(audioCtx.createGain());
    ringWet.gain.value = 0;

    const ringOsc = trackSource(audioCtx.createOscillator());
    ringOsc.type = 'sine';
    ringOsc.frequency.value = ringHz;

    const ringDepth = track(audioCtx.createGain());
    ringDepth.gain.value = ringMix * 1.15;
    ringOsc.connect(ringDepth);
    ringDepth.connect(ringWet.gain);

    cursor.connect(ringDry);
    cursor.connect(ringWet);
    ringDry.connect(ringSum);
    ringWet.connect(ringSum);
    cursor = ringSum;
  }

  // 4. Primary BiquadFilter (skipped in bypass/pitch or if "none")
  const primaryFilter = (stage === 'bypass' || stage === 'pitch') ? null : createOptionalFilter(audioCtx, profile);
  if (primaryFilter) {
    track(primaryFilter);
    cursor.connect(primaryFilter);
    cursor = primaryFilter;

    if (primaryFilter.type === 'bandpass') {
      const bpMakeup = track(audioCtx.createGain());
      bpMakeup.gain.value = 1.32;
      cursor.connect(bpMakeup);
      cursor = bpMakeup;
    }
  }

  // 5. Distortion WaveShaper with oversampling (skipped if 0)
  if (dist > 0) {
    const shaper = track(audioCtx.createWaveShaper());
    shaper.curve = getDistortionCurve(dist);
    shaper.oversample = '4x';
    cursor.connect(shaper);
    cursor = shaper;
  }

  // 6. Warble tremolo (sine LFO at tremHz, depth tremDepth)
  if (tremHz > 0 && tremDepth > 0) {
    const tremGain = track(audioCtx.createGain());
    const halfDepth = tremDepth * 0.5;
    tremGain.gain.value = 1 - halfDepth;

    const tremOsc = trackSource(audioCtx.createOscillator());
    tremOsc.type = 'sine';
    tremOsc.frequency.value = tremHz;

    const tremDepthGain = track(audioCtx.createGain());
    tremDepthGain.gain.value = halfDepth;
    tremOsc.connect(tremDepthGain);
    tremDepthGain.connect(tremGain.gain);

    cursor.connect(tremGain);
    cursor = tremGain;
  }

  // 7. Pre-chorus mix bus + optional second voice layer through identical filter
  const preChorusBus = track(audioCtx.createGain());
  cursor.connect(preChorusBus);

  if (layerMix > 0) {
    const layerSource = trackSource(audioCtx.createBufferSource());
    layerSource.buffer = normalizedBuffer;
    layerSource.playbackRate.value = clamp(scale * Math.pow(2, layerCents / 1200), 0.2, 4.0, scale);

    const layerGain = track(audioCtx.createGain());
    layerGain.gain.value = layerMix;

    const layerFilter = createOptionalFilter(audioCtx, profile);
    if (layerFilter) {
      track(layerFilter);
      layerSource.connect(layerFilter);
      layerFilter.connect(layerGain);
    } else {
      layerSource.connect(layerGain);
    }
    layerGain.connect(preChorusBus);
  }

  cursor = preChorusBus;

  // 8. Chorus (modulated short delay at chorusHz, depth chorusMs, wet chorusMix)
  if (chorusMix > 0 && chorusMs > 0) {
    const chorusSum = track(audioCtx.createGain());
    const chorusDry = track(audioCtx.createGain());
    chorusDry.gain.value = 1;

    const depthSec = clamp(chorusMs, 0.1, 35, 4) * 0.0005;
    const baseDelaySec = 0.012 + depthSec;
    const chorusDelay = track(audioCtx.createDelay(0.15));
    chorusDelay.delayTime.value = baseDelaySec;

    const chorusLfo = trackSource(audioCtx.createOscillator());
    chorusLfo.type = 'sine';
    chorusLfo.frequency.value = chorusHz;

    const chorusDepth = track(audioCtx.createGain());
    chorusDepth.gain.value = depthSec;
    chorusLfo.connect(chorusDepth);
    chorusDepth.connect(chorusDelay.delayTime);

    const chorusWet = track(audioCtx.createGain());
    chorusWet.gain.value = chorusMix;

    cursor.connect(chorusDry);
    cursor.connect(chorusDelay);
    chorusDelay.connect(chorusWet);
    chorusDry.connect(chorusSum);
    chorusWet.connect(chorusSum);
    cursor = chorusSum;
  }

  // 9. Echo (delay of echoTime seconds with feedback echoFb, wet echoMix)
  if (echoMix > 0 && echoTime > 0) {
    const echoSum = track(audioCtx.createGain());
    const isShortDouble = echoTime <= 0.045 && echoMix >= 0.75;
    const echoDry = track(audioCtx.createGain());
    echoDry.gain.value = isShortDouble ? 0.76 : 1.0;

    const echoDelay = track(audioCtx.createDelay(2.5));
    echoDelay.delayTime.value = echoTime;

    const feedbackGain = track(audioCtx.createGain());
    feedbackGain.gain.value = echoFb;

    const echoWet = track(audioCtx.createGain());
    echoWet.gain.value = isShortDouble ? echoMix * 0.72 : echoMix;

    cursor.connect(echoDry);
    cursor.connect(echoDelay);
    echoDelay.connect(feedbackGain);
    feedbackGain.connect(echoDelay);
    echoDelay.connect(echoWet);
    echoDry.connect(echoSum);
    echoWet.connect(echoSum);
    cursor = echoSum;
  }

  // 10. Convolution Reverb (generated noise impulse response revSec, wet revMix)
  if (revMix > 0 && revSec > 0) {
    const revSum = track(audioCtx.createGain());
    const revDry = track(audioCtx.createGain());
    revDry.gain.value = 1.0;

    const convolver = track(audioCtx.createConvolver());
    convolver.normalize = true;
    convolver.buffer = getImpulseResponse(audioCtx, revSec);

    const revWet = track(audioCtx.createGain());
    revWet.gain.value = revMix;

    cursor.connect(revDry);
    cursor.connect(convolver);
    convolver.connect(revWet);
    revDry.connect(revSum);
    revWet.connect(revSum);
    cursor = revSum;
  }

  // 11. Anti-clipping Compressor + Profile Output Gain * Master Volume (bypass skips compressor)
  const initialOutputGain = Number.isFinite(finalOutputGain) ? finalOutputGain : 0.85;
  const outputGain = track(audioCtx.createGain());
  outputGain.gain.value = initialOutputGain;
  outputGain.gain.setValueAtTime(initialOutputGain, startTime);

  if (stage === 'bypass') {
    cursor.connect(outputGain);
  } else {
    const compressor = track(audioCtx.createDynamicsCompressor());
    compressor.threshold.value = -14;
    compressor.knee.value = 12;
    compressor.ratio.value = 6;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.16;
    cursor.connect(compressor);
    compressor.connect(outputGain);
  }
  outputGain.connect(audioCtx.destination);

  let stopped = false;
  let cleanupTimer = null;
  let watchdogTimer = null;

  const cleanupNodes = () => {
    if (cleanupTimer) {
      clearTimeout(cleanupTimer);
      cleanupTimer = null;
    }
    if (watchdogTimer) {
      clearTimeout(watchdogTimer);
      watchdogTimer = null;
    }
    for (const node of stoppables) {
      try { node.stop(); } catch { /* Already stopped */ }
    }
    for (const node of allNodes) {
      try { node.disconnect(); } catch { /* Already disconnected */ }
    }
  };

  const finishPlayback = () => {
    if (stopped) return;
    stopped = true;
    console.log(`[voice] [dsp] Playback ended cleanly (stage=${stage}).`);
    if (watchdogTimer) {
      clearTimeout(watchdogTimer);
      watchdogTimer = null;
    }
    if (typeof onEnded === 'function') {
      try { onEnded(); } catch (err) { console.error('[voice] [dsp] onEnded callback error:', err); }
    }
    const tailMs = Math.min(2200, Math.round(((revMix > 0 ? revSec * 0.65 : 0) + (echoMix > 0 ? echoTime * 1.8 : 0) + 0.15) * 1000));
    cleanupTimer = setTimeout(cleanupNodes, tailMs);
  };

  primarySource.addEventListener('ended', finishPlayback, { once: true });

  for (const node of stoppables) {
    node.start(startTime);
  }

  const expectedDuration = normalizedBuffer.duration / scale;
  watchdogTimer = setTimeout(() => {
    if (!stopped && audioCtx.state === 'running' && audioCtx.currentTime >= startTime + expectedDuration + 0.35) {
      console.warn('[voice] [dsp] Watchdog triggered finishPlayback.');
      finishPlayback();
    }
  }, Math.max(1500, Math.round((expectedDuration + 1.5) * 1000)));

  return {
    durationSeconds: expectedDuration,
    finalOutputGain: initialOutputGain,
    normGain: normInfo.normGain,
    setVolume(nextMasterVolume) {
      if (stopped) return;
      const v = profileGain * clamp(nextMasterVolume, 0, 1, 0.85);
      outputGain.gain.setTargetAtTime(v, audioCtx.currentTime, 0.02);
    },
    stop() {
      if (stopped) return;
      stopped = true;
      if (watchdogTimer) {
        clearTimeout(watchdogTimer);
        watchdogTimer = null;
      }
      try {
        const now = audioCtx.currentTime;
        outputGain.gain.cancelScheduledValues(now);
        outputGain.gain.setValueAtTime(outputGain.gain.value, now);
        outputGain.gain.linearRampToValueAtTime(0, now + 0.018);
      } catch (err) {
        console.warn('[voice] [dsp] Fade-out scheduling error:', err);
      }
      setTimeout(cleanupNodes, 25);
    }
  };
}
