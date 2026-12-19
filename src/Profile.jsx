import React, { useEffect, useRef, useState } from "react";
import {
  Camera,
  Check,
  KeyRound,
  LayoutGrid,
  Clapperboard,
  Folder,
  MessageCircleMore,
  Trash2,
  UserPlus,
} from "lucide-react";
import { api } from "./api";
import { t, isEnglish } from "./i18n";
import { Avatar, displayLabel } from "./Avatar";
import "./profile.css";

const areaLabels = {
  home: "در خانه",
  chat: "در بخش گفت‌وگو",
  posts: "در بخش پست‌ها",
  videos: "در بخش ویدیوها",
  files: "در بخش فایل‌ها",
  stream: "در بخش استریم",
  voice: "در بخش ویس",
  call: "در تماس صوتی",
  broadcast: "در حال پخش زنده",
  watch: "در حال تماشای پخش",
};

const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

export function Profile({ user, targetId, onUser, choose, open }) {
  const isSelf = !targetId || targetId === user.id;
  const id = isSelf ? user.id : targetId;
  const [profile, setProfile] = useState(isSelf ? user : null);
  const [displayName, setDisplayName] = useState(user.displayName || "");
  const [bio, setBio] = useState(user.bio || "");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const input = useRef(null);

  useEffect(() => {
    let active = true;
    setError("");
    setSaved(false);
    api("profile/" + id)
      .then((data) => {
        if (!active) return;
        setProfile(data);
        if (isSelf) {
          setDisplayName(data.displayName || "");
          setBio(data.bio || "");
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [id, isSelf]);

  async function save(e) {
    e.preventDefault();
    if (saving || uploading) return;
    setSaving(true);
    setError("");
    setSaved(false);
    try {
      const updated = await api("profile", { displayName, bio });
      setProfile((prev) => ({ ...prev, ...updated }));
      onUser?.(updated);
      setSaved(true);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  async function pickAvatar(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > MAX_AVATAR_BYTES) {
      setError(t("حجم عکس پروفایل نباید بیشتر از ۵ مگابایت باشد."));
      return;
    }
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) {
      setError(t("فایل مناسب را انتخاب کن."));
      return;
    }
    setUploading(true);
    setError("");
    setSaved(false);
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
      const { id: fileId, chunk } = await api("upload", {
        filename: file.name,
        mime: file.type,
        size: file.size,
      });
      let offset = 0;
      while (offset < file.size) {
        const res = await api(
          "upload/" + fileId + "?offset=" + offset,
          file.slice(offset, offset + chunk),
          "PUT",
        );
        offset = res.offset;
      }
      const updated = await api("profile", { avatar: fileId });
      setProfile((prev) => ({ ...prev, ...updated }));
      onUser?.(updated);
      setSaved(true);
    } catch (e) {
      setError(e.message);
    } finally {
      setUploading(false);
    }
  }

  async function removeAvatar() {
    if (uploading || saving) return;
    setUploading(true);
    setError("");
    setSaved(false);
    try {
      const updated = await api("profile", { avatar: null });
      setProfile((prev) => ({ ...prev, ...updated }));
      onUser?.(updated);
      setSaved(true);
    } catch (e) {
      setError(e.message);
    } finally {
      setUploading(false);
    }
  }

  const locale = isEnglish() ? "en-US" : "fa-IR";
  const stats = profile?.stats;

  if (!profile && !error) return <p>{t("در حال بارگیری…")}</p>;
  if (!profile) return <div role="alert">{error}</div>;

  return (
    <div className="profile-view">
      <div className="profile-hero">
        <div className="profile-avatar-wrap">
          <Avatar
            person={profile}
            className="avatar profile-avatar"
            style={
              profile.avatar || isSelf
                ? undefined
                : { "--hue": (profile.id * 97) % 360 }
            }
          >
            {profile.online && <i className="connected" />}
          </Avatar>
          {isSelf && (
            <>
              <input
                ref={input}
                type="file"
                hidden
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={pickAvatar}
              />
              <button
                type="button"
                className="avatar-edit"
                disabled={uploading || saving}
                aria-label={t("تغییر عکس پروفایل")}
                onClick={() => input.current?.click()}
              >
                <Camera />
              </button>
            </>
          )}
        </div>
        <div className="profile-meta">
          <strong>
            <bdi>{displayLabel(profile)}</bdi>
          </strong>
          <span className="profile-handle" dir="ltr">
            @{profile.name}
          </span>
          <div className="profile-badges">
            <span className={"badge" + (profile.isAdmin ? " admin" : "")}>
              {t(profile.isAdmin ? "مدیر" : "عضو")}
            </span>
            {profile.online && (
              <span className="badge online">
                {t(areaLabels[profile.area] ?? "آنلاین")}
              </span>
            )}
          </div>
        </div>
      </div>

      {isSelf && profile.avatar && (
        <button
          type="button"
          className="soft profile-remove-photo"
          disabled={uploading || saving}
          onClick={removeAvatar}
        >
          <Trash2 />
          {t("حذف عکس پروفایل")}
        </button>
      )}

      {stats && (
        <div className="profile-stats">
          <div>
            <LayoutGrid />
            <strong>{stats.posts.toLocaleString(locale)}</strong>
            <span>{t("پست‌ها")}</span>
          </div>
          <div>
            <Clapperboard />
            <strong>{stats.videos.toLocaleString(locale)}</strong>
            <span>{t("ویدیوها")}</span>
          </div>
          <div>
            <Folder />
            <strong>{stats.files.toLocaleString(locale)}</strong>
            <span>{t("فایل‌ها")}</span>
          </div>
        </div>
      )}

      {isSelf ? (
        <form onSubmit={save} className="profile-form">
          <label>
            {t("نام نمایشی")}
            <input
              name="displayName"
              maxLength={40}
              dir="auto"
              disabled={saving}
              value={displayName}
              placeholder={user.name}
              onChange={(e) => {
                setDisplayName(e.target.value);
                setSaved(false);
              }}
            />
          </label>
          <label>
            <span className="bio-label">
              {t("درباره من")}
              <small dir="ltr">{bio.length}/240</small>
            </span>
            <textarea
              name="bio"
              rows={3}
              maxLength={240}
              dir="auto"
              disabled={saving}
              value={bio}
              placeholder={t("یه معرفی کوتاه درباره خودت بنویس…")}
              onChange={(e) => {
                setBio(e.target.value);
                setSaved(false);
              }}
            />
          </label>
          <button
            type="submit"
            className="primary"
            disabled={saving || uploading}
          >
            {saved ? <Check /> : null}
            {t(
              uploading
                ? "در حال آپلود عکس…"
                : saving
                  ? "در حال ذخیره…"
                  : saved
                    ? "ذخیره شد"
                    : "ذخیره پروفایل",
            )}
          </button>
          <div className="profile-links">
            <button
              type="button"
              className="soft"
              onClick={() => open("password")}
            >
              <KeyRound />
              {t("تغییر رمز")}
            </button>
            <button
              type="button"
              className="soft"
              onClick={() => open("invite")}
            >
              <UserPlus />
              {t("دعوت از دوستان")}
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="profile-bio">
            <h3>{t("درباره من")}</h3>
            <p dir="auto">
              {profile.bio || t("این عضو هنوز توضیحی ننوشته.")}
            </p>
          </div>
          <button
            type="button"
            className="primary profile-dm"
            onClick={() =>
              choose({
                id: profile.id,
                name: profile.name,
                displayName: profile.displayName,
                avatar: profile.avatar,
                avatarMedia: profile.avatarMedia,
              })
            }
          >
            <MessageCircleMore />
            {t("پیام خصوصی")}
          </button>
        </>
      )}

      {error && <div role="alert">{error}</div>}
    </div>
  );
}
