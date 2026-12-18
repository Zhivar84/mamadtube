import { t, isEnglish } from "./i18n";
import React, { useEffect, useRef, useState, lazy, Suspense } from "react";
import {
  MessageCircleMore,
  LayoutGrid,
  Clapperboard,
  Folder,
  Radio,
  Headphones,
  House,
  ArrowUpRight,
  ChevronDown,
  ChevronLeft,
  LogOut,
  KeyRound,
  Check,
  UsersRound,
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
import { SectionArt, tileColors } from "./SectionArt";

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
    if (input.current) input.current.value = "";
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
      if (!input.current) return;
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
function Timeline({ kind, user, revision }) {
  const [items, setItems] = useState(null),
    [error, setError] = useState(""),
    [more, setMore] = useState(false);
  const list = useRef(null);
  const chat = kind === "chat";
  const follow = useRef(true);
  const latest = useRef(0);
  async function load(before) {
    const requestId = ++latest.current;
    try {
      const data = await api(
        "items/" + kind + (before ? "?before=" + before : ""),
      );
      if (requestId !== latest.current && !before) return;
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
    load();
  }, [revision]);
  useEffect(() => {
    if (chat && follow.current)
      list.current.scrollTop = list.current.scrollHeight;
  }, [items]);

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
            <SectionArt kind={kind} />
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

const routes = { home: ["خانه", House], ...pages };
function followPointer(event) {
  if (event.pointerType !== "mouse") return;
  const tile = event.currentTarget;
  const bounds = tile.getBoundingClientRect();
  const x = (event.clientX - bounds.left) / bounds.width;
  const y = (event.clientY - bounds.top) / bounds.height;
  tile.style.setProperty("--x", x * 100 + "%");
  tile.style.setProperty("--y", y * 100 + "%");
  tile.style.setProperty("--rx", (0.5 - y) * 8 + "deg");
  tile.style.setProperty("--ry", (x - 0.5) * 8 + "deg");
}
function Dashboard({ user, online, open, go }) {
  const locale = isEnglish() ? "en-US" : "fa-IR";
  const today = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date());
  return (
    <section className="launchpad">
      <div className="welcome">
        <div>
          <h1>
            {t("سلام،")} <bdi>{user.name}</bdi>
          </h1>
          <p>{today}</p>
        </div>
        <button
          className="presence"
          onClick={() => open("people")}
          disabled={!online}
        >
          <i className={online ? "connected" : ""} />
          {online
            ? online.length.toLocaleString(locale) + " " + t("آنلاین")
            : t("در حال اتصال")}
        </button>
      </div>
      <div className="tiles">
        {Object.entries(pages).map(([id, [label]]) => (
          <button
            key={id}
            className="tile"
            data-kind={id}
            style={{ "--rgb": tileColors[id] }}
            onClick={() => go(id)}
            onPointerMove={followPointer}
          >
            <SectionArt kind={id} />
            <span className="caption">
              {t(label)}
              <span className="jump">
                <ArrowUpRight />
              </span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
function Sheet({ page, open, user, online, logout }) {
  const dialog = useRef(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [done, setDone] = useState(false);
  const [code, setCode] = useState("");
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  const title = {
    account: "حساب کاربری",
    invite: "دعوت از دوستان",
    password: "تغییر رمز",
    people: "اعضای آنلاین",
  }[page];
  async function run(task) {
    setError("");
    setBusy(true);
    try {
      await task();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  function changePassword(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    run(async () => {
      await api("password", data);
      setDone(true);
    });
  }
  const action = (icon, title, fn) => (
    <button className="action" disabled={busy} onClick={fn}>
      {icon}
      {t(title)}
      <ChevronLeft className="next" />
    </button>
  );
  return (
    <dialog
      ref={dialog}
      className="sheet"
      onCancel={() => open(null)}
      onClick={(event) => {
        if (event.target === event.currentTarget) open(null);
      }}
      aria-labelledby="sheet-title"
    >
      <div className="sheet-body">
        <div className="sheet-header">
          <h2 id="sheet-title">{t(title)}</h2>
          <button
            className="icon"
            aria-label={t("بستن")}
            onClick={() => open(null)}
          >
            <X />
          </button>
        </div>
        {page === "account" && (
          <>
            <div className="identity">
              <span className="avatar">{user.name[0]}</span>
              <bdi>{user.name}</bdi>
              <small>{t(user.isAdmin ? "مدیر" : "عضو")}</small>
            </div>
            {!!user.isAdmin &&
              action(<UserPlus />, "دعوت از دوستان", () => open("invite"))}
            {action(<KeyRound />, "تغییر رمز", () => open("password"))}
            {action(<LogOut />, "خروج", () => run(logout))}
          </>
        )}
        {page === "people" && (
          <div className="roster">
            {online?.map((name) => (
              <div className="identity" key={name}>
                <span className="avatar">{name[0]}</span>
                <bdi>{name}</bdi>
                {name === user.name && t("(تو)")}
                <i className="connected" />
              </div>
            ))}
          </div>
        )}
        {page === "invite" && (
          <>
            <p>{t("این کد فقط یک بار و تا ۲۴ ساعت قابل استفاده است.")}</p>
            {code && (
              <div className="invite">
                <code dir="ltr">{code}</code>
                <button
                  className="icon"
                  aria-label={t("کپی کد")}
                  onClick={() =>
                    run(async () => {
                      await navigator.clipboard.writeText(code);
                      setDone(true);
                    })
                  }
                >
                  {done ? <Check /> : <Copy />}
                </button>
              </div>
            )}
            {done && <p role="status">{t("کد کپی شد.")}</p>}
            <button
              disabled={busy}
              className="primary"
              onClick={() =>
                run(async () => {
                  setCode((await api("invite", {})).code);
                  setDone(false);
                })
              }
            >
              <UserPlus />
              {t(code ? "کد جدید بساز" : "کد دعوت بساز")}
            </button>
          </>
        )}
        {page === "password" &&
          (done ? (
            <p role="status">{t("رمز عوض شد و نشست‌های دیگر بسته شدند.")}</p>
          ) : (
            <form onSubmit={changePassword}>
              <input
                hidden
                readOnly
                autoComplete="username"
                value={user.name}
              />
              <label>
                {t("رمز فعلی")}
                <input
                  type="password"
                  autoComplete="current-password"
                  name="current"
                  required
                  maxLength={128}
                  placeholder={t("رمز فعلی را وارد کن")}
                />
              </label>
              <label>
                {t("رمز جدید")}
                <input
                  type="password"
                  autoComplete="new-password"
                  name="password"
                  required
                  minLength={8}
                  maxLength={128}
                  placeholder={t("حداقل ۸ نویسه")}
                />
              </label>
              <button disabled={busy} className="primary">
                {t("ثبت رمز جدید")}
              </button>
            </form>
          ))}
        {error && <div role="alert">{error}</div>}
      </div>
    </dialog>
  );
}

export default function Hall({ user, onLogout, controls }) {
  const [kind, setKind] = useState("home"),
    [mode, setMode] = useState(null);
  const [sheet, open] = useState(null),
    [online, setOnline] = useState(null);
  const [revision, setRevision] = useState(0),
    [msg, setMsg] = useState("");
  const live = kind === "stream" || kind === "voice";
  const connection = mode === "voice" ? "voice" : "stream";
  const home = kind === "home";
  useEffect(() => {
    const stream = new EventSource("/api/events");
    stream.onmessage = () => setRevision((v) => v + 1);
    stream.addEventListener("presence", (e) => setOnline(JSON.parse(e.data)));
    stream.onopen = () => setRevision((v) => v + 1);
    stream.onerror = () => {
      setOnline(null);
      api("me")
        .then((result) => {
          if (!result) onLogout();
        })
        .catch(() => {});
    };
    return () => stream.close();
  }, []);
  function go(id) {
    if (mode && (id === "voice" || id === "stream") && id !== connection) {
      setMsg("اول ارتباط فعلی رو قطع کن.");
      setKind(connection);
      return;
    }
    setMsg("");
    setKind(id);
  }
  async function logout() {
    await api("logout", {});
    onLogout();
  }
  return (
    <div className="home">
      <header className="mast" dir="ltr">
        <button
          className="brand"
          aria-label={t("رفتن به خانه")}
          onClick={() => go("home")}
        >
          <img src="/mark.svg" alt="" />
          <span>
            Mamad<b>Tube</b>
          </span>
        </button>
        {controls}
        <button
          className="account"
          aria-label={t("حساب کاربری")}
          aria-haspopup="dialog"
          onClick={() => open("account")}
        >
          <span className="avatar">{user.name[0]}</span>
          <bdi>{user.name}</bdi>
          <ChevronDown />
        </button>
      </header>
      {sheet && (
        <Sheet
          key={sheet}
          page={sheet}
          open={open}
          user={user}
          online={online}
          logout={logout}
        />
      )}
      <main>
        {!home && (
          <div className="section-title">
            <button
              className="icon"
              aria-label={t("برگشت")}
              onClick={() => go("home")}
            >
              <ChevronLeft />
            </button>
            <h1>{t(pages[kind][0])}</h1>
            {kind === "chat" && (
              <button className="soft" onClick={() => open("people")}>
                <UsersRound />
                {(online?.length ?? 0).toLocaleString(
                  isEnglish() ? "en-US" : "fa-IR",
                )}
              </button>
            )}
          </div>
        )}
        {msg && mode && <p role="status">{t(msg)}</p>}
        {mode && !live && (
          <button className="resume" onClick={() => go(connection)}>
            <i className="connected" />
            {t("بازگشت به")} {t(pages[connection][0])}
          </button>
        )}
        {home ? (
          <Dashboard user={user} online={online} open={open} go={go} />
        ) : (
          !live && (
            <Timeline key={kind} kind={kind} user={user} revision={revision} />
          )
        )}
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
      <nav className="dock" aria-label={t("ناوبری اصلی")}>
        {Object.entries(routes).map(([id, [name, Icon]]) => (
          <button
            key={id}
            aria-label={t(name)}
            aria-current={id === kind ? "page" : undefined}
            onClick={() => go(id)}
          >
            <Icon />
            <span>{t(name)}</span>
            {mode && connection === id && <i className="connected" />}
          </button>
        ))}
      </nav>
    </div>
  );
}
