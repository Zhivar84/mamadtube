#!/usr/bin/env bash
set -euo pipefail
umask 077
# From a checkout run bash install.sh. The curl command installs into ./mamadtube.
if [[ -n "${BASH_SOURCE[0]:-}" && -f "${BASH_SOURCE[0]}" ]]; then
  cd "$(dirname "${BASH_SOURCE[0]}")"
else
  if [[ ! -e mamadtube ]]; then
    if command -v git >/dev/null; then
      git clone --depth 1 --branch main https://github.com/Zhivar84/mamadtube.git mamadtube
    else
      mkdir mamadtube
      curl -fsSL https://codeload.github.com/Zhivar84/mamadtube/tar.gz/refs/heads/main | tar -xz --strip-components=1 -C mamadtube
    fi
  fi
  cd mamadtube
fi
[[ -f setup-admin.js && -f package-lock.json ]] || { echo "Choose an empty parent directory or use a current checkout."; exit 1; }
export PATH="$PWD/.runtime/bin:$PATH"
if ! node -e 'process.exit(+process.versions.node.split(".")[0]>=24?0:1)' 2>/dev/null || ! command -v npm >/dev/null; then
  case "$(uname -s)" in Linux) os=linux;; Darwin) os=darwin;; *) echo "Use Linux, macOS or WSL"; exit 1;; esac
  case "$(uname -m)" in x86_64) arch=x64;; arm64|aarch64) arch=arm64;; *) echo "Install Node.js 24 and npm first"; exit 1;; esac
  mkdir -p .runtime
  (
    cd .runtime
    base=https://nodejs.org/dist/latest-v24.x
    curl -fsSL "$base/SHASUMS256.txt" -o sums
    archive=$(awk -v suffix="-$os-$arch.tar.gz" 'index($2,suffix) && $2 ~ /^node-v24\.[0-9]+\.[0-9]+-.*\.tar\.gz$/ {print $2;exit}' sums)
    [[ -n "$archive" ]]
    curl -fsSL "$base/$archive" -o "$archive"
    awk -v file="$archive" '$2==file' sums > checksum
    if command -v sha256sum >/dev/null; then sha256sum -c checksum; else shasum -a 256 -c checksum; fi
    tar -xzf "$archive" --strip-components=1
  )
fi
npm ci --include=dev --no-audit --no-fund
npm run build
if [[ ! -e .env ]];then cp .env.example .env;fi
if node --env-file=.env setup-admin.js --check;then
 echo "Existing accounts preserved."
else
 status=$?
 [[ "$status" == 2 ]] || exit "$status"
 while true;do
   IFS= read -rs -p "رمز admin (۸ تا ۱۲۸ کاراکتر): " pass </dev/tty
   echo
   IFS= read -rs -p "تکرار رمز: " confirm </dev/tty
   echo
   if [[ "$pass" != "$confirm" ]]; then echo "رمزها یکی نیستند";continue;fi
   if printf '%s' "$pass" | node --env-file=.env setup-admin.js;then break;else
    status=$?
    [[ "$status" == 3 ]] || exit "$status"
    echo "رمز باید ۸ تا ۱۲۸ کاراکتر باشد"
   fi
 done
 unset pass confirm
fi
mkdir -p .runtime
if [[ ! -s .runtime/domain ]];then
 node ports.js app
 unset PORT
fi
if grep -qx 'LIVEKIT_URL=' .env;then
  IFS= read -r -p "LiveKit Cloud (wss://...)، برای نصب شخصی روی لینوکس با دامنه self، برای بعد Enter: " lkurl </dev/tty
  if [[ "$lkurl" == self ]];then
    touch .runtime/self
  elif [[ -n "$lkurl" ]];then
    if [[ -e .runtime/self ]];then mv .runtime/self .runtime/self.disabled;fi
    [[ "$lkurl" =~ ^wss://[a-zA-Z0-9.-]+(:[0-9]+)?/?$ ]] || { echo "Invalid LiveKit URL"; exit 1; }
    IFS= read -r -p "LiveKit API key: " lkkey </dev/tty
    IFS= read -rs -p "LiveKit API secret: " lksecret </dev/tty
    echo
    [[ -n "$lkkey" && -n "$lksecret" ]] || exit 1
    printf '%s\n%s\n%s' "$lkurl" "$lkkey" "$lksecret" | node --input-type=module -e '
      import fs from "node:fs";
      let env=fs.readFileSync(".env","utf8");
      const values=fs.readFileSync(0,"utf8").split("\n");
      for(const field of ["LIVEKIT_URL","LIVEKIT_API_KEY","LIVEKIT_API_SECRET"]){
        const value=values.shift();
        if(!/^[a-zA-Z0-9_+.=:/-]+$/.test(value))throw Error("Invalid LiveKit field");
        env=env.replace(new RegExp("^"+field+"=.*$","m"),()=>field+"="+value);
      }
      env=env.replace(/^LIVEKIT_INTERNAL_URL=.*\r?\n?/m,"");
      fs.writeFileSync(".env",env,{mode:0o600});'
    unset lkkey lksecret
    if ! node --env-file=.env --input-type=module -e '
      import {RoomServiceClient} from "livekit-server-sdk"
      const e=process.env
      try{await new RoomServiceClient(e.LIVEKIT_URL.replace(/^wss:/,"https:"),e.LIVEKIT_API_KEY,e.LIVEKIT_API_SECRET).listRooms()}catch{process.exit(1)}';then
      echo "اتصال به LiveKit تأیید نشد. آدرس و کلیدها رو در .env بررسی کن. بقیهٔ سایت اجرا می‌شه."
    fi

  fi
fi
ask_domain() {
  echo "نوع دامنه رو انتخاب کن:"
  echo "  1) دامنه اصلی (مثلاً mamad-tube.ir — خودش و www هر دو باز می‌شن)"
  echo "  2) ساب‌دامین (مثلاً tube.example.com)"
  local choice="" domain=""
  while true; do
    IFS= read -r -p "انتخاب [1/2]: " choice </dev/tty
    case "$choice" in
      1|۱)
        IFS= read -r -p "دامنه اصلی رو وارد کن (مثلاً mamad-tube.ir): " domain </dev/tty
        exec env MAIN_DOMAIN=1 bash domain.sh "$domain"
        ;;
      2|۲)
        IFS= read -r -p "ساب‌دامین رو وارد کن (مثلاً tube.example.com): " domain </dev/tty
        exec env SUBDOMAIN_ONLY=1 bash domain.sh "$domain"
        ;;
      *)
        echo "لطفاً 1 یا 2 رو وارد کن."
        ;;
    esac
  done
}
if [[ -s .runtime/domain ]];then
  exec bash domain.sh "$(cat .runtime/domain)"
fi
if [[ -f .runtime/self ]];then
  ask_domain
fi
IFS= read -r -p "دامنه و HTTPS خودکار روی سرور لینوکس می‌خوای؟ [y/N] " answer </dev/tty
case "$answer" in
  y|Y|yes|YES|بله|آره)
   ask_domain
   ;;
esac
node --env-file=.env -e 'console.log("MamadTube  http://localhost:"+(process.env.PORT||3000))'
exec node --env-file=.env server.js
