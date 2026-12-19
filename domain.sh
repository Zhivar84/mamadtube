#!/usr/bin/env bash
# Called from the project root by install.sh. --check only builds and validates files.
set -euo pipefail
umask 077
export PATH="$PWD/.runtime/bin:$PATH"
domain=$(node --input-type=module - "$1" <<'JS'
import {domainToASCII} from "node:url";
import {isIP} from "node:net";
const raw=process.argv[2].trim().toLowerCase().replace(/^https?:\/\//,"").replace(/\/$/,"");
const host=/^[\p{L}\p{M}\p{N}.-]+$/u.test(raw)?domainToASCII(raw):"";
if(!host.includes(".")||host.length>253||isIP(host)||!host.split(".").every(x=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(x))||!/[a-z]/.test(host.split(".").at(-1))){
 console.error("دامنه معتبر نیست. نمونه: tube.example.com");process.exit(1)
}
console.log(host);
JS
)
port=$(node --env-file=.env -e 'const p=Number(process.env.PORT||3000);if(!Number.isInteger(p)||p<1024||p>65535)throw Error("PORT must be 1024–65535");console.log(p)')
runtime="$PWD/.runtime"
nodebin=$(node -p 'process.execPath')
user=$(id -un)
[[ "$PWD" =~ ^/[a-zA-Z0-9._/-]+$ && "$nodebin" =~ ^/[a-zA-Z0-9._/-]+$ && "$user" =~ ^[a-zA-Z0-9_.-]+$ ]] || { echo "Use a simple installation path without spaces.";exit 1; }
[[ "$(uname -s)" == Linux ]] || { echo "برای دامنه به سرور لینوکس با systemd نیازه.";exit 1; }
if [[ "${2:-}" != --check ]]; then
 [[ -d /run/systemd/system && $EUID -ne 0 ]] && command -v sudo >/dev/null || { echo "Use a non-root user with sudo on Linux with systemd.";exit 1; }
 getent ahosts "$domain" >/dev/null || { echo "DNS دامنه پیدا نشد. رکورد دامنه رو بررسی کن.";exit 1; }
 for unit in mamadtube mamadtube-https; do
   path=$(systemctl show -p FragmentPath --value "$unit.service" || true)
   if [[ -n "$path" ]] && ! grep -Fxq "# Managed by MamadTube: $PWD ($user)" "$path"; then
     echo "Existing $unit service belongs to another installation. See README.";exit 1
   fi
 done
 if ! systemctl is-active --quiet mamadtube-https;then
   command -v ss >/dev/null || { echo "Install iproute2 first.";exit 1; }
   if [[ -n "$(ss -H -ltn 'sport = :80 or sport = :443')" ]]; then
     echo "پورت ۸۰ یا ۴۴۳ اشغال شده. بخش پراکسی موجود در README رو ببین.";exit 1
   fi
 fi
 sudo -v
fi
mkdir -p "$runtime/tls"
case "$(uname -m)" in
 x86_64) arch=amd64; hash=0e85544340290a16ce4bfb76fe7d65e9de1bf3a6e67f5ccfff30b30d27ea4c73e078077b7bf3e58ae60b6b12e44327705287059c775bca5782e8ee85ea7edd75;;
 arm64|aarch64) arch=arm64; hash=9e5e76d7888542924de2c25353ae87c5f77e2a22c5b1198633cae13688922282e05383d142599205c88d8d80eee5e967d291214d7abce4835329a191b20dd6e0;;
 *) echo "Unsupported CPU";exit 1;;
esac
archive="caddy_2.11.9_linux_$arch.tar.gz"
if ! echo "$hash  $runtime/$archive" | sha512sum -c --status 2>/dev/null; then
 curl -fsSL --retry 2 "https://github.com/caddyserver/caddy/releases/download/v2.11.9/$archive" -o "$runtime/$archive"
fi
echo "$hash  $runtime/$archive" | sha512sum -c --status
tar -xOzf "$runtime/$archive" caddy > "$runtime/caddy.next"
chmod 700 "$runtime/caddy.next"
mv "$runtime/caddy.next" "$runtime/caddy"
export XDG_DATA_HOME="$runtime/tls"
cat > "$runtime/Caddyfile.new" <<CONF
{
  admin off
}
$domain {
  reverse_proxy 127.0.0.1:$port
}
CONF
"$runtime/caddy" validate --adapter caddyfile --config "$runtime/Caddyfile.new"
mv "$runtime/Caddyfile.new" "$runtime/Caddyfile"
for unit in mamadtube mamadtube-https; do
 {
 cat <<UNIT
# Managed by MamadTube: $PWD ($user)
[Unit]
Description=$unit
After=network-online.target
[Service]
User=$user
WorkingDirectory=$PWD
NoNewPrivileges=true
PrivateTmp=true
UMask=0077
Restart=on-failure
RestartSec=5
UNIT
 if [[ "$unit" == mamadtube ]];then
 cat <<UNIT
Environment=BIND_ADDRESS=127.0.0.1
Environment=SECURE_COOKIE=1
Environment=PORT=$port
ExecStart=$nodebin --env-file=.env server.js
UNIT
 else
 cat <<UNIT
Environment=XDG_DATA_HOME=$runtime/tls
AmbientCapabilities=CAP_NET_BIND_SERVICE
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
ExecStart=$runtime/caddy run --adapter caddyfile --config $runtime/Caddyfile
UNIT
 fi
 printf '\n[Install]\nWantedBy=multi-user.target\n'
 } > "$runtime/$unit.service"
done
if [[ "${2:-}" == --check ]];then exit 0;fi
for unit in mamadtube mamadtube-https; do
 sudo install -m 644 "$runtime/$unit.service" "/etc/systemd/system/$unit.service"
done
sudo systemctl daemon-reload
sudo systemctl enable mamadtube mamadtube-https
sudo systemctl restart mamadtube
curl --noproxy '*' -fsS --retry 5 --retry-connrefused "http://127.0.0.1:$port/api/me" >/dev/null
sudo systemctl restart mamadtube-https
echo "$domain" > "$runtime/domain"
echo "در انتظار صدور گواهی..."
for ((i=0;i<24;i++)); do
 if curl --noproxy '*' --resolve "$domain:443:127.0.0.1" --max-time 4 -fsS "https://$domain/api/me" 2>/dev/null | grep -qx null;then
   echo "MamadTube  https://$domain";exit 0
 fi
 sleep 5
done
echo "HTTPS هنوز تأیید نشده. DNS و پورت‌ها رو بررسی کن. Caddy دوباره تلاش می‌کنه."
echo "sudo journalctl -u mamadtube-https -n 50 --no-pager"
exit 1
