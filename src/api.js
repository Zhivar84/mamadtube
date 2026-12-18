import { t } from "./i18n";
export async function api(
  path,
  body,
  method = body === undefined ? "GET" : "POST",
) {
  const binary = body instanceof Blob;
  const response = await fetch("/api/" + path, {
    method,
    headers:
      body === undefined
        ? {}
        : {
            "X-Hall": "1",
            "Content-Type": binary
              ? "application/octet-stream"
              : "application/json",
          },
    body: binary ? body : JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  if (response.status === 401 && path !== "login")
    window.dispatchEvent(new Event("signedout"));
  if (!response.ok)
    throw new Error(t(result.error || "ارتباط با ممدتیوب برقرار نشد."));
  return result;
}
