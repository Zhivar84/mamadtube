# ممدتیوب | MamadTube

## نصب با یه دستور

یه پوشهٔ خالی باز کن و این دستور رو توی ترمینال بزن. روی لینوکس، مک یا WSL به Bash و curl و tar نیاز داری. اگه Git هم نصب باشه، آپدیت‌های بعدی راحت‌تر می‌شن.

```bash
bash -c "$(curl -fsSL https://raw.githubusercontent.com/Zhivar84/mamadtube/main/install.sh)"
```

نصب‌کننده کد رو از شاخهٔ `main` می‌گیره و توی پوشهٔ `mamadtube` می‌ذاره. اگه لازم باشه Node.js 24 رو هم همون‌جا نصب می‌کنه، بعد وابستگی‌ها رو می‌گیره و سایت رو می‌سازه. [کد نصب‌کننده](install.sh) رو هم می‌تونی قبل از اجرا بخونی.

۱. **رمز ادمین رو انتخاب کن.** دفعهٔ اول یه رمز ۸ تا ۱۲۸ کاراکتری رو دو بار بزن. موقع تایپ چیزی نشون داده نمی‌شه. اسم کاربری‌ات `admin` هست. مستقیم از قسمت ورود برو تو، ثبت‌نام لازم نیست.

۲. **ویس و استریم رو تنظیم کن.** اگه پروژهٔ LiveKit داری، آدرس `wss://` و بعد API Key و API Secret رو وارد کن. اگه فعلاً فقط می‌خوای سایت رو ببینی، این مرحله رو با Enter رد کن. چت، پست، ویدیو و فایل همچنان کار می‌کنن.

