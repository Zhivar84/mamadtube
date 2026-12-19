import { t, isEnglish } from "./i18n";
import React, { useEffect, useRef, useState } from "react";
import { Room, RoomEvent, Track, AudioPresets } from "livekit-client";
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  ScreenShare,
  ScreenShareOff,
  PhoneOff,
  Volume2,
  VolumeX,
  Users,
} from "lucide-react";
import { api } from "./api";
import { Studio } from "./Studio";
import { Avatar, displayLabel } from "./Avatar";
import { profiles, captureVideo, publishVideo, stopVideo } from "./quality";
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
        <span className="avatar">{Array.from(person.name || "?")[0]}</span>
      )}
      {tracks.map((p) => (
        <Media key={p.trackSid} track={p.track} local={person.isLocal} />
      ))}
      <p>
        {person.isMicrophoneEnabled ? <Mic /> : <MicOff />}
        <bdi>{person.name}</bdi> {person.isLocal ? t("(تو)") : ""}
      </p>
    </section>
  );
}

function Watch({ host, audible, listen }) {
  const [muted, setMuted] = useState({});
  const [tracks, setTracks] = useState([]),
    [error, setError] = useState(""),
    [audioError, setAudioError] = useState(""),
    [reconnecting, setReconnecting] = useState(false),
    [attempt, retry] = useState(0);
  const [roomObj, setRoomObj] = useState(null);
  const current = useRef(null);
  useEffect(() => {
    let active = true;
    const r = new Room({ adaptiveStream: false });
    current.current = r;
    setRoomObj(r);
    setReconnecting(false);
    setAudioError("");
    const update = () => {
      if (!active) return;
      const person = r.remoteParticipants.get("u" + host.id);
      setTracks(
        person
          ? [...person.trackPublications.values()].filter(
              (p) => p.track && !p.isMuted,
            )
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
    r.on(RoomEvent.Reconnecting, () => {
      if (active) setReconnecting(true);
    });
    r.on(RoomEvent.Reconnected, () => {
      if (active) {
        setReconnecting(false);
        update();
      }
    });
    r.on(RoomEvent.Disconnected, () => {
      if (active) {
        setReconnecting(false);
        setTracks([]);
        setError(t("ارتباط قطع شد."));
      }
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
      setRoomObj(null);
      r.disconnect();
    };
  }, [host.id, attempt]);
  const selected = tracks.filter((p) => p.kind !== "audio" || !muted[p.source]);
  return (
    <section className="viewer">
      <div className="controls">
        <Avatar person={host} />
        <bdi>{displayLabel(host)}</bdi>
        {typeof host.viewerCount === "number" && (
          <span className="viewer-count" title={t("بیننده")}>
            <Users />
            {host.viewerCount}
          </span>
        )}
        <button
          className="soft"
          aria-pressed={audible}
          onClick={() => {
            setAudioError("");
            if (!audible)
              current.current
                ?.startAudio()
                .catch(() =>
                  setAudioError(t("برای پخش صدا دوباره روی دکمه صدا بزن.")),
                );
            listen(audible ? null : host.id);
          }}
        >
          <Volume2 />
          {t(audible ? "قطع صدا" : "پخش صدا")}
        </button>
        {[Track.Source.Microphone, Track.Source.ScreenShareAudio].map(
          (source) => {
            if (!tracks.some((p) => p.source === source)) return null;
            const Icon = muted[source] ? VolumeX : Volume2;
            return (
              <button
                key={source}
                type="button"
                className="soft"
                data-source={source}
                aria-pressed={!muted[source]}
                onClick={() =>
                  setMuted((m) => ({ ...m, [source]: !m[source] }))
                }
              >
                <Icon />
                {t(
                  source === Track.Source.Microphone
                    ? "صدای استریمر"
                    : "صدای بازی",
                )}
              </button>
            );
          },
        )}
      </div>
      {reconnecting && (
        <p className="reconnecting-badge" role="status">
          {t("در حال اتصال مجدد…")}
        </p>
      )}
      {audioError && (
        <p className="audio-warn" role="alert">
          {audioError}
        </p>
      )}
      {error ? (
        <button
          className="soft"
          onClick={() => {
            setError("");
            setAudioError("");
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
          {roomObj && (
            <Studio room={roomObj} pubs={selected} audible={audible}>
              {audible &&
                selected
                  .filter((p) => p.kind === "audio")
                  .map((p) => (
                    <Media key={p.trackSid} track={p.track} local={false} />
                  ))}
            </Studio>
          )}
        </>
      )}
    </section>
  );
}

function Lobby({ voice, user, revision, join, busy, configured }) {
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
      if (active) timer = setTimeout(refresh, 5000);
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
      {configured === false && (
        <div className="rtc-missing" role="status">
          <strong>{t("سرور صدای زنده و استریم هنوز به این نسخه وصل نشده.")}</strong>
          <p>
            {t(
              "برای استفاده از ویس و استریم، تنظیمات LiveKit SFU را در فایل .env وارد کن.",
            )}
          </p>
        </div>
      )}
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
            disabled={busy || configured === false}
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
              className="room-card"
              disabled={busy || configured === false}
              onClick={() => join("voice", item)}
            >
              <div className="room-card-head">
                <Mic />
                <bdi>{item.name}</bdi>
                <span
                  className={
                    "room-count" + (item.count > 0 ? " active" : "")
                  }
                >
                  <Users />
                  {item.count > 0 ? item.count : t("خالی")}
                </span>
              </div>
              {item.participants?.length > 0 && (
                <div className="room-people">
                  {item.participants.slice(0, 6).map((p) => (
                    <Avatar
                      key={p.id}
                      person={p}
                      style={
                        p.avatar
                          ? undefined
                          : { "--hue": (p.id * 97) % 360 }
                      }
                    />
                  ))}
                </div>
              )}
              <span className="room-card-join">{t("ورود به اتاق")}</span>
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
  const [quality, setQuality] = useState("Auto");
  const [channel, setChannel] = useState(null);
  const [configured, setConfigured] = useState(null);
  const [reconnecting, setReconnecting] = useState(false);
  const mounted = useRef(true);
  const voice = kind === "voice";
  const [room, setRoom] = useState(null);
  const [people, setPeople] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const current = useRef(null);
  useEffect(() => {
    let active = true;
    api("rtc/status")
      .then((res) => {
        if (active) setConfigured(Boolean(res.configured));
      })
      .catch(() => {
        if (active) setConfigured(null);
      });
    return () => {
      active = false;
    };
  }, []);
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
        e.name === "OverconstrainedError"
          ? isEnglish()
            ? "Source cannot provide this quality. Select Auto."
            : "این کیفیت روی دستگاه در دسترس نیست. Auto رو امتحان کن."
          : e.name === "NotAllowedError"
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
    setChannel(item || null);
    setGameMuted(false);
    setReconnecting(false);
    const r = new Room({
      adaptiveStream: true,
      dynacast: false,
      audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true },
      publishDefaults: {
        audioPreset: AudioPresets.speech,
        dtx: true,
        simulcast: true,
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
    ]) {
      r.on(RoomEvent[event], refresh);
    }
    r.on(RoomEvent.Reconnecting, () => {
      if (current.current === r) setReconnecting(true);
    });
    r.on(RoomEvent.Reconnected, () => {
      if (current.current === r) {
        setReconnecting(false);
        refresh();
      }
    });
    r.on(RoomEvent.Disconnected, () => {
      if (current.current === r) {
        current.current = null;
        setRoom(null);
        setBlocked(false);
        setReconnecting(false);
        setGameMuted(false);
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
      if (choice === "voice") {
        try {
          await r.localParticipant.setMicrophoneEnabled(true);
        } catch {
          if (current.current === r)
            setError(t("میکروفون روشن نشد. فعلاً می‌توانی بشنوی."));
        }
      }
    } catch (e) {
      if (current.current === r) current.current = null;
      await r.disconnect().catch(() => {});
      throw e;
    }
  }
  const me = room?.localParticipant;
  const game = me?.getTrackPublication(Track.Source.ScreenShareAudio);
  const [gameMuted, setGameMuted] = useState(false);
  async function changeQuality(value) {
    // Keep the existing broadcast if the picker is cancelled or constraints fail.
    const screens = [true, false].filter((screen) =>
      screen ? me.isScreenShareEnabled : me.isCameraEnabled,
    );
    const pending = new Map();
    try {
      for (const screen of screens)
        pending.set(screen, await captureVideo(screen, value));
      for (const screen of screens) {
        await stopVideo(me, screen);
        await publishVideo(room, screen, value, pending.get(screen), gameMuted);
        pending.delete(screen);
      }
      setQuality(value);
    } finally {
      for (const media of pending.values())
        media.getTracks().forEach((track) => track.stop());
    }
  }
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
      (enabled) =>
        enabled ? publishVideo(room, false, quality) : stopVideo(me, false),
    ],
    [
      me?.isScreenShareEnabled,
      ScreenShare,
      ScreenShareOff,
      t("اشتراک صفحه"),
      (enabled) =>
        enabled
          ? publishVideo(room, true, quality, undefined, gameMuted)
          : stopVideo(me, true),
    ],
  ];
  return (
    <div className="live">
      {!room ? (
        <Lobby
          {...{ voice, user, revision, busy, configured }}
          join={(choice, item) => act(() => join(choice, item))}
        />
      ) : (
        <>
          {voice && (
            <h2>
              <bdi>{channel?.name}</bdi>
            </h2>
          )}
          {reconnecting && (
            <p className="reconnecting-badge" role="status">
              {t("در حال اتصال مجدد…")}
            </p>
          )}
          <div className="controls">
            {!voice && (
              <select
                className="soft quality"
                aria-label={isEnglish() ? "Stream quality" : "کیفیت پخش"}
                disabled={busy}
                value={quality}
                onChange={(e) => act(() => changeQuality(e.target.value))}
              >
                <option>Auto</option>
                {Object.keys(profiles).map((q) => (
                  <option key={q}>{q}</option>
                ))}
              </select>
            )}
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
            {!voice && game?.track && (
              <button
                type="button"
                className="soft"
                data-source={Track.Source.ScreenShareAudio}
                aria-pressed={!game.isMuted}
                disabled={busy}
                onClick={() =>
                  act(async () => {
                    const mute = !game.isMuted;
                    if (mute) await game.mute();
                    else await game.unmute();
                    setGameMuted(mute);
                  })
                }
              >
                {game.isMuted ? <VolumeX /> : <Volume2 />}
                {t("صدای بازی")}
              </button>
            )}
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
          {!voice && me?.isScreenShareEnabled && !game?.track && !busy && (
            <p>
              {t("برای صدای بازی، اشتراک صفحه رو با گزینهٔ اشتراک صدا شروع کن.")}
            </p>
          )}
          {mode === "broadcast" &&
            !me?.isCameraEnabled &&
            !me?.isScreenShareEnabled && (
              <p>{t("برای پخش تصویر، دوربین یا اشتراک صفحه رو روشن کن.")}</p>
            )}
          {!voice && (
            <Studio
              room={room}
              local
              pubs={[...me.trackPublications.values()].filter(
                (p) => p.track && !p.isMuted,
              )}
            />
          )}
          {voice && (
            <div className="people">
              {people.map((person) => (
                <Participant key={person.identity} person={person} />
              ))}
            </div>
          )}
        </>
      )}
      {error && <div role="alert">{error}</div>}
    </div>
  );
}
