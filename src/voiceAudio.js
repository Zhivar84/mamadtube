// Browser-native microphone noise suppression and real-time level metering.
// Zero external WASM downloads; works cleanly on self-hosted LiveKit SFU.

function buildConstraints(mode) {
  const supported = navigator.mediaDevices?.getSupportedConstraints?.() || {};
  if (mode === "off") {
    return {
      echoCancellation: true,
      noiseSuppression: false,
      autoGainControl: false,
    };
  }
  return {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    ...(supported.voiceIsolation ? { voiceIsolation: true } : {}),
  };
}

function calcRms(buffer) {
  let sum = 0;
  for (let i = 0; i < buffer.length; i++) {
    const v = (buffer[i] - 128) / 128;
    sum += v * v;
  }
  return Math.sqrt(sum / buffer.length);
}

function calcBands(freqData, count = 5) {
  const bands = [];
  const step = Math.max(1, Math.floor((freqData.length * 0.65) / count));
  for (let i = 0; i < count; i++) {
    let max = 0;
    const start = i * step + 1;
    const end = Math.min(freqData.length, start + step);
    for (let j = start; j < end; j++) {
      if (freqData[j] > max) max = freqData[j];
    }
    bands.push(Math.min(1, max / 190));
  }
  return bands;
}

export async function createMicProcessor(mode = "strong") {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: buildConstraints(mode),
    video: false,
  });
  const rawTrack = stream.getAudioTracks()[0];
  let stopped = false;

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) {
    return {
      track: rawTrack,
      getBands: () => [0, 0, 0, 0, 0],
      stop: () => {
        if (!stopped) {
          stopped = true;
          stream.getTracks().forEach((t) => t.stop());
        }
      },
    };
  }

  const ctx = new AudioCtx();
  await ctx.resume().catch(() => {});
  const source = ctx.createMediaStreamSource(new MediaStream([rawTrack]));

  const analyser = ctx.createAnalyser();
  analyser.fftSize = 256;
  analyser.smoothingTimeConstant = 0.65;
  const timeData = new Uint8Array(analyser.fftSize);
  const freqData = new Uint8Array(analyser.frequencyBinCount);

  let outputTrack = rawTrack;
  let gateTimer = null;

  if (mode === "strong") {
    // High-pass removes AC/fan rumble & desk bumps; low-pass cuts hiss & key clicks.
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 105;
    hp.Q.value = 0.707;

    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 8200;
    lp.Q.value = 0.707;

    const gate = ctx.createGain();
    gate.gain.value = 1;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -24;
    comp.knee.value = 18;
    comp.ratio.value = 4;
    comp.attack.value = 0.005;
    comp.release.value = 0.14;

    const preAnalyser = ctx.createAnalyser();
    preAnalyser.fftSize = 256;
    const preTime = new Uint8Array(preAnalyser.fftSize);

    const dest = ctx.createMediaStreamDestination();
    source.connect(hp);
    hp.connect(lp);
    lp.connect(preAnalyser);
    preAnalyser.connect(gate);
    gate.connect(comp);
    comp.connect(analyser);
    comp.connect(dest);
    outputTrack = dest.stream.getAudioTracks()[0];

    // Adaptive RMS noise gate with fast attack and 240ms hold to avoid clipping words.
    let floor = 0.008;
    let holdUntil = 0;
    gateTimer = setInterval(() => {
      if (stopped || ctx.state !== "running") return;
      preAnalyser.getByteTimeDomainData(preTime);
      const rms = calcRms(preTime);
      if (rms < floor * 1.6) {
        floor = floor * 0.94 + rms * 0.06;
        floor = Math.min(0.035, Math.max(0.004, floor));
      }
      const threshold = Math.max(0.014, floor * 2.4);
      const now = performance.now();
      if (rms >= threshold) holdUntil = now + 240;
      const open = now < holdUntil;
      const target = open ? 1 : 0.05;
      gate.gain.setTargetAtTime(target, ctx.currentTime, open ? 0.01 : 0.09);
    }, 25);
  } else {
    source.connect(analyser);
  }

  return {
    track: outputTrack,
    getBands() {
      if (stopped) return [0, 0, 0, 0, 0];
      analyser.getByteTimeDomainData(timeData);
      analyser.getByteFrequencyData(freqData);
      const rms = calcRms(timeData);
      const boost = Math.min(1, rms * 5.2);
      return calcBands(freqData, 5).map((b) => Math.max(boost * 0.65, b));
    },
    stop() {
      if (stopped) return;
      stopped = true;
      if (gateTimer) clearInterval(gateTimer);
      try {
        source.disconnect();
      } catch {}
      stream.getTracks().forEach((t) => t.stop());
      if (outputTrack !== rawTrack) outputTrack.stop();
      ctx.close().catch(() => {});
    },
  };
}

export function createTrackMeter(mediaStreamTrack) {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx || !mediaStreamTrack) {
    return {
      getBands: () => [0, 0, 0, 0, 0],
      stop: () => {},
    };
  }
  let stopped = false;
  const ctx = new AudioCtx();
  ctx.resume().catch(() => {});
  const source = ctx.createMediaStreamSource(
    new MediaStream([mediaStreamTrack]),
  );
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 256;
  analyser.smoothingTimeConstant = 0.65;
  source.connect(analyser);
  const timeData = new Uint8Array(analyser.fftSize);
  const freqData = new Uint8Array(analyser.frequencyBinCount);
  return {
    getBands() {
      if (stopped) return [0, 0, 0, 0, 0];
      if (ctx.state === "suspended") ctx.resume().catch(() => {});
      analyser.getByteTimeDomainData(timeData);
      analyser.getByteFrequencyData(freqData);
      const rms = calcRms(timeData);
      const boost = Math.min(1, rms * 5.2);
      return calcBands(freqData, 5).map((b) => Math.max(boost * 0.65, b));
    },
    stop() {
      if (stopped) return;
      stopped = true;
      try {
        source.disconnect();
      } catch {}
      ctx.close().catch(() => {});
    },
  };
}
