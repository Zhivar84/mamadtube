// Encoded VP8/Opus only. Keep the keyframe immediately before the cutoff.
export async function rollingReplay(video, audios, fail) {
  const {
    EncodedPacket,
    EncodedVideoPacketSource,
    EncodedAudioPacketSource,
    Output,
    WebMOutputFormat,
    BufferTarget,
  } = await import("mediabunny");
  const tracks = [],
    ctx = new AudioContext({ sampleRate: 48000 });
  let stopped = false,
    origin = performance.now(),
    bytes = 0;
  function stop() {
    if (stopped) return;
    stopped = true;
    for (const t of tracks) {
      t.reader.cancel().catch(() => {});
      if (t.encoder.state !== "closed") t.encoder.close();
      t.packets.length = 0;
    }
    ctx.close().catch(() => {});
  }
  function error(e) {
    if (!stopped) {
      stop();
      fail(e.message);
    }
  }
  function record(track, isVideo) {
    const t = {
      packets: [],
      reader: new MediaStreamTrackProcessor({ track }).readable.getReader(),
    };
    let base,
      prevKey = -Infinity,
      configured = false;
    const Encoder = isVideo ? VideoEncoder : AudioEncoder;
    t.encoder = new Encoder({
      error,
      output(chunk, meta) {
        if (stopped) return;
        if (meta?.decoderConfig) t.meta = meta;
        const packet = EncodedPacket.fromEncodedChunk(chunk);
        t.packets.push(packet);
        bytes += chunk.byteLength;
        while (
          t.packets.length > 1 &&
          t.packets[1].timestamp < packet.timestamp - 302
        )
          bytes -= t.packets.shift().data.byteLength;
        if (bytes > 240 * 1024 * 1024) error(new Error("Replay buffer full"));
      },
    });
    tracks.push(t);
    async function pump() {
      while (!stopped) {
        const { value: f, done } = await t.reader.read();
        if (done) return;
        try {
          base ??= f.timestamp - (performance.now() - origin) * 1000;
          if (!configured) {
            t.encoder.configure(
              isVideo
                ? {
                    codec: "vp8",
                    width: f.displayWidth,
                    height: f.displayHeight,
                    bitrate: 4000000,
                    latencyMode: "realtime",
                    framerate: 30,
                  }
                : {
                    codec: "opus",
                    numberOfChannels: f.numberOfChannels,
                    sampleRate: f.sampleRate,
                    bitrate: 96000,
                  },
            );
            configured = true;
          }
          if (t.encoder.encodeQueueSize > 8) continue;
          if (isVideo) {
            const timestamp = Math.round(f.timestamp - base);
            if (timestamp - t.last < 32000) continue;
            t.last = timestamp;
            const frame = new VideoFrame(f, { timestamp });
            const keyFrame = timestamp - prevKey >= 1000000;
            if (keyFrame) prevKey = timestamp;
            try {
              t.encoder.encode(frame, { keyFrame });
            } finally {
              frame.close();
            }
          } else {
            t.offset = base / 1e6;
            t.encoder.encode(f);
          }
        } finally {
          f.close();
        }
      }
    }
    pump().catch(error);
  }
  try {
    await ctx.resume();
    record(video, true);
    const mix = ctx.createMediaStreamDestination();
    let nodes = [];
    function setAudio(sources) {
      nodes.forEach((node) => node.disconnect());
      nodes = sources.map((track) => {
        const node = ctx.createMediaStreamSource(new MediaStream([track]));
        node.connect(mix);
        return node;
      });
    }
    setAudio(audios);
    record(mix.stream.getAudioTracks()[0], false);
    return {
      stop,
      setAudio,
      async save(seconds) {
        const v = tracks[0].packets;
        if (!v.length) throw Error("No frames");
        const cutoff = v.at(-1).timestamp - seconds;
        const start = (
          v.findLast((p) => p.type === "key" && p.timestamp <= cutoff) ||
          v.find((p) => p.type === "key")
        ).timestamp;
        const output = new Output({
          format: new WebMOutputFormat(),
          target: new BufferTarget(),
        });
        const vs = new EncodedVideoPacketSource("vp8"),
          as = new EncodedAudioPacketSource("opus");
        output.addVideoTrack(vs);
        const packets = tracks
          .flatMap((t, i) =>
            t.packets.map((p) => ({
              p,
              i,
              time: p.timestamp - (t.offset || 0) - start,
            })),
          )
          .filter((x) => x.time >= 0)
          .sort((a, b) => a.time - b.time);
        if (packets.some((x) => x.i)) output.addAudioTrack(as);
        await output.start();
        const first = [true, true];
        for (const { p, i, time } of packets) {
          await (i ? as : vs).add(
            p.clone({ timestamp: time }),
            first[i] ? tracks[i].meta : undefined,
          );
          first[i] = false;
        }
        await output.finalize();
        const link = document.createElement("a");
        link.href = URL.createObjectURL(
          new Blob([output.target.buffer], { type: "video/webm" }),
        );
        link.download = "MamadTube-" + Date.now() + ".webm";
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      },
    };
  } catch (e) {
    stop();
    throw e;
  }
}
