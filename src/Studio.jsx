import React, { useEffect, useRef, useState } from "react";
import { RoomEvent, VideoQuality } from "livekit-client";
import {
  Expand,
  PictureInPicture2,
  RectangleHorizontal,
  MessagesSquare,
  Send,
  Users,
  History,
  Download,
} from "lucide-react";
import { Picker } from "./ChatTools";
import { api, fileUrl } from "./api";
import { isEnglish } from "./i18n";
import { profiles } from "./quality";
import { rollingReplay } from "./replay";
import "./studio.css";
const label = (fa, en) => (isEnglish() ? en : fa);
const topic = "live-chat";
function Chat({ room, open }) {
  const [messages, set] = useState([]),
    [draft, write] = useState(""),
    [error, warn] = useState("");
  const list = useRef();
  const nextId = useRef(1);
  function append(name, text, image) {
    const id = nextId.current++;
    set((old) => [...old.slice(-79), { id, name, text, image }]);
  }
  useEffect(() => {
    const receive = async (bytes, who, kind, channel) => {
      if (channel !== topic || bytes.length > 4096) return;
      try {
        const { text, art } = JSON.parse(new TextDecoder().decode(bytes));
        const safeText = typeof text === "string" ? text : "";
        if (safeText.length > 500) return;
        const image =
          typeof art === "string" && /^[\w-]{1,128}$/.test(art)
            ? fileUrl(await api("live-art/" + art))
            : null;
        if (safeText || image)
          append(who?.name || label("بیننده", "Viewer"), safeText, image);
      } catch {}
    };
    room.on(RoomEvent.DataReceived, receive);
    return () => {
      room.off(RoomEvent.DataReceived, receive);
    };
  }, [room]);
  useEffect(() => {
    if (open && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [messages, open]);
  async function send(item) {
    const text = draft.trim();
    if (!text && !item) return;
    try {
      warn("");
      if (item) await api("live-art", { art: item.art });
      await room.localParticipant.publishData(
        new TextEncoder().encode(JSON.stringify({ text, art: item?.art })),
        { reliable: true, topic },
      );
      append(room.localParticipant.name, text, item && fileUrl(item));
      write((old) => (old === draft ? "" : old));
    } catch (e) {
      warn(e.message);
    }
  }
  return (
    <aside className="livechat" hidden={!open}>
      <strong>{label("چت زنده", "Live chat")}</strong>
      <div ref={list} role="log">
        {messages.map(({ id, name, text, image }) => (
          <div key={id}>
            <bdi>{name}</bdi> <span dir="auto">{text}</span>
            {image && <img src={image} alt="GIF" />}
          </div>
        ))}
      </div>
      {error && <small role="alert">{error}</small>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <Picker
          append={(v) => write((s) => (s + v).slice(0, 500))}
          select={send}
        />
        <input
          value={draft}
          maxLength={500}
          placeholder={label("پیام…", "Message…")}
          onChange={(e) => write(e.target.value)}
        />
        <button className="icon" aria-label={label("ارسال", "Send")}>
          <Send />
        </button>
      </form>
    </aside>
  );
}
function Replay({ track, audio }) {
  const [enabled, toggle] = useState(false),
    [duration, choose] = useState(30),
    [elapsed, tick] = useState(0),
    [error, warn] = useState(""),
    [busy, setBusy] = useState(false);
  const buffer = useRef(null),
    latest = useRef([]);
  useEffect(() => {
    latest.current = audio.map((t) => t.mediaStreamTrack).filter(Boolean);
    buffer.current?.setAudio(latest.current);
  }, [audio.map((t) => t?.mediaStreamTrack?.id || "").join()]);
  useEffect(() => {
    if (!enabled) return;
    let disposed = false,
      timer;
    function fail(e) {
      if (!disposed) {
        toggle(false);
        warn(e);
      }
    }
    rollingReplay(
      track.mediaStreamTrack,
      audio.map((t) => t.mediaStreamTrack),
      fail,
    )
      .then((b) => {
        if (disposed) return b.stop();
        buffer.current = b;
        b.setAudio(latest.current);
        const start = Date.now();
        timer = setInterval(
          () => tick(Math.min(300, Math.floor((Date.now() - start) / 1000))),
          1000,
        );
      })
      .catch((e) => fail(e.message));
    return () => {
      disposed = true;
      clearInterval(timer);
      buffer.current?.stop();
      buffer.current = null;
      tick(0);
    };
  }, [enabled, track]);
  if (
    !window.MediaStreamTrackProcessor ||
    !window.VideoEncoder ||
    !window.AudioEncoder
  )
    return (
      <small>
        {label(
          "برای ذخیره از Chrome دسکتاپ استفاده کن",
          "Use desktop Chrome for replay",
        )}
      </small>
    );
  return (
    <>
      <button
        aria-pressed={enabled}
        onClick={() => {
          warn("");
          toggle(!enabled);
        }}
      >
        <History />
        {label("بافر محلی", "Local replay")} {enabled && elapsed + "s"}
      </button>
      {enabled && (
        <>
          <select
            aria-label="Replay"
            value={duration}
            onChange={(e) => choose(+e.target.value)}
          >
            {[30, 60, 180, 300].map((s) => (
              <option key={s} value={s}>
                {s}s
              </option>
            ))}
          </select>
          <button
            disabled={busy || elapsed < 1}
            onClick={async () => {
              setBusy(true);
              try {
                await buffer.current.save(duration);
              } catch (e) {
                warn(e.message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <Download />
            {label("ذخیره", "Save")}
          </button>
        </>
      )}
      {error && <small role="alert">{error}</small>}
    </>
  );
}
function Player({ pub, local, audio, quality }) {
  const track = pub.track,
    video = useRef();
  const [stats, show] = useState(null),
    [level, set] = useState("Auto"),
    [error, warn] = useState("");
  useEffect(() => {
    const el = video.current;
    track.attach(el);
    let active = true,
      reading = false;
    const check = async () => {
      if (reading) return;
      try {
        reading = true;
        const report = await track.getRTCStatsReport();
        if (!active) return;
        const best = [...(report?.values() || [])]
          .filter(
            (x) =>
              x.type === (local ? "outbound-rtp" : "inbound-rtp") &&
              x.frameWidth &&
              x.framesPerSecond > 0,
          )
          .sort((a, b) => b.frameWidth - a.frameWidth)[0];
        show(best || null);
      } catch {
        if (active) show(null);
      } finally {
        reading = false;
      }
    };
    const timer = setInterval(check, 1000);
    return () => {
      active = false;
      clearInterval(timer);
      track.detach(el);
    };
  }, [track]);
  useEffect(() => {
    if (local) return;
    const el = video.current;
    if (level !== "Auto") {
      pub.setVideoQuality(VideoQuality[level]);
      return;
    }
    const observer = new ResizeObserver(() => {
      if (el.clientWidth > 0 && el.clientHeight > 0)
        pub.setVideoDimensions({
          width: Math.max(1, Math.round(el.clientWidth * devicePixelRatio)),
          height: Math.max(1, Math.round(el.clientHeight * devicePixelRatio)),
        });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [pub, level, track]);
  const [w, h, f] = profiles[quality] || [];
  const mismatch =
    local &&
    w &&
    stats &&
    (w !== stats.frameWidth ||
      h !== stats.frameHeight ||
      f !== stats.framesPerSecond);
  return (
    <div className="player">
      <video ref={video} muted autoPlay playsInline />
      <div className="tools">
        <output
          title={label(
            local ? "بالاترین لایهٔ ارسالی فعال" : "دریافت واقعی",
            local ? "Highest active outgoing layer" : "Actual received video",
          )}
          dir="ltr"
          className={mismatch ? "offtarget" : ""}
        >
          {local ? quality + " → " : ""}
          {stats
            ? stats.frameWidth +
              "×" +
              stats.frameHeight +
              " · " +
              stats.framesPerSecond +
              " fps"
            : "—"}{" "}
          {mismatch ? "⚠" : ""}
        </output>
        {!local && (
          <select
            aria-label={label("کیفیت دریافت", "Receive quality")}
            value={level}
            onChange={(e) => set(e.target.value)}
          >
            <option>Auto</option>
            <option value="HIGH">{label("اصلی", "High")}</option>
            {Math.max(
              pub.dimensions?.width || 0,
              pub.dimensions?.height || 0,
            ) >= 960 && (
              <option value="MEDIUM">{label("متوسط", "Medium")}</option>
            )}
            <option value="LOW">{label("کم", "Low")}</option>
          </select>
        )}
        {document.pictureInPictureEnabled && (
          <button
            title="PiP"
            onClick={() =>
              (document.pictureInPictureElement === video.current
                ? document.exitPictureInPicture()
                : video.current.requestPictureInPicture()
              ).catch((e) => warn(e.message))
            }
          >
            <PictureInPicture2 />
          </button>
        )}
        <button
          title={label("تمام‌صفحه", "Fullscreen")}
          onClick={() => {
            const v = video.current;
            if (v.requestFullscreen)
              v.requestFullscreen().catch((e) => warn(e.message));
            else v.webkitEnterFullscreen?.();
          }}
        >
          <Expand />
        </button>
        <Replay track={track} audio={audio} />
        {error && <small>{error}</small>}
      </div>
    </div>
  );
}
export function Studio({ room, local = false, pubs, audible, children }) {
  const [chat, toggle] = useState(local),
    [wide, zoom] = useState(false),
    [volume, set] = useState(0.8),
    [count, update] = useState(0);
  const audio = pubs.filter((p) => p.kind === "audio").map((p) => p.track);
  useEffect(() => {
    const sync = () => {
      const unique = new Set(
        [...room.remoteParticipants.values()].map(
          (p) => p.identity.split("-")[0],
        ),
      );
      update(unique.size);
    };
    sync();
    room
      .on(RoomEvent.ParticipantConnected, sync)
      .on(RoomEvent.ParticipantDisconnected, sync);
    return () => {
      room
        .off(RoomEvent.ParticipantConnected, sync)
        .off(RoomEvent.ParticipantDisconnected, sync);
    };
  }, [room]);
  useEffect(() => {
    if (!local) audio.forEach((t) => t.setVolume(volume));
  }, [volume, audio.map((t) => t.sid).join(), audible]);
  return (
    <div className={"studio" + (wide ? " theater" : "")}>
      <div className="tools">
        <Users />
        {count}
        {!local && (
          <input
            type="range"
            min="0"
            max="1"
            step=".01"
            aria-label={label("بلندی صدا", "Volume")}
            value={volume}
            onChange={(e) => set(+e.target.value)}
          />
        )}
        <button aria-pressed={wide} onClick={() => zoom(!wide)}>
          <RectangleHorizontal />
          {label("سینما", "Theater")}
        </button>
        <button aria-pressed={chat} onClick={() => toggle(!chat)}>
          <MessagesSquare />
          {label("چت", "Chat")}
        </button>
      </div>
      <div className={"desk" + (chat ? " split" : "")}>
        <div>
          {children}
          {pubs
            .filter((p) => p.kind === "video")
            .map((pub) => (
              <Player
                key={pub.trackSid}
                {...{ pub, local, audio }}
                quality={pub.track.mtQuality || "Auto"}
              />
            ))}
        </div>
        <Chat room={room} open={chat} />
      </div>
    </div>
  );
}
