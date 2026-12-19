import { t, isEnglish } from "./i18n";
import React, { useEffect, useState, lazy, Suspense } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import {
  Languages,
  Play,
  Pause,
  Moon,
  Sun,
  Eye,
  EyeOff,
  KeyRound,
  UserRound,
  LockKeyhole,
  ArrowLeft,
} from "lucide-react";
import "@fontsource-variable/vazirmatn";

import Landscape from "./Landscape";
import "./style.css";
import "./landscape.css";
import { api, storage } from "./api";

const Hall = lazy(() => import("./Hall"));
function Login({ onLogin, controls }) {
  const [signup, setSignup] = useState(false);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const fields = Object.fromEntries(new FormData(event.currentTarget));
      onLogin(await api(signup ? "join" : "login", fields));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="entrance">
      <Landscape />
      <div className="brand" dir="ltr">
        <img src="/mark.svg" alt="" />
        <span>
          Mamad<b>Tube</b>
        </span>
      </div>
      {controls}
      <form className="gate" onSubmit={submit} autoComplete="on">
        <header>
          <h1>{signup ? t("ساخت حساب کاربری") : t("خوش برگشتی")}</h1>
          <p>
            {signup
              ? t("برای عضویت در جمع دوستانت، کد دعوت رو وارد کن.")
              : t("برای ورود به ممدتیوب، اطلاعات حسابت رو وارد کن.")}
          </p>
        </header>
        {signup && (
          <div>
            <label htmlFor="code">{t("کد دعوت")}</label>
            <div className="field">
              <KeyRound />
              <input
                id="code"
                name="invite"
                placeholder={t("کد دعوت یک‌بارمصرف")}
                required
                autoComplete="off"
                maxLength={100}
                dir="auto"
              />
            </div>
          </div>
        )}
        <div>
          <label htmlFor="user">{t("نام کاربری")}</label>
          <div className="field">
            <UserRound />
            <input
              id="user"
              name="name"
              placeholder={t("نام کاربری خود را وارد کنید")}
              autoComplete="username"
              required
              maxLength={28}
              dir="auto"
            />
          </div>
        </div>
        <div>
          <label htmlFor="pass">{t("رمز عبور")}</label>
          <div className="field">
            <LockKeyhole />
            <input
              id="pass"
              type={show ? "text" : "password"}
              name="password"
              placeholder={
                signup ? t("حداقل ۸ نویسه") : t("رمز عبور خود را وارد کنید")
              }
              autoComplete={signup ? "new-password" : "current-password"}
              required
              maxLength={128}
              dir="auto"
            />
            <button
              type="button"
              className="eye"
              aria-label={show ? t("پنهان کردن رمز") : t("نمایش رمز")}
              onClick={() => setShow(!show)}
            >
              {show ? <EyeOff /> : <Eye />}
            </button>
          </div>
        </div>
        {error && <div role="alert">{error}</div>}
        <button className="primary" disabled={busy}>
          {busy
            ? t("کمی صبر کن…")
            : signup
              ? t("ساخت حساب")
              : t("ورود به ممدتیوب")}
          <ArrowLeft />
        </button>
        <div className="switch">
          {signup ? t("حساب کاربری داری؟") : t("کد دعوت داری؟")}{" "}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setShow(false);
              setError("");
              setSignup(!signup);
            }}
          >
            {signup ? t("وارد شو") : t("ثبت‌نام کن")}
          </button>
        </div>
      </form>
    </main>
  );
}
function applyPrefs(lang, theme) {
  const root = document.documentElement;
  root.lang = lang;
  root.dir = lang === "en" ? "ltr" : "rtl";
  root.dataset.theme = theme;
  document.title = lang === "en" ? "MamadTube" : "ممدتیوب | MamadTube";
  document.querySelector("meta[name=theme-color]").content =
    theme === "dark" ? "#0c0b10" : "#fafafa";
}
const initialLang = storage.getItem("mt-lang") === "en" ? "en" : "fa";
const initialTheme = storage.getItem("mt-theme") === "light" ? "light" : "dark";
applyPrefs(initialLang, initialTheme);
function App() {
  const [lang, setLang] = useState(initialLang);
  const [theme, setTheme] = useState(initialTheme);
  const dark = theme === "dark";
  const [paused, setPaused] = useState(
    () => storage.getItem("mt-motion") === "paused",
  );
  useEffect(() => {
    document.documentElement.dataset.motion = paused ? "paused" : "running";
  }, [paused]);
  const motionLabel = t(paused ? "ادامهٔ حرکت پس‌زمینه" : "توقف حرکت پس‌زمینه");
  function update(l, h) {
    function apply() {
      applyPrefs(l, h);
      setLang(l);
      setTheme(h);
      storage.setItem("mt-lang", l);
      storage.setItem("mt-theme", h);
    }
    if (
      !matchMedia("(prefers-reduced-motion: reduce)").matches &&
      document.startViewTransition
    ) {
      document.startViewTransition(() => flushSync(apply));
    } else apply();
  }
  const controls = (
    <div className="prefs" dir="ltr">
      <button
        className="language"
        aria-label={lang === "en" ? "فارسی" : "English"}
        lang={lang === "fa" ? "en" : "fa"}
        onClick={() => update(lang === "en" ? "fa" : "en", theme)}
      >
        <Languages />
        <span>{lang === "en" ? "فارسی" : "English"}</span>
      </button>
      <button
        type="button"
        className="motion"
        title={motionLabel}
        aria-label={motionLabel}
        onClick={() => {
          storage.setItem("mt-motion", paused ? "running" : "paused");
          setPaused(!paused);
        }}
      >
        {paused ? <Play /> : <Pause />}
      </button>
      <button
        className="theme"
        aria-label={
          isEnglish()
            ? dark
              ? "Light mode"
              : "Dark mode"
            : dark
              ? "حالت روشن"
              : "حالت تیره"
        }
        onClick={() => update(lang, dark ? "light" : "dark")}
      >
        {dark ? <Sun /> : <Moon />}
      </button>
    </div>
  );
  const [user, setUser] = useState(undefined);
  const [offline, setOffline] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const reset = () => setUser(null);
    window.addEventListener("signedout", reset);
    api("me")
      .then((data) => setUser(data?.name ? data : null))
      .catch(() => setOffline(true));
    return () => window.removeEventListener("signedout", reset);
  }, [retry]);
  if (offline)
    return (
      <div className="waiting">
        <button
          className="primary"
          onClick={() => {
            setOffline(false);
            setRetry((v) => v + 1);
          }}
        >
          {t("ارتباط با ممدتیوب برقرار نشد.")} {t("تلاش دوباره")}
        </button>
      </div>
    );
  if (user === undefined)
    return <div className="waiting">{t("در حال ورود…")}</div>;
  if (!user) return <Login controls={controls} onLogin={setUser} />;
  return (
    <Suspense fallback={<div className="waiting">{t("در حال ورود…")}</div>}>
      <Hall controls={controls} user={user} onLogout={() => setUser(null)} />
    </Suspense>
  );
}
createRoot(document.getElementById("root")).render(<App />);
