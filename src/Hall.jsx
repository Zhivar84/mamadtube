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
  Eye,
  EyeOff,
  ChevronDown,
  ChevronLeft,
  LogOut,
  KeyRound,
  Check,
  Plus,
  UserPlus,
  Paperclip,
  Reply,
  Send,
  Heart,
  Download,
  FileText,
  X,
  Copy,
} from "lucide-react";
import { api, listen, fileUrl, storage } from "./api";
import "./inside.css";
import Landscape from "./Landscape";
import { ChatChoice, Contacts, Picker, useContacts } from "./ChatTools";
import { Dashboard, Member } from "./Dashboard";
import { SectionArt } from "./SectionArt";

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
function Quote({ name, text, clear }) {
  return (
    <div className="quote">
      <div>
        <strong>
          <bdi>{name}</bdi>
        </strong>
        <p dir="auto">{text || t("پیوست")}</p>
      </div>
      {clear && (
        <button type="button" aria-label={t("لغو پاسخ")} onClick={clear}>
          <X />
        </button>
      )}
    </div>
  );
}
function Composer({ kind, onSent, peer, reply, setReply }) {
  const [art, setArt] = useState(null);
  const field = useRef(null);
  useEffect(() => {
    if (reply) field.current?.focus();
  }, [reply]);
  function insert(icon) {
    const { selectionStart: start, selectionEnd: end } = field.current;
    const updated = text.slice(0, start) + icon + text.slice(end);
    if (updated.length > 4000) return;
    setText(updated);
    requestAnimationFrame(() => {
      field.current?.focus();
      field.current?.setSelectionRange(
        start + icon.length,
        start + icon.length,
      );
    });
  }
  const input = useRef(null);
  const [file, setFile] = useState(null),
    [text, setText] = useState(""),
    [percent, setPercent] = useState(null),
    [error, setError] = useState("");
  const busy = percent !== null;
  const upload = useRef(null);
  const needsFile = ["files", "videos"].includes(kind);
  function select(next) {
    setArt(null);
    setFile(next || null);
    upload.current = null;
    if (input.current) input.current.value = "";
    setError("");
  }
  async function send(e) {
    e?.preventDefault();
    if (busy) return;
    if (!art && !file && (needsFile || !text.trim())) {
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
      await api("items/" + kind, {
        body: text,
        file: upload.current?.id,
        peer: peer?.group ? undefined : peer?.id,
        group: peer?.group ? peer.id : undefined,
        art: art?.art,
        reply: reply?.id,
      });
      if (!input.current) return;
      select(null);
      setText("");
      setReply(null);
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
      {reply && (
        <Quote
          name={reply.name}
          text={reply.body}
          clear={() => setReply(null)}
        />
      )}
      {art && (
        <div className="attached">
          <img src={fileUrl(art)} alt={art.filename} />
          <button
            type="button"
            disabled={busy}
            aria-label={t("حذف پیوست")}
            onClick={() => setArt(null)}
          >
            <X />
          </button>
        </div>
      )}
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
        {kind === "chat" && (
          <Picker
            append={insert}
            disabled={busy}
            select={(item) => {
              select(null);
              setArt(item);
            }}
          />
        )}
        <textarea
          ref={field}
          rows={1}
          maxLength={4000}
          value={text}
          dir="auto"
          disabled={busy}
          placeholder={
            peer
              ? t(peer.group ? "پیام به گروه" : "پیام خصوصی به") +
                " " +
                peer.name
              : t(pages[kind][3])
          }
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
function Item({ item, kind, user, like, choose, setReply }) {
  const path = fileUrl(item);
  const time = new Date(item.created).toLocaleString(
    isEnglish() ? "en-US" : "fa-IR",
    { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" },
  );
  return (
    <article className={user.id === item.uid ? "mine" : ""}>
      <header>
        <span className="avatar">{item.name[0]}</span>
        {kind === "chat" && item.uid !== user.id ? (
          <button
            className="sender"
            onClick={() => choose({ id: item.uid, name: item.name })}
          >
            <bdi>{item.name}</bdi>
          </button>
        ) : (
          <bdi>{item.name}</bdi>
        )}
        <time>{time}</time>
        {kind === "chat" && (
          <button
            className="reply"
            aria-label={t("پاسخ")}
            onClick={() => setReply(item)}
          >
            <Reply />
          </button>
        )}
      </header>
      {item.reply && <Quote name={item.replyName} text={item.replyText} />}
      {item.art && (
        <img
          className={"sent-art " + item.style}
          src={path}
          alt={t(item.style === "gif" ? "گیف" : "ایموجی")}
        />
      )}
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
          <a href={fileUrl(item, true)} download={item.filename}>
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
function Timeline({ kind, user, revision, peer, choose }) {
  const [items, setItems] = useState(null),
    [error, setError] = useState(""),
    [more, setMore] = useState(false);
  const [reply, setReply] = useState(null);
  const list = useRef(null);
  const chat = kind === "chat";
  const follow = useRef(true);
  const latest = useRef(0);
  const loadedOlder = useRef(false);
  async function load(before) {
    const requestId = before ? null : ++latest.current;
    try {
      const query = new URLSearchParams();
      if (peer) query.set(peer.group ? "group" : "peer", peer.id);
      if (before) query.set("before", before);
      const data = await api("items/" + kind + (query.size ? "?" + query : ""));
      if (requestId !== latest.current && !before) return;
      setItems((prev) => {
        if (!prev || (!data.length && !before)) return data;
        const unique = new Map(prev.map((row) => [row.id, row]));
        for (const row of data) unique.set(row.id, row);
        return [...unique.values()].sort((a, b) => b.id - a.id);
      });
      if (before) loadedOlder.current = true;
      if (before || !loadedOlder.current) setMore(data.length === 50);
      setError("");
    } catch (e) {
      setError(e.message);
    }
  }
  useEffect(() => {
    load();
  }, [revision]);
  function followChat() {
    if (chat && follow.current && list.current)
      list.current.scrollTop = list.current.scrollHeight;
  }
  useEffect(followChat, [items]);

  const lastIncoming =
    peer && !peer.group && items?.find((i) => i.uid === peer.id)?.id;
  useEffect(() => {
    if (!lastIncoming) return;
    const mark = () => {
      if (!document.hidden)
        api("seen", { peer: peer.id, id: lastIncoming }).catch(() => {});
    };
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [lastIncoming, peer?.id]);
  const older = more && (
    <button className="soft older" onClick={() => load(items.at(-1)?.id)}>
      {t("نمایش قدیمی‌ترها")}
    </button>
  );
  const form = (
    <Composer
      peer={peer}
      reply={reply}
      setReply={setReply}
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
        onLoadCapture={followChat}
        onLoadedMetadata={followChat}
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
            <h2>{peer ? <bdi>{peer.name}</bdi> : t(pages[kind][0])}</h2>
            <p>
              {peer
                ? t(
                    peer.group
                      ? "فقط اعضای گروه پیام‌ها رو می‌بینن."
                      : "این گفت‌وگو بین شما دوتاست.",
                  )
                : t(pages[kind][2])}
            </p>
          </div>
        ) : (
          (chat ? [...items].reverse() : items).map((item) => (
            <Item
              key={item.id}
              {...{ user, kind, item, choose, setReply }}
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

const routes = {
  chat: pages.chat,
  posts: pages.posts,
  videos: pages.videos,
  home: ["خانه", House],
  files: pages.files,
  stream: pages.stream,
  voice: pages.voice,
};
function Sheet({
  peer,
  contacts,
  choose,
  retry,
  page,
  open,
  user,
  online,
  logout,
  shareArea,
  toggleArea,
}) {
  const dialog = useRef(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [done, setDone] = useState(false);
  const [code, setCode] = useState("");
  const [permanent, setPermanent] = useState(false),
    [custom, setCustom] = useState(""),
    [issued, setIssued] = useState([]),
    [revoking, confirmRevoke] = useState(null);
  useEffect(() => {
    if (page !== "invite" || !permanent) return;
    let active = true;
    api("invites")
      .then((rows) => {
        if (active) setIssued(rows);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [page, permanent, code]);
  function clearInvite() {
    setCode("");
    setDone(false);
    setError("");
    confirmRevoke(null);
  }
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  const [groups, setGroups] = useState(null);
  const [search, filter] = useState("");
  const [existing, setExisting] = useState(null);
  useEffect(() => {
    if (page === "add")
      api("groups/" + peer.id + "/members")
        .then(setExisting)
        .catch((e) => setError(e.message));
  }, [page, peer]);
  const available =
    page === "add"
      ? contacts?.length && existing
        ? contacts.filter((c) => !existing.includes(c.id))
        : []
      : contacts;
  const matches = groups?.filter((g) =>
    g.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  useEffect(() => {
    if (page === "groups")
      api("groups")
        .then(setGroups)
        .catch((e) => setError(e.message));
  }, [page, contacts]);
  const title = {
    add: "افزودن عضو",
    groups: "گروه‌ها",
    create: "ساخت گروه",
    newchat: "گفت‌وگوی جدید",
    contacts: "چت خصوصی",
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
            {action(<UserPlus />, "دعوت از دوستان", () => open("invite"))}
            <button
              type="button"
              className="action"
              role="switch"
              aria-checked={shareArea}
              onClick={toggleArea}
            >
              {shareArea ? <Eye /> : <EyeOff />}
              {t("نمایش بخش فعلی به اعضا")}
              <span className="switch-track" />
            </button>
            {action(<KeyRound />, "تغییر رمز", () => open("password"))}
            {action(<LogOut />, "خروج", () => run(logout))}
          </>
        )}
        {page === "newchat" && (
          <>
            {action(<UserPlus />, "چت خصوصی", () => open("contacts"))}
            {action(<Plus />, "ساخت گروه", () => open("create"))}
          </>
        )}
        {page === "groups" && (
          <>
            {action(<Plus />, "ساخت گروه", () => open("create"))}
            {groups?.length > 1 && (
              <input
                type="search"
                placeholder={t("جست‌وجوی گروه")}
                value={search}
                onChange={(e) => filter(e.target.value)}
              />
            )}
            {groups === null && !error && <p>{t("در حال بارگیری…")}</p>}
            {matches?.length === 0 && (
              <p>
                {t(
                  groups.length
                    ? "گروهی پیدا نشد"
                    : "هنوز عضو گروهی نیستی. از بالا یکی بساز.",
                )}
              </p>
            )}
            {matches?.map((g) => (
              <button
                key={g.id}
                aria-current={
                  peer?.group && g.id === peer.id ? "true" : undefined
                }
                className="action group-option"
                onClick={() => choose({ ...g, group: true })}
              >
                <span className="avatar">{g.name[0]}</span>
                <bdi>{g.name}</bdi>
                <small>
                  {g.total.toLocaleString(isEnglish() ? "en" : "fa")} {t("عضو")}
                </small>
              </button>
            ))}
          </>
        )}
        {(page === "create" || page === "add") && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              run(async () => {
                if (page === "add") {
                  if (!data.has("ids"))
                    throw new Error(t("اعضای گروه رو انتخاب کن"));
                  await api("groups/" + peer.id + "/add", {
                    ids: data.getAll("ids").map(Number),
                  });
                  open(null);
                  return;
                }
                const group = await api("groups", {
                  name: data.get("name"),
                  ids: data.getAll("ids").map(Number),
                });
                choose({ ...group, group: true });
              });
            }}
          >
            {page === "create" ? (
              <input
                name="name"
                required
                maxLength={60}
                placeholder={t("نام گروه")}
              />
            ) : (
              <p>{t("اعضای جدید پیام‌های قبلی گروه رو هم می‌بینن.")}</p>
            )}
            <p>{t("اعضای گروه رو انتخاب کن")}</p>
            {page === "add" && existing === null && !error ? (
              <p>{t("در حال بارگیری…")}</p>
            ) : page === "add" && contacts?.length && !available.length ? (
              <p>{t("همهٔ اعضا توی گروه هستن.")}</p>
            ) : available?.length ? (
              available.map((c) => (
                <label key={c.id} className="action pick-member">
                  <input type="checkbox" name="ids" value={c.id} />
                  <bdi>{c.name}</bdi>
                </label>
              ))
            ) : (
              <button
                type="button"
                className="soft"
                onClick={() => open("invite")}
              >
                {t("دعوت از دوستان")}
              </button>
            )}
            <button
              disabled={busy || (page === "add" && !available?.length)}
              className="primary"
            >
              {t(page === "add" ? "افزودن عضو" : "ساخت گروه")}
            </button>
          </form>
        )}
        {page === "contacts" && (
          <Contacts {...{ contacts, choose, open, online, retry }} />
        )}
        {page === "people" && (
          <div className="roster">
            {online?.map((person) => (
              <Member
                key={person.id}
                person={person}
                user={user}
                choose={choose}
              />
            ))}
          </div>
        )}
        {page === "invite" && (
          <>
            <div className="invite-types">
              {[false, true].map((value) => (
                <button
                  type="button"
                  className="soft"
                  key={String(value)}
                  aria-pressed={permanent === value}
                  disabled={busy}
                  onClick={() => {
                    if (value !== permanent) {
                      clearInvite();
                      setPermanent(value);
                    }
                  }}
                >
                  {t(value ? "دائمی" : "۲۴ ساعته")}
                </button>
              ))}
            </div>
            <p>
              {t(
                permanent
                  ? "این کد تا وقتی لغوش کنی، برای عضویت افراد مختلف کار می‌کنه."
                  : "این کد فقط یک بار و تا ۲۴ ساعت قابل استفاده است.",
              )}
            </p>
            {permanent && !code && (
              <label>
                {t("کد دلخواه (اختیاری)")}
                <input
                  name="customInvite"
                  disabled={busy}
                  dir="auto"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={custom}
                  onChange={(e) => {
                    setCustom(e.target.value);
                    setError("");
                  }}
                  placeholder={t("خالی بذار تا کد تصادفی ساخته بشه")}
                />
                <small>
                  {t(
                    "۴ تا ۶۴ نویسه از حروف، اعداد، نقطه، خط تیره و زیرخط. حدس زدنش سخت باشه.",
                  )}
                </small>
              </label>
            )}
            {code && (
              <div className="invite">
                <code dir="auto">{code}</code>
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
                  if (permanent && code) {
                    clearInvite();
                    setCustom("");
                    return;
                  }
                  setCode(
                    (
                      await api("invite", {
                        permanent,
                        custom: permanent ? custom : "",
                      })
                    ).code,
                  );
                  setDone(false);
                })
              }
            >
              <UserPlus />
              {t(code ? "کد جدید بساز" : "کد دعوت بساز")}
            </button>
            {permanent && issued.length > 0 && (
              <details className="permanent-list">
                <summary>
                  {t("مدیریت کدهای دائمی")} ({issued.length})
                </summary>
                {issued.map(({ reference, hint, created }) => (
                  <div key={reference}>
                    <bdi dir="ltr">•••{hint}</bdi>
                    <small>
                      {new Date(created).toLocaleString(
                        isEnglish() ? "en" : "fa-IR",
                        { dateStyle: "short", timeStyle: "short" },
                      )}
                    </small>
                    <button
                      className="soft leave"
                      disabled={busy}
                      onClick={() => {
                        if (revoking !== reference) {
                          confirmRevoke(reference);
                          return;
                        }
                        run(async () => {
                          await api("invites/" + reference + "/revoke", {});
                          setIssued((rows) =>
                            rows.filter((r) => r.reference !== reference),
                          );
                          clearInvite();
                          setCustom("");
                        });
                      }}
                    >
                      {t(revoking === reference ? "تأیید لغو" : "لغو کد")}
                    </button>
                    {revoking === reference && (
                      <button
                        className="icon"
                        aria-label={t("انصراف")}
                        onClick={() => confirmRevoke(null)}
                      >
                        <X />
                      </button>
                    )}
                  </div>
                ))}
              </details>
            )}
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
  const [peer, setPeer] = useState(null);
  const contacts = useContacts(revision);
  const [myGroups, setMyGroups] = useState([]);
  useEffect(() => {
    if (kind !== "chat" || !peer?.group) return;
    let active = true;
    api("groups")
      .then((data) => {
        if (active) setMyGroups(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [kind, peer, revision]);
  const unread = contacts ? contacts.reduce((sum, p) => sum + p.unread, 0) : 0;
  function choose(person) {
    open(null);
    go("chat", person);
  }
  const live = kind === "stream" || kind === "voice";
  const connection = mode === "voice" ? "voice" : "stream";
  const home = kind === "home";
  const preference = "mt-area-" + user.id;
  const [shareArea, setShareArea] = useState(
    () => storage.getItem(preference) !== "hidden",
  );
  function toggleArea() {
    storage.setItem(preference, shareArea ? "hidden" : "visible");
    setShareArea(!shareArea);
  }
  useEffect(() => {
    function sync(event) {
      if (event.key === preference || event.key === null)
        setShareArea(storage.getItem(preference) !== "hidden");
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [preference]);
  const area = shareArea ? (mode === "voice" ? "call" : mode || kind) : "";

  useEffect(() => {
    return listen(area, setOnline, () => setRevision((v) => v + 1));
  }, [area]);
  function go(id, person = null) {
    if (id === "chat") setPeer(person);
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
    <div className={"home " + (home ? "scenic" : "interior")}>
      {home && <Landscape />}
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
          peer={peer}
          choose={choose}
          contacts={contacts}
          retry={() => setRevision((v) => v + 1)}
          key={sheet}
          page={sheet}
          open={open}
          user={user}
          online={online}
          logout={logout}
          shareArea={shareArea}
          toggleArea={toggleArea}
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
            {kind === "chat" ? (
              <ChatChoice {...{ choose, peer, open, unread }} />
            ) : (
              <h1>{t(pages[kind][0])}</h1>
            )}
            {kind === "chat" && (
              <button
                className="icon new-chat"
                aria-label={t("گفت‌وگوی جدید")}
                onClick={() => open("newchat")}
              >
                <Plus />
              </button>
            )}
          </div>
        )}
        {kind === "chat" && peer && (
          <div className="thread-info">
            <button
              className="thread-title"
              onClick={() => open(peer.group ? "groups" : "contacts")}
            >
              {t(peer.group ? "گروهی" : "خصوصی")} · <bdi>{peer.name}</bdi>{" "}
              <ChevronDown />
            </button>
            {peer.group && peer.owner === user.id && (
              <button aria-label={t("افزودن عضو")} onClick={() => open("add")}>
                <UserPlus />
              </button>
            )}
          </div>
        )}
        {kind === "chat" && peer?.group && myGroups.length > 1 && (
          <div className="switch-groups">
            {myGroups.map((g) => (
              <button
                key={g.id}
                aria-pressed={g.id === peer.id}
                onClick={() => choose({ ...g, group: true })}
              >
                <bdi>{g.name}</bdi>
              </button>
            ))}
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
          <Dashboard
            choose={choose}
            user={user}
            online={online}
            open={open}
            go={go}
            revision={revision}
          />
        ) : (
          !live && (
            <Timeline
              key={
                kind +
                (kind === "chat"
                  ? (peer?.group ? "g" : "u") + (peer?.id || 0)
                  : "")
              }
              kind={kind}
              user={user}
              revision={revision}
              peer={kind === "chat" ? peer : null}
              choose={choose}
            />
          )
        )}
        {(live || mode) && (
          <div className="room" hidden={!live}>
            <Suspense fallback={t("در حال بارگیری…")}>
              <Live
                user={user}
                revision={revision}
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
            onClick={() => {
              if (kind !== id) go(id);
            }}
          >
            <Icon />
            {id === "chat" && unread > 0 && <em>{unread}</em>}
            <span>{t(name)}</span>
            {mode && connection === id && <i className="connected" />}
          </button>
        ))}
      </nav>
    </div>
  );
}
