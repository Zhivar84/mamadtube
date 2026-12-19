import { t, isEnglish } from "./i18n";
import React, { useEffect, useRef, useState } from "react";
import {
  Room,
  RoomEvent,
  Track,
  AudioPresets,
  LocalAudioTrack,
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
  VolumeX,
  Users,
  Radio,
  Tv,
  X,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { api } from "./api";
import { Studio } from "./Studio";
import { Avatar, displayLabel } from "./Avatar";
import { profiles, captureVideo, publishVideo, stopVideo } from "./quality";
import { createMicProcessor, createTrackMeter } from "./voiceAudio";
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

function VoiceBars({ active, getBands, level = 0, compact = false }) {
  const barRefs = useRef([]);
  const bandsRef = useRef(getBands);
  const levelRef = useRef(level);
  bandsRef.current = getBands;
  levelRef.current = level;
  useEffect(() => {
    if (!active) {
      barRefs.current.forEach((el) => {
        if (el) el.style.transform = "scaleY(0.16)";
      });
      return;
    }
    let raf = 0;
    const tick = () => {
      const fn = bandsRef.current;
      const lvl = levelRef.current;
      const bands = fn
        ? fn()
        : [lvl * 0.7, lvl * 0.95, lvl, lvl * 0.85, lvl * 0.6];
      barRefs.current.forEach((el, i) => {
        if (!el) return;
        const val = Math.max(0.16, Math.min(1, bands[i] || 0));
        el.style.transform = "scaleY(" + val.toFixed(3) + ")";
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active]);
  return (
    <span
      className={"voice-bars" + (compact ? " compact" : "") + (active ? " on" : "")}
      aria-hidden="true"
    >
      {[0, 1, 2, 3, 4].map((i) => (
        <i
          key={i}
          ref={(el) => {
            barRefs.current[i] = el;
          }}
        />
      ))}
    </span>
  );
}

function Participant({ person, localProcessor }) {
  const tracks = Array.from(person.trackPublications.values()).filter(
    (p) => p.track && !p.isMuted && (!person.isLocal || p.kind === "video"),
  );
  const audioPub = person.isLocal
    ? null
    : Array.from(person.trackPublications.values()).find(
        (p) => p.track && !p.isMuted && p.kind === "audio",
      );
  const remoteTrack = audioPub?.track?.mediaStreamTrack || null;
  const meterRef = useRef(null);
  const [hasMeter, setHasMeter] = useState(false);

  useEffect(() => {
    if (person.isLocal || !remoteTrack) {
      meterRef.current?.stop();
      meterRef.current = null;
      setHasMeter(false);
      return;
    }
    const meter = createTrackMeter(remoteTrack);
    meterRef.current = meter;
    setHasMeter(true);
    return () => {
      meter.stop();
      if (meterRef.current === meter) meterRef.current = null;
    };
  }, [person.isLocal, remoteTrack]);

  const active = person.isMicrophoneEnabled;
  const getBands = person.isLocal
    ? localProcessor
      ? () => localProcessor.getBands()
      : null
    : hasMeter
      ? () => meterRef.current?.getBands() || [0, 0, 0, 0, 0]
      : null;

  return (
    <section
      className={
        "person" +
        (person.isSpeaking || (person.audioLevel || 0) > 0.05 ? " speaking" : "")
      }
    >
      {!tracks.some((p) => p.kind === "video") && (
        <span className="avatar">{Array.from(person.name || "?")[0]}</span>
      )}
      {tracks.map((p) => (
        <Media key={p.trackSid} track={p.track} local={person.isLocal} />
      ))}
      <VoiceBars
        active={active}
        getBands={getBands}
        level={person.audioLevel || 0}
      />
      <p>
        {active ? <Mic /> : <MicOff />}
        <bdi>{person.name}</bdi> {person.isLocal ? t("(تو)") : ""}
      </p>
    </section>
  );
}

function Watch({ target, audible, listen, onClose }) {
  const [muted, setMuted] = useState({});
  const [tracks, setTracks] = useState([]),
    [error, setError] = useState(""),
    [audioError, setAudioError] = useState(""),
    [reconnecting, setReconnecting] = useState(false),
    [attempt, retry] = useState(0);
  const [roomObj, setRoomObj] = useState(null);
  const current = useRef(null);
  const isChannel = target.channelId != null;

  useEffect(() => {
    let active = true;
    const r = new Room({ adaptiveStream: false });
    current.current = r;
    setRoomObj(r);
    setReconnecting(false);
    setAudioError("");
    const update = () => {
      if (!active) return;
      if (isChannel) {
        const pubs = [];
        for (const person of r.remoteParticipants.values()) {
          for (const p of person.trackPublications.values()) {
            if (p.track && !p.isMuted) pubs.push(p);
          }
        }
        setTracks(pubs);
      } else {
        const person = r.remoteParticipants.get("u" + target.hostId);
        setTracks(
          person
            ? [...person.trackPublications.values()].filter(
                (p) => p.track && !p.isMuted,
              )
            : [],
        );
      }
    };
    for (const event of [
      RoomEvent.ParticipantConnected,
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
        const payload = isChannel
          ? { mode: "watch", channel: target.channelId }
          : { mode: "watch", host: target.hostId };
        const { url, jwt } = await api("rtc", payload);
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
  }, [target.hostId, target.channelId, isChannel, attempt]);

  const selected = tracks.filter((p) => p.kind !== "audio" || !muted[p.source]);
  return (
    <section className="viewer">
      <div className="controls">
        {target.host ? <Avatar person={target.host} /> : <Tv />}
        <bdi>{target.title}</bdi>
        {typeof target.viewerCount === "number" && (
          <span className="viewer-count" title={t("بیننده")}>
            <Users />
            {target.viewerCount}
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
            listen(audible ? null : target.key);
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
        {onClose && (
          <button
            type="button"
            className="soft leave"
            onClick={() => {
              if (audible) listen(null);
              onClose(target.key);
            }}
          >
            <X />
            {t("بستن پخش")}
          </button>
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
  const [voiceList, setVoiceList] = useState(null);
  const [liveChannels, setLiveChannels] = useState(null);
  const [streams, setStreams] = useState(null);
  const [watching, setWatching] = useState([]);
  const [audio, listen] = useState(null);
  const [confirmDel, setConfirmDel] = useState(null);
  const [error, setError] = useState("");
  const [reload, retry] = useState(0);

  async function removeRoom(kindPath, id) {
    try {
      await api(kindPath + "/" + id + "/delete", {});
      setConfirmDel(null);
      setError("");
      retry((v) => v + 1);
    } catch (e) {
      setError(e.message);
    }
  }

  useEffect(() => {
    let active = true,
      timer;
    const refresh = async () => {
      try {
        if (voice) {
          const data = await api("voice-rooms");
          if (active) {
            setVoiceList(data);
            setError("");
          }
        } else {
          const [channels, personal] = await Promise.all([
            api("live-rooms"),
            api("streams").catch(() => []),
          ]);
          if (active) {
            setLiveChannels(channels);
            const activePersonal = personal.filter((item) => item.id !== user.id);
            setStreams(activePersonal);
            setWatching((prev) =>
              prev.filter((w) =>
                w.channelId != null
                  ? channels.some((c) => c.id === w.channelId)
                  : activePersonal.some((h) => h.id === w.hostId),
              ),
            );
            setError("");
          }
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

  function openWatch(target) {
    setWatching((prev) =>
      prev.some((w) => w.key === target.key) ? prev : [...prev, target],
    );
    listen(target.key);
  }
  function closeWatch(key) {
    setWatching((prev) => prev.filter((w) => w.key !== key));
    listen((cur) => (cur === key ? null : cur));
  }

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
        <form
          className="controls"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            try {
              await api("live-rooms", { name: form.elements.titleLive.value });
              form.reset();
              retry((v) => v + 1);
            } catch (e) {
              setError(e.message);
            }
          }}
        >
          <input
            name="titleLive"
            required
            maxLength={48}
            placeholder={t("نام کانال پخش")}
          />
          <button className="soft">+ {t("ساخت کانال")}</button>
          <button
            type="button"
            className="primary"
            disabled={busy || configured === false}
            onClick={() => join("broadcast", null)}
          >
            <Radio />
            {t(busy ? "در حال اتصال…" : "شروع استریم شخصی")}
          </button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      {voice ? (
        <>
          {!error && !voiceList && <p>{t("در حال بارگیری…")}</p>}
          <div className="channel-wall">
            {voiceList?.map((item) => {
              const delKey = "v-" + item.id;
              return (
                <section key={item.id} className="room-card room-card-shell">
                  <button
                    type="button"
                    className="room-card-main"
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
                  {item.canDelete && (
                    <div className="room-del-bar">
                      {confirmDel === delKey ? (
                        <>
                          <button
                            type="button"
                            className="soft leave"
                            onClick={() => removeRoom("voice-rooms", item.id)}
                          >
                            {t("تأیید حذف")}
                          </button>
                          <button
                            type="button"
                            className="icon"
                            aria-label={t("انصراف")}
                            onClick={() => setConfirmDel(null)}
                          >
                            <X />
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="icon room-del-btn"
                          aria-label={t("حذف اتاق") + " " + item.name}
                          onClick={() => setConfirmDel(delKey)}
                        >
                          <Trash2 />
                        </button>
                      )}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </>
      ) : (
        <>
          {!error && !liveChannels && <p>{t("در حال بارگیری…")}</p>}
          {liveChannels && (
            <div className="live-section">
              <h3>{t("کانال‌های پخش")}</h3>
              <div className="channel-wall">
                {liveChannels.map((ch) => {
                  const key = "ch-" + ch.id;
                  const delKey = "l-" + ch.id;
                  const isWatching = watching.some((w) => w.key === key);
                  const liveNow = ch.broadcasters?.length > 0;
                  return (
                    <section key={key} className="room-card live-channel-card">
                      <div className="room-card-head">
                        <Tv />
                        <bdi>{ch.name}</bdi>
                        <span
                          className={
                            "room-count" + (liveNow ? " active" : "")
                          }
                        >
                          {liveNow ? (
                            <>
                              <Radio />
                              {ch.broadcasters.length} {t("پخش‌کننده")}
                            </>
                          ) : (
                            t("خالی")
                          )}
                        </span>
                      </div>
                      {liveNow && (
                        <div className="room-people">
                          {ch.broadcasters.slice(0, 6).map((p) => (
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
                          {ch.viewers > 0 && (
                            <span className="viewer-count">
                              <Users />
                              {ch.viewers}
                            </span>
                          )}
                        </div>
                      )}
                      <div className="live-card-actions">
                        <button
                          type="button"
                          className="soft"
                          disabled={busy || configured === false}
                          onClick={() =>
                            isWatching
                              ? closeWatch(key)
                              : openWatch({
                                  key,
                                  title: ch.name,
                                  channelId: ch.id,
                                  viewerCount: ch.viewers,
                                })
                          }
                        >
                          <Tv />
                          {t(isWatching ? "بستن پخش" : "تماشا")}
                        </button>
                        <button
                          type="button"
                          className="primary"
                          disabled={busy || configured === false}
                          onClick={() => join("broadcast", ch)}
                        >
                          <Radio />
                          {t("شروع پخش در کانال")}
                        </button>
                      </div>
                      {ch.canDelete && (
                        <div className="room-del-bar">
                          {confirmDel === delKey ? (
                            <>
                              <button
                                type="button"
                                className="soft leave"
                                onClick={() => removeRoom("live-rooms", ch.id)}
                              >
                                {t("تأیید حذف")}
                              </button>
                              <button
                                type="button"
                                className="icon"
                                aria-label={t("انصراف")}
                                onClick={() => setConfirmDel(null)}
                              >
                                <X />
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="icon room-del-btn"
                              aria-label={t("حذف کانال") + " " + ch.name}
                              onClick={() => setConfirmDel(delKey)}
                            >
                              <Trash2 />
                            </button>
                          )}
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
            </div>
          )}
          {streams?.length > 0 && (
            <div className="live-section">
              <h3>{t("پخش‌های شخصی")}</h3>
              <div className="channel-wall">
                {streams.map((host) => {
                  const key = "u-" + host.id;
                  const isWatching = watching.some((w) => w.key === key);
                  return (
                    <section key={key} className="room-card live-channel-card">
                      <div className="room-card-head">
                        <Avatar person={host} />
                        <bdi>{displayLabel(host)}</bdi>
                        <span className="room-count active">
                          <Users />
                          {host.viewerCount ?? 0}
                        </span>
                      </div>
                      <div className="live-card-actions">
                        <button
                          type="button"
                          className="primary"
                          disabled={busy || configured === false}
                          onClick={() =>
                            isWatching
                              ? closeWatch(key)
                              : openWatch({
                                  key,
                                  title: displayLabel(host),
                                  hostId: host.id,
                                  host,
                                  viewerCount: host.viewerCount,
                                })
                          }
                        >
                          <Tv />
                          {t(isWatching ? "بستن پخش" : "تماشا")}
                        </button>
                      </div>
                    </section>
                  );
                })}
              </div>
            </div>
          )}
          {watching.length === 0 && (
            <div className="empty">
              <SectionArt kind="stream" />
              <p>
                {t("برای تماشا یک کانال انتخاب کن یا خودت پخش را شروع کن.")}
              </p>
            </div>
          )}
          {watching.length > 0 && (
            <div className="channel-wall watching-wall">
              {watching.map((target) => (
                <Watch
                  key={target.key}
                  target={target}
                  audible={audio === target.key}
                  listen={listen}
                  onClose={closeWatch}
                />
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}

export default function Live({ kind, onMode, mode, user, revision }) {
  const [quality, setQuality] = useState("Auto");
  const [noiseMode, setNoiseMode] = useState("strong");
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
  const [gameMuted, setGameMuted] = useState(false);
  const [micActive, setMicActive] = useState(false);
  const [micProc, setMicProc] = useState(null);
  const current = useRef(null);
  const micProcRef = useRef(null);

  function stopMicProcessor() {
    if (micProcRef.current) {
      micProcRef.current.stop();
      micProcRef.current = null;
    }
    setMicProc(null);
    setMicActive(false);
  }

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
      stopMicProcessor();
      const r = current.current;
      current.current = null;
      r?.disconnect();
    },
    [],
  );

  async function enableVoiceMic(targetRoom, filterMode) {
    const me = targetRoom.localParticipant;
    const prevPub = me.getTrackPublication(Track.Source.Microphone);
    if (prevPub?.track) {
      await me.unpublishTrack(prevPub.track, true).catch(() => {});
    }
    stopMicProcessor();
    const proc = await createMicProcessor(filterMode);
    if (current.current !== targetRoom) {
      proc.stop();
      return;
    }
    micProcRef.current = proc;
    setMicProc(proc);
    const localTrack = new LocalAudioTrack(proc.track, undefined, true);
    await me.publishTrack(localTrack, {
      source: Track.Source.Microphone,
      dtx: true,
    });
    setMicActive(true);
  }

  async function disableVoiceMic(targetRoom) {
    const me = targetRoom.localParticipant;
    const prevPub = me.getTrackPublication(Track.Source.Microphone);
    if (prevPub?.track) {
      await me.unpublishTrack(prevPub.track, true).catch(() => {});
    }
    stopMicProcessor();
  }

  async function changeNoiseMode(nextMode) {
    setNoiseMode(nextMode);
    if (!room || !micActive) return;
    await enableVoiceMic(room, nextMode);
  }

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
    const { url, jwt } = await api("rtc", {
      mode: choice,
      channel: item?.id ?? undefined,
    });
    if (!mounted.current) return;
    setChannel(item || null);
    setGameMuted(false);
    setReconnecting(false);
    const r = new Room({
      adaptiveStream: true,
      dynacast: false,
      audioCaptureDefaults: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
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
        stopMicProcessor();
        setRoom(null);
        setBlocked(false);
        setReconnecting(false);
        setGameMuted(false);
        setPeople([]);
        setChannel(null);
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
          await enableVoiceMic(r, noiseMode);
          refresh();
        } catch {
          if (current.current === r)
            setError(t("میکروفون روشن نشد. فعلاً می‌توانی بشنوی."));
        }
      }
    } catch (e) {
      if (current.current === r) current.current = null;
      stopMicProcessor();
      await r.disconnect().catch(() => {});
      throw e;
    }
  }

  const me = room?.localParticipant;
  const game = me?.getTrackPublication(Track.Source.ScreenShareAudio);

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
      voice ? micActive : me?.isMicrophoneEnabled,
      Mic,
      MicOff,
      t("میکروفون"),
      (enabled) =>
        voice
          ? enabled
            ? enableVoiceMic(room, noiseMode)
            : disableVoiceMic(room)
          : me.setMicrophoneEnabled(enabled),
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
          {channel?.name && (
            <h2>
              <bdi>{channel.name}</bdi>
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
                    {voice && title === t("میکروفون") && (
                      <VoiceBars
                        compact
                        active={micActive}
                        getBands={micProc ? () => micProc.getBands() : null}
                      />
                    )}
                  </button>
                ))}
            {voice && (
              <label className="soft noise-select">
                <ShieldCheck />
                <span>{t("نویزگیر")}</span>
                <select
                  aria-label={t("نویزگیر")}
                  disabled={busy}
                  value={noiseMode}
                  onChange={(e) => act(() => changeNoiseMode(e.target.value))}
                >
                  <option value="strong">{t("قوی")}</option>
                  <option value="standard">{t("معمولی")}</option>
                  <option value="off">{t("خاموش")}</option>
                </select>
              </label>
            )}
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
                <Participant
                  key={person.identity}
                  person={person}
                  localProcessor={person.isLocal ? micProc : null}
                />
              ))}
            </div>
          )}
        </>
      )}
      {error && <div role="alert">{error}</div>}
    </div>
  );
}
