# MamadTube

A separate rebuild for one private group. This app runs from this directory. The old project in the parent directory is not needed. It does not import old accounts, content or example data.

## Start

Use Node.js 24 and npm. From this directory run

```sh
npm ci
npm run build
npm test
npm run invite
npm start
```

Open http://localhost:3000 and choose **Sign up**. The first member becomes the group administrator and can issue one-time invitations with the person-plus button. Each code lasts 24 hours. Claim the first account before issuing any more invitations. Run `npm run invite` to issue an invitation from the server. Keep codes private.

The app defaults to Persian and dark mode. Language and theme preferences stay in each browser. The landing page asks for a username and password. A session lasts seven days. The group shares one chat, a feed, a video library, files, one voice room and one live room. All members can read all shared content and start broadcasts. There are no direct messages or separate group permissions.

## Media

Copy `.env.example` to `.env` and set `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` from your own LiveKit deployment or LiveKit Cloud. Use a WSS URL and keep keys on the server. Restart with `npm start`. Without these settings the rest of the app works and the media rooms display a configuration message.

The browser exchanges media with LiveKit's SFU. The app issues short-lived room tokens. Voice permits only microphones, viewers only receive, and broadcasters can enable microphone, camera and screen sharing. Voice uses DTX. Video uses adaptive subscriptions, simulcast and dynacast. The app does not transcode or record live sessions. Bandwidth depends on subscribed tracks and the number of viewers. For a self-hosted SFU, configure its public address, WebRTC ports and TURN for restricted networks following the [LiveKit deployment guide](https://docs.livekit.io/home/self-hosting/deployment/). An HTTP-only preview does not expose a WebRTC server.

## Storage and deployment

Use one Node process with a persistent local volume for `HALL_DATA`. Back up SQLite and uploaded binaries together. Keep storage outside the static dist directory. In production terminate HTTPS, set `SECURE_COOKIE=1`, forward the correct protocol, disable proxy buffering for /api/events and permit at least 4 MiB request bodies. Keep the application server private behind the proxy.

Uploads use 4 MiB chunks. Retry in the same composer to continue after a network error. Incomplete uploads expire after 24 hours without activity. Video playback uses byte ranges for browser-supported MP4, WebM and Ogg. There is no app-level duration or total size cap. Disk space, bandwidth, the browser and upstream provider limits still apply. The feed shows batches of 50. For deployment beyond a trusted group, plan for storage quotas, account recovery and moderation.
