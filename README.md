# MamadTube

A private space for one group of friends. This standalone edition uses JavaScript, React with JSX, Node.js and SQLite. A fresh installation starts empty.

## Start

Use Node.js 24 and npm. To start from a fresh checkout, run

```sh
git clone --branch mamadtube-v2 --single-branch https://github.com/Zhivar84/mamadtube.git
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

The online count includes each connected member once, even with multiple tabs. Select **Online members** to see everyone. By default members see which section you have open or whether you are in a call. Turn off **Account → Share current section** to show only that you are online. This preference applies to your account in this browser. The app keeps section status in memory while connected. Turning it off leaves shared contributions visible. The interface respects reduced motion preferences.

The app defaults to Persian and dark mode. Language and theme preferences stay in each browser. The landing page asks for a username and password. A session lasts seven days. The group shares one chat, a feed, a video library, files, one voice room and one live room. All members can read all shared content and start broadcasts. There are no direct messages or separate group permissions.

## Media

Copy `.env.example` to `.env` and set `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` from your own LiveKit deployment or LiveKit Cloud. Use a WSS URL and keep keys on the server. Restart with `npm start`. Without these settings the rest of the app works and the media rooms display a configuration message.

The browser exchanges media with LiveKit's SFU. The app issues short-lived room tokens. Voice permits only microphones, viewers only receive, and broadcasters can enable microphone, camera and screen sharing. Voice uses DTX. Video uses adaptive subscriptions, simulcast and dynacast. The app does not transcode or record live sessions. Bandwidth depends on subscribed tracks and the number of viewers. For a self-hosted SFU, configure its public address, WebRTC ports and TURN for restricted networks following the [LiveKit deployment guide](https://docs.livekit.io/home/self-hosting/deployment/). An HTTP-only preview does not expose a WebRTC server.

## Storage and deployment

Use one Node process with a persistent local volume for `HALL_DATA`. Back up SQLite and uploaded binaries together. Keep storage outside the static dist directory. In production terminate HTTPS, set `SECURE_COOKIE=1`, forward the correct protocol, disable proxy buffering for /api/events and permit at least 4 MiB request bodies. Keep the application server private behind the proxy.

Uploads use 4 MiB chunks. Retry in the same composer to continue after a network error. Incomplete uploads expire after 24 hours without activity. Video playback uses byte ranges for browser-supported MP4, WebM and Ogg. There is no app-level duration or total size cap. Disk space, bandwidth, the browser and upstream provider limits still apply. The feed shows batches of 50. For deployment beyond a trusted group, plan for storage quotas, account recovery and moderation.
