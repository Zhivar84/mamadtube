# ممدتیوب | MamadTube

ممدتیوب یک فضای خصوصی برای جمع دوستان است. چت گروهی و دونفره، پست، ویدیو و فایل با **Node.js و SQLite** کار می‌کنند. برای تماس صوتی و پخش زنده، اتصال به LiveKit را هم تنظیم کنید.

[English guide](#english) · [دانلود کد آخرین نسخه](https://github.com/Zhivar84/mamadtube/archive/refs/heads/main.zip)

## نصب با یک دستور

برای لینوکس، macOS یا WSL، در یک پوشهٔ تازه با کاربر عادی این دستور را اجرا کنید. به Bash، curl، tar و اتصال اینترنت نیاز دارید. دستور [اسکریپت نصب](./install.sh) را مستقیماً از شاخهٔ اصلی دریافت و اجرا می‌کند.

```bash
bash -c "$(curl -fsSL https://raw.githubusercontent.com/Zhivar84/mamadtube/main/install.sh)"
```

- اسکریپت پروژه را در `mamadtube` می‌گذارد، در صورت نیاز Node.js 24 را برای x64 یا ARM64 دانلود و صحت فایل را بررسی می‌کند، وابستگی‌ها را نصب می‌کند و سایت را می‌سازد.
- رمز دلخواه `admin` را دو بار وارد کنید. هنگام تایپ نمایش داده نمی‌شود. در نصب تازه حساب مدیر به‌صورت خودکار ایجاد می‌شود. در نصب قبلی، اطلاعات حساب‌ها و رمزها حفظ می‌شوند.
- اگر پروژهٔ LiveKit دارید، آدرس `wss://`، کلید و رمز آن را وارد کنید. در غیر این صورت Enter بزنید و این سه مقدار را بعداً به `.env` اضافه کنید. راه‌اندازی دامنه، HTTPS و تهیهٔ سرویس LiveKit جداگانه است.
- وقتی پیام `MamadTube listening` ظاهر شد، [سایت محلی](http://localhost:3000) را باز کنید و مستقیماً با `admin` و رمز انتخابی وارد شوید. **ثبت‌نام و کد دعوت برای مدیر در این روش لازم نیست.**
- برای توقف از `Ctrl+C` استفاده کنید. دفعهٔ بعد از داخل پوشهٔ پروژه `bash install.sh` اجرا کنید. اگر Node روی سیستم نصب است، `npm start` هم کافی است. در صورت استفاده از نسخهٔ محلی Node، دستور `.runtime/bin/node --env-file=.env server.js` هم کار می‌کند. نصب مجدد روی پوشهٔ موجود کد جدید را دریافت نمی‌کند. برای به‌روزرسانی، راهنمای پایین را ببینید.

## چت و کانال‌ها

- **عمومی** برای همهٔ اعضای سایت است. **خصوصی** نام اعضا را حتی وقتی آفلاین هستند نشان می‌دهد. روی اسم هر نفر بزنید تا چت دونفره باز شود.
- با **+** بالای چت، گروه بسازید و اعضا را انتخاب کنید. از تب **گروهی** وارد گروه شوید. سازنده می‌تواند از آیکون کنار نام گروه، افراد دیگری را اضافه کند. عضو تازه به تاریخچهٔ گروه هم دسترسی دارد.
- با دکمهٔ شکلک، ایموجی و GIF شخصی اضافه کنید. عکس میم را هم از گیرهٔ پیوست بفرستید. برنامه برای مدت ویدیو یا حجم کل فایل سقف تعیین نمی‌کند. فضای دیسک، پهنای باند و محدودیت مرورگر یا میزبان همچنان مؤثرند.
- در **ویس** اتاق صوتی بسازید یا به اتاق موجود بپیوندید. در **استریم** هر پخش‌کننده یک اتاق مستقل دارد. تصویر پخش‌ها کنار هم نمایش داده می‌شود. صدا در ابتدا بسته است و فقط صدای پخش انتخابی شنیده می‌شود.

## نصب دستی روی کامپیوتر


۱. [Node.js نسخهٔ ۲۴](https://nodejs.org/en/download) و [Git](https://git-scm.com/downloads) را نصب کنید. ترمینال یا PowerShell را باز کنید و این دستورها را به‌ترتیب اجرا کنید.

```sh
git clone https://github.com/Zhivar84/mamadtube.git
cd mamadtube
npm ci
npm run build
npm run invite
npm start
```

اگر فایل ZIP را دانلود کرده‌اید، آن را از حالت فشرده خارج کنید. در پوشه‌ای که `package.json` داخل آن است ترمینال باز کنید و از `npm ci` شروع کنید.

۲. **آخرین خط خروجی `npm run invite` کد یک‌بارمصرف شماست.** آن را کپی کنید و خصوصی نگه دارید. برای اجرای محلی به ساختن فایل `.env` نیازی ندارید. پیام `.env not found. Continuing without it.` در این حالت طبیعی است.

۳. ترمینال را باز نگه دارید و [http://localhost:3000](http://localhost:3000) را باز کنید. بار اول روی **ثبت‌نام کن** بزنید. کد دعوت، نام کاربری `admin` و یک رمز دلخواه ۸ تا ۱۲۸ کاراکتری وارد کنید. رمز پیش‌فرض وجود ندارد. کد تا ۲۴ ساعت اعتبار دارد. اگر قبل از ساخت حساب اول کد دیگری بسازید، فقط آخرین کد معتبر است.

۴. برای دعوت دوستتان از **دعوت از دوستان ← کد دعوت بساز** استفاده کنید. هر عضو می‌تواند برای یک نفر کد بسازد. هر کد فقط یک بار کار می‌کند. آدرس `localhost` روی کامپیوتر خودتان باز می‌شود. برای دسترسی از اینترنت، بخش راه‌اندازی روی سرور را ببینید.

برای توقف `Ctrl+C` بزنید. دفعه‌های بعد در همان پوشه فقط `npm start` را اجرا کنید و با حساب قبلی وارد شوید. منظره به‌صورت خودکار حرکت می‌کند. اگر کاهش حرکت در سیستم روشن باشد، منظره ثابت می‌ماند.

## راه‌اندازی روی سرور با دامنه و HTTPS

به یک سرور با فضای ذخیره‌سازی ماندگار، Node.js 24 و یک دامنه نیاز دارید. سایت یک برنامهٔ سروری است و روی GitHub Pages به‌تنهایی اجرا نمی‌شود.

۱. روی سرور با یک کاربر عادی، دستورهای نصب دستی را تا پایان `npm run build` اجرا کنید. در پوشهٔ پروژه از `.env.example` یک کپی به نام `.env` بسازید. در لینوکس برای نصب تازه اجرا کنید.

```sh
cp -n .env.example .env
chmod 600 .env
```

۲. در `.env` مقدار `SECURE_COOKIE=1` بگذارید. پورت پیش‌فرض ۳۰۰۰ است. پورت ۳۰۰۰ را در فایروال به اینترنت باز نکنید. برای HTTPS پورت‌های ۸۰ و ۴۴۳ را باز کنید و رکورد DNS دامنه را به IP سرور وصل کنید.

۳. [Caddy](https://caddyserver.com/docs/install) را نصب کنید. قطعهٔ زیر را به `/etc/caddy/Caddyfile` اضافه کنید. `tube.example.com` را با دامنهٔ خودتان عوض کنید.

```caddyfile
tube.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

۴. برای اجرای دائمی روی لینوکس با systemd، در پوشهٔ پروژه دستورهای زیر را با همان کاربر عادی اجرا کنید. این نمونه مسیر فعلی و مسیر Node را در سرویس ثبت می‌کند. اگر پروژه جابه‌جا شد یا مسیر Node تغییر کرد، سرویس را هم به‌روز کنید.

```sh
sudo tee /etc/systemd/system/mamadtube.service > /dev/null <<EOF_SERVICE
[Unit]
Description=MamadTube
After=network.target

[Service]
User=$(id -un)
WorkingDirectory=$(pwd)
ExecStart=$(command -v node) --env-file=.env server.js
Restart=on-failure
RestartSec=5
UMask=0077

[Install]
WantedBy=multi-user.target
EOF_SERVICE
sudo systemctl daemon-reload
sudo systemctl enable --now mamadtube
sudo systemctl reload caddy
sudo systemctl status mamadtube --no-pager
npm run invite
```

۵. آدرس دامنه را با `https://` باز کنید و حساب اول را طبق راهنمای بالا بسازید. برای دوستانتان لینک دامنه و کدهای جداگانه بفرستید. روی سروری که سرویس فعال است دوباره `npm start` نزنید. بعد از هر تغییر در `.env` دستور `sudo systemctl restart mamadtube` را اجرا کنید.

## فعال کردن ویس و استریم

در [LiveKit Cloud](https://cloud.livekit.io/) پروژه بسازید یا از سرور LiveKit خودتان استفاده کنید. در فایل `.env` سه مقدار واقعی پروژه را جایگزین نمونه‌های زیر کنید و ممدتیوب را دوباره راه‌اندازی کنید.

```dotenv
LIVEKIT_URL=wss://your-project.livekit.cloud
LIVEKIT_API_KEY=your_api_key
LIVEKIT_API_SECRET=your_api_secret
```

رمز و کلیدها فقط روی سرور بمانند. برای دسترسی به میکروفون و دوربین در مرورگر از HTTPS یا localhost استفاده کنید. رسانه از طریق SFU عبور می‌کند. مصرف پهنای باند به تعداد بیننده‌ها و کیفیت ویدیو وابسته است.

## نگهداری و رفع اشکال

- **داده‌ها** به‌صورت پیش‌فرض در `storage/` ذخیره می‌شوند. برای نسخهٔ پشتیبان، برنامه را متوقف و کل این پوشه و فایل `.env` را در جای امن کپی کنید. اگر `HALL_DATA` را تغییر داده‌اید، از همان مسیر نسخهٔ پشتیبان بگیرید. این پوشه و کلیدها را در GitHub نگذارید.
- **به‌روزرسانی** پس از پشتیبان‌گیری و توقف برنامه، در پوشهٔ پروژه `git pull --ff-only origin main`، سپس `npm ci` و `npm run build` را اجرا کنید. برنامه را دوباره اجرا کنید. روی سرور از `sudo systemctl stop mamadtube` و `sudo systemctl start mamadtube` برای توقف و شروع استفاده کنید.
- **پورت اشغال است** اگر پیام `EADDRINUSE` می‌بینید، اجرای قبلی را متوقف کنید یا در `.env` مقدار `PORT=3001` بگذارید. در این صورت پورت آدرس یا تنظیمات Caddy را هم عوض کنید.
- **کد دعوت کار نمی‌کند** با `npm run invite` کد تازه بسازید. دستور را از همان پوشه و با همان تنظیمات برنامه اجرا کنید. حساب‌های پیش‌نمایش به نصب جدید منتقل نمی‌شوند.
- **عیب‌یابی** با `node -v` نسخهٔ Node و با `npm test` عملکرد سرور را بررسی کنید. برای دیدن گزارش سرویس از `sudo journalctl -u mamadtube -n 50 --no-pager` استفاده کنید.
- **حریم خصوصی** پیام‌های دونفره و پیوست‌ها در فهرست عمومی نمایش داده نمی‌شوند. پیام‌ها رمزنگاری سرتاسری ندارند و مدیر سرور به داده‌های ذخیره‌شده دسترسی دارد. هر عضو می‌تواند از تنظیمات حساب، نمایش بخش فعلی خود را خاموش کند.

---

## English


A private space for one group of friends. This standalone edition uses JavaScript, React with JSX, Node.js and SQLite. A fresh installation starts empty.

### Start

Use Node.js 24 and npm. To start from a fresh checkout, run

```sh
git clone https://github.com/Zhivar84/mamadtube.git
cd mamadtube
npm ci
npm run build
npm test
npm run invite
npm start
```

Open http://localhost:3000 and choose **Sign up**. Use the one-time setup code printed by `npm run invite`, enter `admin` as the username and choose your own password (8–128 characters). Generating another code before setup invalidates the previous one. There is no shared default password. Keep the setup code private.

On upgrades, the original owner keeps their profile, content and password. They can sign in as `admin` or with their original username. If another member already had the username `admin` before the upgrade, each person keeps their original sign-in and permissions.

After signing in, use the account menu at the top to change your password or sign out. A password change ends all other sessions. Every signed-in member can open **Invite friends → Create invite** on Home or in the account menu. Share the code privately with one friend. The server operator can also run `npm run invite`. Codes are single-use and expire after 24 hours.

Home sits in the middle of the floating navigation bar. It shows your device’s local time and date, online members and the three most recent group contributions. The activity list shows names, action types and times. Select an activity to open its section.

The online count includes each connected member once, even with multiple tabs. Select **Online members** to see everyone. By default members see which section you have open or whether you are in a call. Turn off **Account → Share current section** to show only that you are online. This preference applies to your account in this browser. The app keeps section status in memory while connected. Turning it off leaves shared contributions visible. The landscape moves automatically. The interface respects reduced motion preferences.

The app defaults to Persian and dark mode. Language and theme preferences stay in each browser. The landing page asks for a username and password. A session lasts seven days. The group shares one chat, a feed, a video library, files, multiple voice rooms and a separate LiveKit room per broadcaster. All members can start broadcasts. Desktop navigation floats on the left. On phones it sits below the content.

### Chat

Use **+** to create a group with selected members. Owners can add more people, who can see earlier messages. Choose **Private** and a contact, or click a member on Home or their name in the group chat. Group chat and direct messages support replies, likes and attachments. Unread counts on the chat icon refer to private messages. Use the smile button for standard emoji, uploaded custom emoji or GIFs. Uploaded images stay in your library for reuse. Selecting one attaches it to the current draft. Press Send to share it.

Direct messages, their replies and attachments are restricted by the server to the two participants. They are excluded from shared activity, videos and files. The app does not provide end-to-end encryption. The server operator can access stored messages and uploads. Back up the database before upgrading and do not run older server versions against an upgraded database, as they do not enforce private conversations.

When cookies work, the session stays in an HttpOnly cookie. For embedded previews where cookies are blocked, the browser confirms sign-in with a one-use ticket and keeps the alternative credential in session storage for this tab. If storage is also blocked, reloading requires signing in again. Media playback in this mode uses temporary signed file links. Treat these links as private and omit query strings from proxy logs.

### Media

Copy `.env.example` to `.env` and set `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` from your own LiveKit deployment or LiveKit Cloud. Use a WSS URL and keep keys on the server. Restart with `npm start`. Without these settings the rest of the app works and the media rooms display a configuration message.

The browser exchanges media with LiveKit's SFU. The app issues short-lived room tokens. Voice permits only microphones, viewers only receive, and broadcasters can enable microphone, camera and screen sharing. Voice uses DTX. Video uses adaptive subscriptions, simulcast and dynacast. The app does not transcode or record live sessions. Bandwidth depends on subscribed tracks and the number of viewers. For a self-hosted SFU, configure its public address, WebRTC ports and TURN for restricted networks following the [LiveKit deployment guide](https://docs.livekit.io/home/self-hosting/deployment/). An HTTP-only preview does not expose a WebRTC server.

### Storage and deployment

Use one Node process with a persistent local volume for `HALL_DATA`. Back up SQLite and uploaded binaries together. Keep storage outside the static dist directory. In production terminate HTTPS, set `SECURE_COOKIE=1`, forward the correct protocol, disable proxy buffering for /api/events and permit at least 4 MiB request bodies. Keep the application server private behind the proxy.

Uploads use 4 MiB chunks. Retry in the same composer to continue after a network error. Incomplete uploads expire after 24 hours without activity. Video playback uses byte ranges for browser-supported MP4, WebM and Ogg. There is no app-level duration or total size cap. Disk space, bandwidth, the browser and upstream provider limits still apply. The feed shows batches of 50. For deployment beyond a trusted group, plan for storage quotas, account recovery and moderation.
