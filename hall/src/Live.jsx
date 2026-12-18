import { t, isEnglish } from "./i18n";
import React, { useEffect, useRef, useState } from "react";
import {
  Room,
  RoomEvent,
  Track,
  VideoPresets,
  AudioPresets,
} from "livekit-client";
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  ScreenShare,
  ScreenShareOff,
  PhoneOff,
  Volume2,
} from "lucide-react";
import { api } from "./api";
import { SectionArt } from "./SectionArt";

function Media({ track, local }) {
  const element = useRef(null);
  useEffect(() => {
    const target = element.current;
    track.attach(target);
    return () => {
      track.detach(target);
    };
  }, [track]);
  return track.kind === Track.Kind.Video ? (
    <video ref={element} autoPlay playsInline muted={local} />
  ) : (
    <audio ref={element} autoPlay />
  );
}
function Participant({ person }) {
  const tracks = Array.from(person.trackPublications.values()).filter(
    (p) => p.track && !p.isMuted && (!person.isLocal || p.kind === "video"),
  );
  return (
    <section className={"person" + (person.isSpeaking ? " speaking" : "")}>
      {!tracks.some((p) => p.kind === "video") && (
        <span className="avatar">{person.name?.slice(0, 1)}</span>
      )}
      {tracks.map((p) => (
        <Media key={p.trackSid} track={p.track} local={person.isLocal} />
      ))}
      <p>
        {person.isMicrophoneEnabled ? <Mic /> : <MicOff />}
        {person.name} {person.isLocal ? t("(تو)") : ""}
      </p>
    </section>
  );
}

export default function Live({ kind, onMode, mode }) {
  const voice = kind === "voice";
  const [room, setRoom] = useState(null);
  const [people, setPeople] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const current = useRef(null);
  useEffect(
    () => () => {
      const r = current.current;
      current.current = null;
      r?.disconnect();
    },
    [],
  );
  async function act(fn) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(
        e.name === "NotAllowedError"
          ? t("دسترسی به دوربین، میکروفون یا صفحه داده نشد.")
          : e.message || t("ارتباط قطع شد."),
      );
    } finally {
      setBusy(false);
    }
  }
  async function join(choice) {
    const { url, jwt } = await api("rtc", { mode: choice });
    const r = new Room({
      adaptiveStream: true,
      dynacast: true,
      videoCaptureDefaults: { resolution: VideoPresets.h720.resolution },
      audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true },
      publishDefaults: {
        audioPreset: AudioPresets.speech,
        dtx: true,
        simulcast: true,
        videoEncoding: { maxBitrate: 1500000, maxFramerate: 25 },
        screenShareEncoding: { maxBitrate: 2000000, maxFramerate: 15 },
      },
    });
    current.current = r;
    function refresh() {
      if (current.current !== r) return;
      setPeople([r.localParticipant, ...r.remoteParticipants.values()]);
      setBlocked(!r.canPlaybackAudio);
    }
    for (const event of [
      "ParticipantConnected",
      "ParticipantDisconnected",
      "TrackSubscribed",
      "TrackUnsubscribed",
      "LocalTrackPublished",
      "LocalTrackUnpublished",
      "TrackMuted",
      "TrackUnmuted",
      "ActiveSpeakersChanged",
      "AudioPlaybackStatusChanged",
      "Reconnected",
    ]) {
      r.on(RoomEvent[event], refresh);
    }
    r.on(RoomEvent.Disconnected, () => {
      if (current.current === r) {
        current.current = null;
        setRoom(null);
        setPeople([]);
        onMode(null);
      }
    });
    try {
      await r.connect(url, jwt);
      if (current.current !== r) {
        await r.disconnect();
        return;
      }
      setRoom(r);
      onMode(choice);
      refresh();
      if (choice === "voice")
        await r.localParticipant.setMicrophoneEnabled(true);
    } catch (e) {
      await r.disconnect();
      throw e;
    }
  }
  const me = room?.localParticipant;
  const buttons = [
    [
      me?.isMicrophoneEnabled,
      Mic,
      MicOff,
      t("میکروفون"),
      (enabled) => me.setMicrophoneEnabled(enabled),
    ],
    [
      me?.isCameraEnabled,
      Video,
      VideoOff,
      t("دوربین"),
      (enabled) => me.setCameraEnabled(enabled),
    ],
    [
      me?.isScreenShareEnabled,
      ScreenShare,
      ScreenShareOff,
      t("اشتراک صفحه"),
      (enabled) => me.setScreenShareEnabled(enabled, { audio: true }),
    ],
  ];
  return (
    <div className="live">
      {!room ? (
        <div className="empty">
          <SectionArt kind={kind} />
          <h2>{voice ? t("اتاق صدا") : t("پخش زنده")}</h2>
          <p>
            {voice
              ? t("با میکروفون وارد گفت‌وگوی جمعی شو.")
              : t("پخش دوستانت رو ببین یا دوربین و صفحه‌ات رو به اشتراک بذار.")}
          </p>
          <div className="controls">
            <button
              disabled={busy}
              className="primary"
              onClick={() => act(() => join(voice ? "voice" : "watch"))}
            >
              {busy
                ? t("در حال اتصال…")
                : voice
                  ? t("ورود به اتاق")
                  : t("تماشای پخش")}
            </button>
            {!voice && (
              <button
                disabled={busy}
                className="soft"
                onClick={() => act(() => join("broadcast"))}
              >
                {t("شروع استریم")}
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="controls">
            {mode !== "watch" &&
              buttons
                .slice(0, voice ? 1 : 3)
                .map(([active, On, Off, title, toggle]) => (
                  <button
                    key={title}
                    className="soft"
                    aria-pressed={active}
                    disabled={busy}
                    onClick={() => act(() => toggle(!active))}
                  >
                    {active ? <On /> : <Off />}
                    {title}
                  </button>
                ))}
            {blocked && (
              <button
                className="soft"
                onClick={() => act(() => room.startAudio())}
              >
                <Volume2 />
                {t("فعال کردن صدا")}
              </button>
            )}
            <button className="soft leave" onClick={() => room.disconnect()}>
              <PhoneOff />
              {t("قطع ارتباط")}
            </button>
          </div>
          {mode === "broadcast" &&
            !me?.isCameraEnabled &&
            !me?.isScreenShareEnabled && (
              <p>{t("برای پخش تصویر، دوربین یا اشتراک صفحه رو روشن کن.")}</p>
            )}
          {mode === "watch" &&
            !people.some(
              (p) => p.isCameraEnabled || p.isScreenShareEnabled,
            ) && <p>{t("هنوز تصویری پخش نمی‌شود.")}</p>}
          <div className="people">
            {people
              .filter(
                (p) =>
                  mode === "voice" ||
                  (p.isLocal && mode === "broadcast") ||
                  p.isCameraEnabled ||
                  p.isScreenShareEnabled ||
                  p.isMicrophoneEnabled,
              )
              .map((person) => (
                <Participant key={person.identity} person={person} />
              ))}
          </div>
        </>
      )}
      {error && <div role="alert">{error}</div>}
    </div>
  );
}
