import React, { useEffect, useState } from "react";
import {
  Activity,
  MessageCircleMore,
  LayoutGrid,
  Clapperboard,
  Folder,
  UserPlus,
  ArrowUpRight,
  UsersRound,
  ChevronLeft,
} from "lucide-react";
import { t, isEnglish } from "./i18n";
import { api } from "./api";
import { Avatar, displayLabel } from "./Avatar";
import "./dashboard.css";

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
const actions = {
  chat: [MessageCircleMore, "پیام فرستاد"],
  posts: [LayoutGrid, "پست گذاشت"],
  videos: [Clapperboard, "ویدیو گذاشت"],
  files: [Folder, "فایل فرستاد"],
};
function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timeout;
    function tick() {
      clearTimeout(timeout);
      setNow(new Date());
      timeout = setTimeout(tick, 60000 - (Date.now() % 60000));
    }
    tick();
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearTimeout(timeout);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  return now;
}

function relativeTime(timestamp, now, locale) {
  const minutes = Math.floor((now.getTime() - timestamp) / 60000);
  if (minutes <= 0) return t("همین حالا");
  const format = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  if (minutes < 60) return format.format(-minutes, "minute");
  if (minutes < 1440) return format.format(-Math.floor(minutes / 60), "hour");
  return format.format(-Math.floor(minutes / 1440), "day");
}

export function Member({ person, user, choose, viewProfile }) {
  const current = person.id === user.id;
  return (
    <div className="member-row">
      <button
        type="button"
        className="member"
        onClick={() => (viewProfile ? viewProfile(person.id) : !current && choose(person))}
      >
        <Avatar
          person={person}
          style={current || person.avatar ? undefined : { "--hue": (person.id * 97) % 360 }}
        >
          <i className="connected" />
        </Avatar>
        <div>
          <strong>
            <bdi>{displayLabel(person)}</bdi>
            {current && <small> {t("(تو)")}</small>}
          </strong>
          <span>{t(areaLabels[person.area] ?? "آنلاین")}</span>
        </div>
      </button>
      {!current && (
        <button
          type="button"
          className="icon dm-btn"
          aria-label={t("پیام خصوصی به") + " " + displayLabel(person)}
          onClick={() => choose(person)}
        >
          <MessageCircleMore />
        </button>
      )}
    </div>
  );
}
function Recent({ revision, locale, now, go }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let current = true;
    api("activity")
      .then((data) => {
        if (current) {
          setItems(data);
          setError(false);
        }
      })
      .catch(() => {
        if (current) setError(true);
      });
    return () => {
      current = false;
    };
  }, [revision, attempt]);
  return (
    <section className="recent">
      <h2>
        <Activity />
        {t("آخرین فعالیت‌ها")}
      </h2>
      {error ? (
        <button className="soft" onClick={() => retry((v) => v + 1)}>
          {t("تلاش دوباره")}
        </button>
      ) : items === null ? (
        <p>{t("در حال بارگیری…")}</p>
      ) : items.length === 0 ? (
        <button className="start-chat" onClick={() => go("chat")}>
          <span className="quiet-icon">
            <MessageCircleMore />
          </span>
          <span>
            {t("هنوز فعالیتی ثبت نشده")}
            <strong>
              {t("اولین پیام رو بفرست")}
              <ArrowUpRight />
            </strong>
          </span>
        </button>
      ) : (
        items.map(({ id, kind, name, created }) => {
          const info = actions[kind];
          if (!info) return null;
          const [Icon, label] = info;
          return (
            <button
              key={id}
              className={"event-row event-" + kind}
              onClick={() => go(kind)}
            >
              <span className="event-icon">
                <Icon />
              </span>
              <span>
                <bdi>{name}</bdi> {t(label)}
              </span>
              <time
                title={new Date(created).toLocaleString(locale)}
                dateTime={new Date(created).toISOString()}
              >
                {relativeTime(created, now, locale)}
              </time>
            </button>
          );
        })
      )}
    </section>
  );
}
export function Dashboard({ choose, viewProfile, user, online, open, go, revision }) {
  const now = useClock();
  const locale = isEnglish() ? "en-US" : "fa-IR";
  const time = now.toLocaleTimeString(locale, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const date = now.toLocaleDateString(locale, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
  return (
    <section className="overview">
      <header className="salute">
        <h1>
          <bdi>{t("سلام،")}</bdi> <bdi>{displayLabel(user)}</bdi>
        </h1>
      </header>
      <div className="panorama">
        <div className="clock">
          <time
            dir="ltr"
            dateTime={now.toISOString()}
            aria-label={t("ساعت محلی") + " " + time}
          >
            {time}
          </time>
          <span>{date}</span>
        </div>
      </div>
      <button className="invite-friend" onClick={() => open("invite")}>
        <UserPlus />
        {t("دعوت از دوستان")}
      </button>
      <div className="group-summary">
        <section className="here">
          <h2>
            <button disabled={!online} onClick={() => open("people")}>
              <UsersRound />
              {t("اعضای آنلاین")}
              {online && (
                <span className="count">
                  {online.length.toLocaleString(locale)}
                </span>
              )}
              <ChevronLeft className="next" />
            </button>
          </h2>
          {!online ? (
            <p>{t("در حال اتصال")}</p>
          ) : (
            online
              .slice(0, 3)
              .map((person) => (
                <Member
                  choose={choose}
                  viewProfile={viewProfile}
                  key={person.id}
                  person={person}
                  user={user}
                />
              ))
          )}
        </section>
        <Recent {...{ revision, locale, now, go }} />
      </div>
    </section>
  );
}
