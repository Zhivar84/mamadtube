import { t, isEnglish } from "./i18n";
import React, { useEffect, useRef, useState, lazy, Suspense } from "react";
import {
  MessageCircleMore,
  LayoutGrid,
  Clapperboard,
  Folder,
  Radio,
  Headphones,
  LogOut,
  UserPlus,
  Paperclip,
  Send,
  Heart,
  Download,
  FileText,
  X,
  Copy,
} from "lucide-react";
import { api } from "./api";
import "./inside.css";

const Live = lazy(() => import("./Live"));
const pages = {
  chat: [
    "گفت‌وگو",
    MessageCircleMore,
    "اولین پیام رو برای جمع بفرست.",
    "پیام بنویس…",
  ],
  posts: [
    "پست‌ها",
    LayoutGrid,
    "یه عکس، ویدیو یا نوشته به اشتراک بذار.",
    "چه خبر؟",
  ],
  videos: [
    "ویدیوها",
    Clapperboard,
    "ویدیوهای این جمع اینجا نمایش داده می‌شن.",
    "عنوان ویدیو…",
  ],
  files: [
    "فایل‌ها",
    Folder,
    "فایل‌های به اشتراک گذاشته شده اینجا جمع می‌شن.",
    "توضیح فایل…",
  ],
  stream: ["استریم", Radio],
  voice: ["ویس", Headphones],
};
function formatBytes(n) {
  const level = Math.min(4, Math.floor(Math.log(n) / Math.log(1024)));
  return (
    (n / 1024 ** level).toFixed(level ? 1 : 0) +
    " " +
    ["B", "KB", "MB", "GB", "TB"][level]
  );
}
function Composer({ kind, onSent }) {
  const input = useRef(null);
  const [file, setFile] = useState(null),
    [text, setText] = useState(""),
    [percent, setPercent] = useState(null),
    [error, setError] = useState("");
  const busy = percent !== null;
  const upload = useRef(null);
  const needsFile = ["files", "videos"].includes(kind);
  function select(next) {
    setFile(next || null);
    upload.current = null;
    input.current.value = "";
    setError("");
  }
  async function send(e) {
    e?.preventDefault();
    if (busy) return;
    if (!file && (needsFile || !text.trim())) {
      input.current.click();
      return;
    }
    setPercent(0);
    setError("");
    try {
      if (file) {
        if (!upload.current)
          upload.current = {
            ...(await api("upload", {
              filename: file.name,
              size: file.size,
              mime: file.type,
            })),
            offset: 0,
          };
        const u = upload.current;
        while (u.offset < file.size) {
          const res = await api(
            "upload/" + u.id + "?offset=" + u.offset,
            file.slice(u.offset, u.offset + u.chunk),
            "PUT",
          );
          u.offset = res.offset;
          setPercent(Math.floor((100 * u.offset) / file.size));
        }
      }
      await api("items/" + kind, { body: text, file: upload.current?.id });
      select(null);
      setText("");
      onSent();
    } catch (e) {
      setError(
        e.message +
          (upload.current ? " " + t("برای ادامه دوباره ارسال کن.") : ""),
      );
    } finally {
      setPercent(null);
    }
  }
  return (
    <form className="composer" onSubmit={send}>
      {file && (
        <div className="attached">
          <FileText />
          <bdi>{file.name}</bdi>
          {busy ? (
            <span>
              {percent}
              {t("٪")}
            </span>
          ) : (
            <button
              type="button"
              aria-label={t("حذف پیوست")}
              onClick={() => select(null)}
            >
              <X />
            </button>
          )}
        </div>
      )}
      <div className="write">
        <input
          hidden
          ref={input}
          type="file"
          accept={
            kind === "videos" ? "video/mp4,video/webm,video/ogg" : undefined
          }
          onChange={(e) => select(e.target.files[0])}
        />
        <button
          className="icon"
          type="button"
          aria-label={t("انتخاب فایل")}
          disabled={busy}
          onClick={() => input.current.click()}
        >
          <Paperclip />
        </button>
        <textarea
          rows={1}
          maxLength={4000}
          value={text}
          dir="auto"
          disabled={busy}
          placeholder={t(pages[kind][3])}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              send(e);
            }
          }}
        />
        <button
          className="primary"
          aria-label={needsFile && !file ? t("انتخاب فایل") : t("ارسال")}
          disabled={busy}
        >
          {kind === "chat" ? (
            <Send />
          ) : needsFile && !file ? (
            t("انتخاب فایل")
          ) : (
            t("انتشار")
          )}
        </button>
      </div>
      {error && <div role="alert">{error}</div>}
    </form>
  );
}
function Item({ item, kind, user, like }) {
  const path = "/api/file/" + item.file;
  const time = new Date(item.created).toLocaleString(
    isEnglish() ? "en-US" : "fa-IR",
    { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" },
  );
  return (
    <article className={user.id === item.uid ? "mine" : ""}>
      <header>
        <span className="avatar">{item.name[0]}</span>
        <bdi>{item.name}</bdi>
        <time>{time}</time>
      </header>
      {item.body && <p dir="auto">{item.body}</p>}
      {item.file && (
        <>
          {kind !== "files" &&
            (item.mime.startsWith("image/") ? (
              <img loading="lazy" src={path} alt={item.filename} />
            ) : item.mime.startsWith("video/") ? (
              <video controls playsInline preload="metadata" src={path} />
            ) : item.mime.startsWith("audio/") ? (
              <audio controls preload="none" src={path} />
            ) : null)}
          <a href={path + "?download=1"} download={item.filename}>
            <Download />
            <bdi>{item.filename}</bdi>
            <small dir="ltr">{formatBytes(item.size)}</small>
          </a>
        </>
      )}
      {kind !== "files" && (
        <button
          className="like"
          aria-label={t("پسندیدن")}
          aria-pressed={!!item.liked}
          onClick={like}
        >
          <Heart />
          {item.likes.toLocaleString(isEnglish() ? "en-US" : "fa-IR")}
        </button>
      )}
    </article>
  );
}
function Timeline({ kind, user }) {
  const [items, setItems] = useState(null),
    [error, setError] = useState(""),
    [more, setMore] = useState(false);
  const list = useRef(null);
  const chat = kind === "chat";
  const follow = useRef(true);
  async function load(before) {
    try {
      const data = await api(
        "items/" + kind + (before ? "?before=" + before : ""),
      );
      setItems((prev) => {
        if (!prev || (!data.length && !before)) return data;
        const unique = new Map(prev.map((row) => [row.id, row]));
        for (const row of data) unique.set(row.id, row);
        return [...unique.values()].sort((a, b) => b.id - a.id);
      });
      setMore(data.length === 50);
      setError("");
    } catch (e) {
      setError(e.message);
    }
  }
  useEffect(() => {
    const stream = new EventSource("/api/events");
    stream.onopen = () => load();
    stream.onmessage = () => load();
    stream.onerror = () => setError(t("در حال اتصال مجدد…"));
    load();
    return () => stream.close();
  }, []);
  useEffect(() => {
    if (chat && follow.current)
      list.current.scrollTop = list.current.scrollHeight;
  }, [items]);
  const Icon = pages[kind][1];
  const older = more && (
    <button className="soft older" onClick={() => load(items.at(-1)?.id)}>
      {t("نمایش قدیمی‌ترها")}
    </button>
  );
  const form = (
    <Composer
      kind={kind}
      onSent={() => {
        follow.current = true;
        load();
      }}
    />
  );
  return (
    <div className={"timeline " + kind}>
      {!chat && form}
      {error && <div role="alert">{error}</div>}
      <div
        ref={list}
        className="thread"
        onScroll={(e) => {
          const el = e.currentTarget;
          follow.current =
            el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
      >
        {chat && older}
        {items === null ? (
          <div className="empty">{t("در حال بارگیری…")}</div>
        ) : items.length === 0 ? (
          <div className="empty">
            <Icon />
            <h2>{t(pages[kind][0])}</h2>
            <p>{t(pages[kind][2])}</p>
          </div>
        ) : (
          (chat ? [...items].reverse() : items).map((item) => (
            <Item
              key={item.id}
              {...{ user, kind, item }}
              like={async () => {
                try {
                  await api("like/" + item.id, {});
                  await load();
                } catch (e) {
                  setError(e.message);
                }
              }}
            />
          ))
        )}
        {!chat && older}
      </div>
      {chat && form}
    </div>
  );
}
export default function Hall({ user, onLogout, controls }) {
  const [kind, setKind] = useState("chat"),
    [mode, setMode] = useState(null),
    [code, setCode] = useState(""),
    [msg, setMsg] = useState("");
  const live = ["voice", "stream"].includes(kind);
  const connection = mode === "voice" ? "voice" : "stream";
  async function run(fn) {
    setMsg("");
    try {
      await fn();
    } catch (e) {
      setMsg(e.message);
    }
  }
  return (
    <div className="home">
      <aside>
        <div className="brand" dir="ltr">
          <img src="/mark.svg" alt="" />
          <span>
            Mamad<b>Tube</b>
          </span>
        </div>
        <nav>
          {Object.entries(pages).map(([id, [label, Icon]]) => (
            <button
              key={id}
              aria-current={kind === id ? "page" : undefined}
              onClick={() => {
                if (
                  mode &&
                  ["voice", "stream"].includes(id) &&
                  id !== connection
                ) {
                  setMsg(t("اول ارتباط فعلی رو قطع کن."));
                  setKind(connection);
                  return;
                }
                setMsg("");
                setKind(id);
              }}
            >
              <Icon />
              {t(label)}
              {mode && connection === id && <i />}
            </button>
          ))}
        </nav>
        <div className="profile">
          <span className="avatar">{user.name[0]}</span>
          <bdi>{user.name}</bdi>
        </div>
      </aside>
      <main>
        <div className="bar">
          <h1>{t(pages[kind][0])}</h1>
          {mode && !live && (
            <button className="soft" onClick={() => setKind(connection)}>
              {t("بازگشت به")} {t(pages[connection][0])}
            </button>
          )}
          {controls}
          {user.id === 1 && (
            <button
              className="icon"
              aria-label={t("دعوت از دوستان")}
              title={t("دعوت از دوستان")}
              onClick={() =>
                run(async () => setCode((await api("invite", {})).code))
              }
            >
              <UserPlus />
            </button>
          )}
          <button
            className="icon"
            title={t("خروج")}
            aria-label={t("خروج")}
            onClick={() =>
              run(async () => {
                await api("logout", {});
                onLogout();
              })
            }
          >
            <LogOut />
          </button>
        </div>
        {code && (
          <div className="invite">
            {t("کد یک‌بارمصرف ۲۴ ساعته")} <code>{code}</code>
            <button
              className="icon"
              aria-label={t("کپی کد")}
              onClick={() =>
                run(async () => {
                  await navigator.clipboard.writeText(code);
                  setMsg(t("کد کپی شد."));
                })
              }
            >
              <Copy />
            </button>
            <button
              className="icon"
              aria-label={t("بستن")}
              onClick={() => {
                setCode("");
                setMsg("");
              }}
            >
              <X />
            </button>
          </div>
        )}
        {msg && <p role="status">{msg}</p>}
        {!live && <Timeline key={kind} kind={kind} user={user} />}
        {(live || mode) && (
          <div className="room" hidden={!live}>
            <Suspense fallback={t("در حال بارگیری…")}>
              <Live
                key={mode ? connection : kind}
                kind={mode ? connection : kind}
                mode={mode}
                onMode={setMode}
              />
            </Suspense>
          </div>
        )}
      </main>
    </div>
  );
}
