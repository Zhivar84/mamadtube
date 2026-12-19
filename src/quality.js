import { LocalAudioTrack, Track, VideoPreset } from "livekit-client";
export const profiles = {
  "360p30": [640, 360, 30, 800],
  "480p30": [852, 480, 30, 1400],
  "720p30": [1280, 720, 30, 3000],
  "720p60": [1280, 720, 60, 5000],
  "1080p30": [1920, 1080, 30, 6000],
  "1080p60": [1920, 1080, 60, 9000],
  "1440p30": [2560, 1440, 30, 12000],
  "1440p60": [2560, 1440, 60, 18000],
};
export async function captureVideo(screen, quality) {
  const [width, height, fps] = profiles[quality] || profiles["1080p30"];
  const auto = quality === "Auto";
  const limit = (x) => (auto || screen ? { ideal: x, max: x } : { exact: x });
  const media = await navigator.mediaDevices[
    screen ? "getDisplayMedia" : "getUserMedia"
  ]({
    video: {
      width: limit(width),
      height: limit(height),
      frameRate: limit(fps),
    },
    audio: screen,
  });
  const video = media.getVideoTracks()[0];
  try {
    const s = video.getSettings();
    if (
      !auto &&
      (s.width !== width ||
        s.height !== height ||
        Math.abs(s.frameRate - fps) > 0.1 ||
        !s.frameRate)
    )
      throw Error(
        "Source: " +
          s.width +
          "×" +
          s.height +
          " / " +
          s.frameRate +
          " fps ≠ " +
          quality,
      );
    return media;
  } catch (e) {
    media.getTracks().forEach((t) => t.stop());
    throw e;
  }
}
export async function publishVideo(
  room,
  screen,
  quality,
  prepared,
  gameMuted = false,
) {
  const media = prepared || (await captureVideo(screen, quality));
  const me = room.localParticipant;
  const video = media.getVideoTracks()[0];
  const [, height, fps, kbps] = profiles[quality] || profiles["1080p30"];
  const auto = quality === "Auto";
  try {
    if (room.state !== "connected" || video.readyState === "ended")
      throw Error("Disconnected");
    const encoding = { maxFramerate: fps, maxBitrate: kbps * 1000 };
    const layers = [new VideoPreset(320, 180, 200000, 15)];
    if (height >= 720) layers.push(new VideoPreset(640, 360, 700000, 30));
    const published = await me.publishTrack(video, {
      source: screen ? Track.Source.ScreenShare : Track.Source.Camera,
      videoCodec: "vp8",
      simulcast: true,
      videoEncoding: encoding,
      screenShareEncoding: encoding,
      videoSimulcastLayers: layers,
      screenShareSimulcastLayers: layers,
      degradationPreference: auto ? "balanced" : "maintain-resolution",
    });
    published.track.mtQuality = quality;
    const sound = media.getAudioTracks()[0];
    if (sound) {
      // Apply the previous choice before the first packet of a replacement share.
      const game = new LocalAudioTrack(sound, undefined, true);
      game.source = Track.Source.ScreenShareAudio;
      if (gameMuted) await game.mute();
      await me.publishTrack(game, { source: Track.Source.ScreenShareAudio });
      video.addEventListener(
        "ended",
        () => {
          me.unpublishTrack(video).catch(() => {});
          me.unpublishTrack(game).catch(() => {});
          sound.stop();
        },
        { once: true },
      );
    }
  } catch (e) {
    for (const track of media.getTracks()) {
      track.stop();
      await me.unpublishTrack(track).catch(() => {});
    }
    throw e;
  }
}
export async function stopVideo(me, screen) {
  for (const source of screen
    ? [Track.Source.ScreenShare, Track.Source.ScreenShareAudio]
    : [Track.Source.Camera]) {
    const track = me.getTrackPublication(source)?.track;
    if (track) await me.unpublishTrack(track, true);
  }
}
