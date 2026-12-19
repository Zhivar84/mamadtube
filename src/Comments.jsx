import React, { useEffect, useRef, useState } from "react";
import {
  Download,
  Heart,
  MessageSquare,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { api, fileUrl } from "./api";
import { isEnglish, t } from "./i18n";
import { Avatar, displayLabel } from "./Avatar";

function formatBytes(n) {
  const level = Math.min(4, Math.floor(Math.log(Math.max(1, n)) / Math.log(1024)));
  return (
    (n / 1024 ** level).toFixed(level ? 1 : 0) +
    " " +
    ["B", "KB", "MB", "GB", "TB"][level]
  );
}

export function MediaModal({
  item,
  revision,
  onClose,
  onLike,
  onCommentCount,
  viewProfile,
}) {
  const dialog = useRef(null);
  const [comments, setComments] = useState(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmDel, setConfirmDel] = useState(null);
  const listRef = useRef(null);

  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);

  useEffect(() => {
    let active = true;
    api("items/" + item.id + "/comments")
      .then((rows) => {
        if (active) {
          setComments(rows);
          setError("");
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [item.id, revision]);

  async function submit(e) {
    e.preventDefault();
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await api("items/" + item.id + "/comments", { body });
      setComments((prev) => [...(prev || []), res.comment]);
      setDraft("");
      onCommentCount?.(item.id, res.comments);
      requestAnimationFrame(() => {
        if (listRef.current)
          listRef.current.scrollTop = listRef.current.scrollHeight;
      });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function removeComment(commentId) {
    try {
      const res = await api("comments/" + commentId + "/delete", {});
      setComments((prev) => (prev ? prev.filter((c) => c.id !== commentId) : prev));
      setConfirmDel(null);
      onCommentCount?.(item.id, res.comments);
      setError("");
    } catch (e) {
      setError(e.message);
    }
  }

  const locale = isEnglish() ? "en-US" : "fa-IR";
  const path = fileUrl(item);
  const time = new Date(item.created).toLocaleString(locale, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <dialog
      ref={dialog}
      className="sheet media-modal"
      aria-labelledby="media-modal-title"
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="media-modal-inner">
        <div className="media-modal-top">
          <button
            type="button"
            className="sender-wrap"
            onClick={() => {
              onClose();
              viewProfile(item.uid);
            }}
          >
            <Avatar person={item} />
            <div>
              <strong id="media-modal-title">
                <bdi>{displayLabel(item)}</bdi>
              </strong>
              <small className="article-time">{time}</small>
            </div>
          </button>
          <button
            type="button"
            className="icon"
            aria-label={t("بستن")}
            onClick={onClose}
          >
            <X />
          </button>
        </div>

        <div className="media-modal-grid">
          <div className="media-modal-content">
            {item.file &&
              (item.mime.startsWith("video/") ? (
                <video controls playsInline preload="metadata" src={path} />
              ) : item.mime.startsWith("image/") ? (
                <img src={path} alt={item.filename} />
              ) : item.mime.startsWith("audio/") ? (
                <audio controls preload="none" src={path} />
              ) : null)}
            {item.body && (
              <p className="media-modal-body" dir="auto">
                {item.body}
              </p>
            )}
            <div className="media-modal-actions">
              <button
                type="button"
                className={"soft like-pill" + (item.liked ? " pressed" : "")}
                aria-pressed={!!item.liked}
                onClick={() => onLike(item)}
              >
                <Heart />
                {item.likes.toLocaleString(locale)}
              </button>
              <span className="soft comment-pill">
                <MessageSquare />
                {(comments ? comments.length : item.comments || 0).toLocaleString(locale)}
              </span>
              {item.file && (
                <a
                  className="soft dl-pill"
                  href={fileUrl(item, true)}
                  download={item.filename}
                >
                  <Download />
                  <bdi>{item.filename}</bdi>
                  <small dir="ltr">{formatBytes(item.size)}</small>
                </a>
              )}
            </div>
          </div>

          <aside className="media-modal-comments">
            <h3>
              <MessageSquare />
              {t("دیدگاه‌ها")} (
              {(comments ? comments.length : item.comments || 0).toLocaleString(
                locale,
              )}
              )
            </h3>
            <div className="comments-list" ref={listRef}>
              {comments === null && !error ? (
                <p className="comments-empty">{t("در حال بارگیری…")}</p>
              ) : comments?.length === 0 ? (
                <p className="comments-empty">{t("هنوز دیدگاهی ثبت نشده.")}</p>
              ) : (
                comments?.map((c) => (
                  <div className="comment-row" key={c.id}>
                    <button
                      type="button"
                      className="comment-avatar-btn"
                      aria-label={t("مشاهده پروفایل") + " " + displayLabel(c)}
                      onClick={() => {
                        onClose();
                        viewProfile(c.uid);
                      }}
                    >
                      <Avatar person={c} />
                    </button>
                    <div className="comment-body">
                      <div className="comment-meta">
                        <bdi>{displayLabel(c)}</bdi>
                        <time>
                          {new Date(c.created).toLocaleString(locale, {
                            month: "short",
                            day: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </time>
                        {c.canDelete &&
                          (confirmDel === c.id ? (
                            <span className="comment-del-confirm">
                              <button
                                type="button"
                                className="confirm-del"
                                onClick={() => removeComment(c.id)}
                              >
                                {t("تأیید حذف")}
                              </button>
                              <button
                                type="button"
                                aria-label={t("انصراف")}
                                onClick={() => setConfirmDel(null)}
                              >
                                <X />
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="comment-del-btn"
                              aria-label={t("حذف دیدگاه")}
                              onClick={() => setConfirmDel(c.id)}
                            >
                              <Trash2 />
                            </button>
                          ))}
                      </div>
                      <p dir="auto">{c.body}</p>
                    </div>
                  </div>
                ))
              )}
            </div>
            {error && <div role="alert">{error}</div>}
            <form className="comment-form" onSubmit={submit}>
              <input
                type="text"
                maxLength={1000}
                dir="auto"
                disabled={busy}
                value={draft}
                placeholder={t("اولین دیدگاه رو بنویس…")}
                onChange={(e) => setDraft(e.target.value)}
              />
              <button
                type="submit"
                className="primary"
                disabled={busy || !draft.trim()}
                aria-label={t("ارسال دیدگاه")}
              >
                <Send />
              </button>
            </form>
          </aside>
        </div>
      </div>
    </dialog>
  );
}
