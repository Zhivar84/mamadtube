import React, { useEffect, useRef, useState } from "react";
import {
  LockKeyhole,
  MessagesSquare,
  Plus,
  Smile,
  UserRound,
  UsersRound,
  X,
} from "lucide-react";
import { api, fileUrl } from "./api";
import { t } from "./i18n";
import { Avatar, displayLabel } from "./Avatar";
import "./chat.css";

export function useContacts(revision) {
  const [people, set] = useState(null);
  useEffect(() => {
    let active = true;
    api("contacts")
      .then((data) => {
        if (active) set(data);
      })
      .catch(() => {
        if (active) set(false);
      });
    return () => {
      active = false;
    };
  }, [revision]);
  return people;
}
export function ChatChoice({ peer, choose, open, unread }) {
  return (
    <div className="conversation">
      <button
        className="channel"
        aria-pressed={!peer}
        onClick={() => choose(null)}
      >
        {t("عمومی")}
      </button>
      <button
        className="channel"
        aria-pressed={!!peer?.group}
        onClick={() => open("groups")}
      >
        <UsersRound />
        {t("گروهی")}
      </button>
      <button
        className="channel"
        aria-pressed={!!peer && !peer.group}
        onClick={() => open("contacts")}
      >
        <LockKeyhole />
        {t("خصوصی")}
        {unread > 0 && <em>{unread}</em>}
      </button>
    </div>
  );
}
export function Contacts({ contacts, choose, viewProfile, open, online, retry }) {
  if (contacts === false)
    return (
      <button className="soft" onClick={retry}>
        {t("تلاش دوباره")}
      </button>
    );
  if (!contacts) return <p>{t("در حال بارگیری…")}</p>;
  if (!contacts.length)
    return (
      <button className="soft" onClick={() => open("invite")}>
        <Plus />
        {t("دعوت از دوستان")}
      </button>
    );
  return (
    <div className="roster">
      {contacts.map((person) => (
        <div className="contact-row" key={person.id}>
          <button
            type="button"
            className="action contact"
            onClick={() => choose(person)}
          >
            <Avatar person={person} />
            <bdi>{displayLabel(person)}</bdi>
            {online?.some((p) => p.id === person.id) && (
              <i className="connected" />
            )}
            {person.unread > 0 && <em>{person.unread}</em>}
            <MessagesSquare />
          </button>
          {viewProfile && (
            <button
              type="button"
              className="icon profile-btn"
              aria-label={t("مشاهده پروفایل") + " " + displayLabel(person)}
              onClick={() => viewProfile(person.id)}
            >
              <UserRound />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

const emoji =
  "😀 😄 😂 🤣 😊 😍 🥰 😎 🤩 😘 🥹 🥲 😉 😌 😇 😋 😝 🤔 🫡 🤫 🫠 😴 🤯 😭 😢 🥺 😡 😱 🤗 🙃 😅 🤝 👍 👎 🙏 👋 🤌 👌 ✌️ 👀 💪 👏 🫶 ❤️ 💜 🖤 💛 💔 💯 🔥 🎉 ✨ 🥳 🌹 🌙 ⭐ 🐱 🐶 🍕 ☕ 🎮 🎵 🚀 👑".split(
    " ",
  );
export function Picker({ append, select, disabled }) {
  const ref = useRef(null),
    input = useRef(null);
  const [mode, setMode] = useState("standard"),
    [items, setItems] = useState([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const modes = { standard: "ایموجی", emoji: "شخصی", gif: "گیف" };
  async function show() {
    ref.current.showModal();
    setError("");
    try {
      setItems(await api("library"));
    } catch (e) {
      setError(e.message);
    }
  }
  async function add(e) {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      const url = URL.createObjectURL(file);
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
      } catch {
        throw new Error(t("فایل مناسب را انتخاب کن."));
      } finally {
        URL.revokeObjectURL(url);
      }
      const { id, chunk } = await api("upload", {
        filename: file.name,
        mime: file.type,
        size: file.size,
      });
      let offset = 0;
      while (offset < file.size) {
        const result = await api(
          "upload/" + id + "?offset=" + offset,
          file.slice(offset, offset + chunk),
          "PUT",
        );
        offset = result.offset;
      }
      const item = await api("library", { file: id, style: mode });
      setItems((list) => [item, ...list]);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        className="icon picker-toggle"
        type="button"
        disabled={disabled}
        onClick={show}
        aria-label={t("ایموجی و گیف")}
      >
        <Smile />
      </button>
      <dialog
        className="sheet picker"
        ref={ref}
        aria-label={t("ایموجی و گیف")}
        onClick={(e) => {
          if (e.target === e.currentTarget) ref.current.close();
        }}
      >
        <div className="sheet-body">
          <div className="picker-tabs">
            {Object.entries(modes).map(([id, title]) => (
              <button
                type="button"
                key={id}
                disabled={busy}
                aria-pressed={mode === id}
                onClick={() => {
                  setMode(id);
                  setError("");
                }}
              >
                {t(title)}
              </button>
            ))}
            <button
              type="button"
              className="icon"
              aria-label={t("بستن")}
              onClick={() => ref.current.close()}
            >
              <X />
            </button>
          </div>
          {mode === "standard" ? (
            <div className="emoji-grid">
              {emoji.map((icon) => (
                <button
                  type="button"
                  key={icon}
                  onClick={() => {
                    ref.current.close();
                    append(icon);
                  }}
                >
                  {icon}
                </button>
              ))}
            </div>
          ) : (
            <>
              <div className={"emoji-grid " + mode}>
                {items
                  .filter((item) => item.style === mode)
                  .map((item) => (
                    <button
                      key={item.art}
                      type="button"
                      onClick={() => {
                        ref.current.close();
                        select(item);
                      }}
                    >
                      <img src={fileUrl(item)} alt={item.filename} />
                    </button>
                  ))}
              </div>
              <input
                type="file"
                ref={input}
                hidden
                accept={
                  mode === "gif"
                    ? "image/gif"
                    : "image/png,image/webp,image/gif,image/jpeg"
                }
                onChange={add}
              />
              <button
                className="soft"
                disabled={busy}
                type="button"
                onClick={() => input.current.click()}
              >
                <Plus />
                {t(
                  busy
                    ? "کمی صبر کن…"
                    : mode === "gif"
                      ? "افزودن گیف"
                      : "افزودن ایموجی",
                )}
              </button>
              <p>
                {t(
                  "فقط خودت این مجموعه رو می‌بینی. برای ارسال، یک تصویر انتخاب کن.",
                )}
              </p>
            </>
          )}
          {error && <div role="alert">{error}</div>}
        </div>
      </dialog>
    </>
  );
}
