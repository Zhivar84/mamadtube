import { t } from "./i18n";

// Some embedded views block both cookies and DOM storage.
export const storage = {
  getItem(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {}
  },
};
let tab;
try {
  tab = sessionStorage.getItem("mt-tab");
} catch {}
function remember(value) {
  tab = value;
  try {
    if (value) sessionStorage.setItem("mt-tab", value);
    else sessionStorage.removeItem("mt-tab");
  } catch {}
}
const sessionHeaders = () => (tab ? { "X-Hall-Session": tab } : {});
const disconnected = () => new Error(t("ارتباط با ممدتیوب برقرار نشد."));
export async function api(
  path,
  body,
  method = body === undefined ? "GET" : "POST",
) {
  const auth = path === "login" || path === "join";
  const binary = body instanceof Blob;
  const active = tab;
  const response = await fetch("/api/" + path, {
    method,
    cache: "no-store",
    credentials: "same-origin",
    headers: {
      ...(auth || path === "confirm" ? {} : sessionHeaders()),
      ...(auth ? { "X-Hall-Confirm": "1" } : {}),
      ...(body === undefined
        ? {}
        : {
            "X-Hall": "1",
            "Content-Type": binary
              ? "application/octet-stream"
              : "application/json",
          }),
    },
    body: binary ? body : JSON.stringify(body),
  }).catch(() => {
    throw disconnected();
  });
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw disconnected();
  const result = await response.json().catch(() => {
    throw disconnected();
  });
  if (
    response.status === 401 &&
    !auth &&
    path !== "confirm" &&
    path !== "me" &&
    active === tab
  ) {
    // A proxy failure or a late request from a previous view is not a logout.
    const me = await api("me");
    if (me === null && active === tab) {
      remember(null);
      window.dispatchEvent(new Event("signedout"));
    }
  }
  if (!response.ok)
    throw new Error(t(result?.error || "ارتباط با ممدتیوب برقرار نشد."));
  if (auth) {
    const ticket = result.confirmation;
    if (ticket) remember((await api("confirm", { ticket })).tab);
    const me = await api("me");
    if (!me || me.id !== result.id) throw disconnected();
    return me;
  }
  if (path === "logout") remember(null);
  return result;
}
export function fileUrl(item, download = false) {
  const query = new URLSearchParams();
  if (item.media) query.set("media", item.media);
  if (download) query.set("download", "1");
  return (
    "/api/file/" + (item.file || item.art) + (query.size ? "?" + query : "")
  );
}
// Fetch streams support the tab header without putting credentials in URLs.
export function listen(area, presence, refresh) {
  const ctrl = new AbortController();
  let retry;
  async function connect() {
    try {
      const res = await fetch("/api/events?area=" + encodeURIComponent(area), {
        headers: sessionHeaders(),
        signal: ctrl.signal,
        cache: "no-store",
      });
      if (
        !res.ok ||
        !res.headers.get("content-type")?.includes("text/event-stream")
      )
        throw disconnected();
      refresh();
      const reader = res.body.getReader(),
        decoder = new TextDecoder();
      let data = "";
      while (!ctrl.signal.aborted) {
        const { value, done } = await reader.read();
        if (done) break;
        data += decoder.decode(value, { stream: true });
        let end;
        while ((end = data.indexOf("\n\n")) >= 0) {
          const event = data.slice(0, end);
          data = data.slice(end + 2);
          if (event.startsWith("event: presence\ndata: "))
            presence(JSON.parse(event.split("data: ")[1]));
          else if (event === "data: changed") refresh();
        }
      }
    } catch {}
    if (ctrl.signal.aborted) return;
    presence(null);
    retry = setTimeout(connect, 3000);
    refresh();
  }
  connect();
  return () => {
    clearTimeout(retry);
    ctrl.abort();
  };
}
