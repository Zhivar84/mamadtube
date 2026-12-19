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

function Watch({ host, audible, listen }) {
  const [tracks, setTracks] = useState([]),
    [error, setError] = useState(""),
    [attempt, retry] = useState(0);
  const current = useRef(null);
  useEffect(() => {
    let active = true;
    const r = new Room({ adaptiveStream: true });
    current.current = r;
    const update = () => {
      if (!active) return;
      const person = r.remoteParticipants.get("u" + host.id);
      setTracks(
        person
          ? [...person.trackPublications.values()]
              .filter((p) => p.track && !p.isMuted)
              .map((p) => p.track)
          : [],
      );
    };
    for (const event of [
      RoomEvent.TrackSubscribed,
      RoomEvent.TrackUnsubscribed,
      RoomEvent.TrackMuted,
      RoomEvent.TrackUnmuted,
      RoomEvent.ParticipantDisconnected,
    ])
      r.on(event, update);
    r.on(RoomEvent.Disconnected, () => {
      if (active) setError(t("ارتباط قطع شد."));
    });
    (async () => {
      try {
        const { url, jwt } = await api("rtc", { mode: "watch", host: host.id });
        if (!active) return;
        await r.connect(url, jwt);
        if (!active) await r.disconnect();
        else update();
      } catch (e) {
        if (active) setError(e.message);
      }
    })();
    return () => {
      active = false;
      current.current = null;
      r.disconnect();
    };
  }, [host.id, attempt]);
  return (
    <section>
      <div className="controls">
        <bdi>{host.name}</bdi>
        <button
          className="soft"
          aria-pressed={audible}
          onClick={() => {
            if (!audible)
              current.current?.startAudio().catch((e) => setError(e.message));
            listen(audible ? null : host.id);
          }}
        >
          <Volume2 />
          {t(audible ? "قطع صدا" : "پخش صدا")}
        </button>
      </div>
      {error ? (
        <button
          className="soft"
          onClick={() => {
            setError("");
            setTracks([]);
            retry((v) => v + 1);
          }}
        >
          {error} · {t("تلاش دوباره")}
        </button>
      ) : (
        <>
          {!tracks.some((track) => track.kind === Track.Kind.Video) && (
            <p>{t("هنوز تصویری پخش نمی‌شود.")}</p>
          )}
          {tracks
            .filter((track) => audible || track.kind === Track.Kind.Video)
            .map((track) => (
              <Media key={track.sid} track={track} local={false} />
            ))}
        </>
      )}
    </section>
  );
}

function Lobby({ voice, user, revision, join, busy }) {
  const [list, setList] = useState(null),
    [audio, listen] = useState(null),
    [error, setError] = useState(""),
    [reload, retry] = useState(0);
  useEffect(() => {
    let active = true,
      timer;
    const refresh = async () => {
      try {
        const data = await api(voice ? "voice-rooms" : "streams");
        if (active) {
          setList(data.filter((item) => voice || item.id !== user.id));
          setError("");
          if (!voice)
            listen((id) => (data.some((h) => h.id === id) ? id : null));
        }
      } catch (e) {
        if (active) setError(e.message);
      }
      if (active && !voice) timer = setTimeout(refresh, 5000);
    };
    refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [voice, user.id, voice ? revision : 0, reload]);
  return (
    <>
      <h2>{t(voice ? "اتاق صدا" : "پخش زنده")}</h2>
      {voice ? (
        <form
          className="controls"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            try {
              await api("voice-rooms", { name: form.elements.titleRoom.value });
              form.reset();
              retry((v) => v + 1);
            } catch (e) {
              setError(e.message);
            }
          }}
        >
          <input
            name="titleRoom"
            required
            maxLength={48}
            placeholder={t("نام اتاق صوتی")}
          />
          <button className="soft">+ {t("ساخت اتاق")}</button>
        </form>
      ) : (
        <div className="controls">
          <button
            className="primary"
            disabled={busy}
            onClick={() => join("broadcast")}
          >
            {t(busy ? "در حال اتصال…" : "شروع استریم")}
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {!error && !list && <p>{t("در حال بارگیری…")}</p>}
      {!voice && list?.length === 0 && (
        <div className="empty">
          <SectionArt kind="stream" />
          <p>{t("پخش فعالی نیست")}</p>
        </div>
      )}
      <div className="channel-wall">
        {list?.map((item) =>
          voice ? (
            <button
              key={item.id}
              disabled={busy}
              onClick={() => join("voice", item)}
            >
              <Mic /> <bdi>{item.name}</bdi> · {t("ورود به اتاق")}
            </button>
          ) : (
            <Watch
              key={item.id}
              host={item}
              audible={audio === item.id}
              listen={listen}
            />
          ),
        )}
      </div>
    </>
  );
}
export default function Live({ kind, onMode, mode, user, revision }) {
  const [channel, setChannel] = useState(null);
  const mounted = useRef(true);
  const voice = kind === "voice";
  const [room, setRoom] = useState(null);
  const [people, setPeople] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const current = useRef(null);
  useEffect(
    () => () => {
      mounted.current = false;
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
  async function join(choice, item) {
    const { url, jwt } = await api("rtc", { mode: choice, channel: item?.id });
    if (!mounted.current) return;
    setChannel(item);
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
        <Lobby
          {...{ voice, user, revision, busy }}
          join={(choice, item) => act(() => join(choice, item))}
        />
      ) : (
        <>
          {voice && (
            <h2>
              <bdi>{channel?.name}</bdi>
            </h2>
          )}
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