۳. **انتخاب کن سایت کجا باز بشه.** برای تست روی سیستم خودت Enter بزن و برو به [localhost:3000](http://localhost:3000). ترمینال رو باز بذار. با `Ctrl+C` سایت متوقف می‌شه. اگه می‌خوای دوستات از اینترنت وصل بشن، اول بخش بعدی رو بخون و موقع سؤال دامنه `y` بزن.

> اگه قبلاً کد رو گرفتی، داخل پوشهٔ پروژه فقط `bash install.sh` رو اجرا کن. اجرای دوباره رمز قبلی رو عوض نمی‌کنه. دستور بالای صفحه هم اگه پوشهٔ mamadtube از قبل باشه از همون نسخه استفاده می‌کنه.

### دامنه و HTTPS خودکار

فرض کن می‌خوای سایتت روی `tube.example.com` باز بشه. این اسم رو هر جا دیدی با آدرس خودت عوض کن.

- روی یه سرور لینوکسی با systemd و پردازندهٔ x64 یا arm64، با کاربر معمولی که sudo داره نصب کن. مسیر پروژه فاصله نداشته باشه.
- توی پنل DNS دامنه‌ات برای `tube` یه رکورد `A` به IP عمومی سرور بده. فقط اگه سرورت IPv6 فعال و قابل دسترس داره، رکورد `AAAA` هم بذار. صبر کن تا آدرس به همین سرور برسه.
- ورودی TCP روی پورت‌های ۸۰ و ۴۴۳ رو توی فایروال سرور و پنل سرویس‌دهنده باز کن. این دو پورت باید آزاد باشن. لازم نیست ۳۰۰۰ رو عمومی کنی.
- موقع نصب `y` بزن و اسم دامنه رو وارد کن. اگه قبلاً نصب محلی کردی، با `Ctrl+C` متوقفش کن و از پوشهٔ پروژه این رو اجرا کن.

```bash
bash domain.sh tube.example.com
```

[اسکریپت دامنه](domain.sh) برنامه رو روی آدرس داخلی سرور اجرا می‌کنه و Caddy رو جلوی اون می‌ذاره. Caddy گواهی معتبر HTTPS می‌گیره و خودش تمدیدش می‌کنه. هر دو سرویس بعد از ری‌استارت سرور هم بالا میان و می‌تونی ترمینال رو ببندی. خرید دامنه، تنظیم DNS و باز کردن فایروال با خودته.

اگه گواهی هنوز آماده نشده، اول IP دامنه و دسترسی پورت‌ها رو چک کن. این دستورها وضعیت سرویس‌ها و آخرین خطاها رو نشون می‌دن.

```bash
sudo systemctl status mamadtube mamadtube-https
sudo journalctl -u mamadtube -u mamadtube-https -n 50 --no-pager
```

**از قبل Nginx یا Caddy داری؟** نصب خودکار به سرویس فعلی‌ات دست نمی‌زنه. توی `.env` مقدارهای `BIND_ADDRESS=127.0.0.1` و `SECURE_COOKIE=1` رو بذار، برنامه رو با یه پردازش Node اجرا کن و توی وب‌سرور خودت HTTPS و پراکسی به `127.0.0.1:3000` رو تنظیم کن. برای `/api/events` بافر کردن پاسخ رو خاموش کن تا پیام‌ها همون لحظه برسن.

## حالا توی ممدتیوب چه خبره؟

ممدتیوب یه جای خصوصی برای جمع دوستاته. بعد از اولین ورود، از صفحهٔ اصلی یا منوی حساب برو سراغ **دعوت دوستان**. برای هر نفر یه کد جدا بساز و خصوصی براش بفرست. هر کد یه بار مصرف می‌شه و ۲۴ ساعت اعتبار داره. دوستت با همون کد ثبت‌نام می‌کنه و خودش هم می‌تونه بقیه رو دعوت کنه.

### چت عمومی، گروهی و خصوصی

- **عمومی** برای همهٔ اعضای سایته. مثلاً اونجا بپرس «امشب کی پایه‌ست فیلم ببینیم؟»
- **گروهی** برای وقتیه که فقط یه سری از بچه‌ها قراره توی بحث باشن. بالای چت روی **+** بزن، اسم گروه رو بنویس و اعضا رو انتخاب کن. برای گروه بعدی دوباره همین کار رو بکن. وقتی توی چند گروه باشی، بالای پیام‌های گروه اسم بقیهٔ گروه‌هات هم هست. با یه کلیک بینشون جابه‌جا شو یا توی فهرست جست‌وجو کن. سازنده می‌تونه بعداً عضو اضافه کنه. حواست باشه عضو جدید پیام‌های قبلی رو هم می‌بینه.
- **خصوصی** رو باز کن و روی اسم طرف بزن، حتی اگه آفلاینه. از روی اسم دوستت توی صفحهٔ اصلی هم می‌تونی مستقیم بری توی گفت‌وگوش. پیام‌ها و پیوست‌های خصوصی توی بخش عمومی فایل‌ها و فعالیت‌ها نمیان.

روی پیام‌ها ریپلای بزن، لایک کن یا از ایموجی‌ها استفاده کن. اگه گیف یا ایموجی مخصوص جمع خودتون رو داری، از منوی شکلک‌ها آپلودش کن تا بعداً هم دم دستت باشه. برای فرستادن میم و فایل هم از گیرهٔ کنار پیام استفاده کن.

دسترسی به چت خصوصی توی برنامه به همون دو نفر محدوده. پیام‌ها رمزنگاری سرتاسری ندارن و کسی که به داده‌های سرور دسترسی داره می‌تونه اون‌ها رو بخونه.

### پست، ویدیو و فایل

برای چیزهایی که دوست داری بین پیام‌ها گم نشن، پست بذار. برای فیلم‌های طولانی بخش ویدیو رو داری و برای دانلود و اشتراک فایل هم یه بخش جدا هست. پخش مستقیم به فرمت و کدکی که مرورگر پشتیبانی می‌کنه بستگی داره، مثل MP4، WebM و Ogg.

خود برنامه روی مدت ویدیو یا حجم فایل سقف ثابتی نمی‌ذاره. فضای دیسک، پهنای باند و تنظیمات هاستت مهمن. فایل‌ها تکه‌تکه در بخش‌های ۴ مگابایتی فرستاده می‌شن. اگه اتصال قطع شد، توی همون فرم دوباره تلاش کن. آپلود نیمه‌کاره بعد از ۲۴ ساعت بی‌فعالیتی پاک می‌شه.

### ویس و استریم

برای گپ صوتی یه اتاق ویس بساز. چند اتاق می‌تونن هم‌زمان باز باشن. توی استریم هم هر پخش‌کننده اتاق جدا داره و می‌تونه دوربین یا صفحه‌اش رو به اشتراک بذاره. وقتی چند نفر هم‌زمان پخش دارن، تصویرها کنار هم میان و خودت انتخاب می‌کنی صدای کدوم رو بشنوی.

صدا و تصویر از SFU لایو‌کیت رد می‌شن. اگه از LiveKit Cloud استفاده کنی، ترافیک زنده روی سرویس اون‌هاست و مصرفش به پلنت بستگی داره. می‌تونی LiveKit رو روی سرور خودت هم اجرا کنی. برای دسترسی به میکروفون و دوربین از HTTPS یا localhost استفاده کن.

اگه موقع نصب این مرحله رو رد کردی، توی `.env` این سه مقدار رو با اطلاعات پروژه‌ات پر کن. کلیدها رو خصوصی نگه دار.

```dotenv
LIVEKIT_URL=wss://your-project.livekit.cloud
LIVEKIT_API_KEY=your-key
LIVEKIT_API_SECRET=your-secret
```

بعد از تغییر تنظیمات، روی سروری که با اسکریپت دامنه نصب شده `sudo systemctl restart mamadtube` بزن. برای اجرای محلی برنامه رو ببند و `bash install.sh` رو دوباره اجرا کن.

### صفحهٔ اصلی و حساب کاربری

ساعت و تاریخ محلی، آنلاین‌ها، پیام‌های خصوصی نخونده و سه فعالیت آخر جمع رو همون اول می‌بینی. پس‌زمینه آروم حرکت می‌کنه و به تنظیم کاهش حرکت دستگاه احترام می‌ذاره. زبان فارسی و انگلیسی، تم روشن و تاریک و نمایش وضعیت آنلاین هم قابل تنظیمه. از منوی حساب می‌تونی رمزت رو عوض کنی. با عوض کردن رمز، بقیهٔ نشست‌هات بسته می‌شن.

## آپدیت و بکاپ

قبل از آپدیت، برنامه رو متوقف کن و از پوشهٔ `storage/` یا مسیری که برای `HALL_DATA` گذاشتی، همراه با `.env` و در صورت وجود `.runtime/tls` یه کپی امن بگیر. دیتابیس SQLite و فایل‌های آپلودی رو با هم نگه دار. اگه با نصب خودکار دامنه بالا اومدی، برای توقف برنامه `sudo systemctl stop mamadtube` بزن.

اگه پروژه با Git دانلود شده، داخل پوشهٔ پروژه این دو دستور رو بزن. نصب‌کننده دامنهٔ قبلی رو به خاطر می‌سپره و سرویس‌ها رو دوباره اجرا می‌کنه.

```bash
git pull --ff-only origin main
bash install.sh
```

اگه کد رو بدون Git گرفتی، نسخهٔ تازه رو در پوشه‌ای جدا بگیر و فایل‌های کد رو بعد از بکاپ توی مسیر نصب قبلی به‌روز کن. پوشه‌های مخفی و داده‌هات رو نگه دار و بعد `bash install.sh` رو اجرا کن.

---

## English

Run `bash install.sh` from a checkout for guided setup. Choose y for automatic HTTPS with Caddy on a Linux systemd host with sudo, public DNS and free TCP ports 80 and 443. Press Enter for local use. The manual setup below is optional.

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
