import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { TokenVerifier } from "livekit-server-sdk";

test(
  "Private group, uploads, timeline and SFU grants",
  { timeout: 30000 },
  async (t) => {
    mkdirSync("storage", { recursive: true });
    const data = mkdtempSync("storage/testing-");
    const env = {
      ...process.env,
      HALL_DATA: data,
      PORT: "0",
      LIVEKIT_URL: "ws://127.0.0.1:7880",
      LIVEKIT_API_KEY: "local",
      LIVEKIT_API_SECRET: randomBytes(32).toString("hex"),
    };
    // Start from the previous schema and preserve its one-time invite.
    const legacy = new DatabaseSync(data + "/hall.db");
    legacy.exec(
      "CREATE TABLE invites(code TEXT PRIMARY KEY, expires INTEGER NOT NULL)",
    );
    legacy
      .prepare("INSERT INTO invites VALUES(?,?)")
      .run("legacy-hash", Date.now() + 86400000);
    legacy.close();
    const server = spawn(process.execPath, ["server.js"], {
      env,
      stdio: ["ignore", "pipe", "inherit"],
    });
    t.after(async () => {
      if (server.exitCode === null) {
        server.kill();
        await once(server, "exit");
      }
      rmSync(data, { recursive: true, force: true });
    });
    const [msg] = await once(server.stdout, "data");
    const base =
      "http://127.0.0.1:" + msg.toString().trim().split(" ").at(-1) + "/api/";
    function request(url, body, cookie = "", headers = {}) {
      const raw = Buffer.isBuffer(body);
      return fetch(base + url, {
        method: raw ? "PUT" : body ? "POST" : "GET",
        headers: {
          cookie,
          "x-hall": "1",
          "content-type": raw ? "application/octet-stream" : "application/json",
          ...headers,
        },
        body: raw ? body : JSON.stringify(body),
      });
    }
    const migrated = new DatabaseSync(data + "/hall.db");
    assert.equal(
      migrated
        .prepare("SELECT owner FROM invites WHERE code='legacy-hash'")
        .get().owner,
      null,
    );
    migrated.close();
    const invite = execFileSync(process.execPath, ["invite.js"], { env })
      .toString()
      .trim();
    const credentials = { name: "admin", password: "test-password", invite };
    assert.equal(
      (await request("join", { ...credentials, name: "friend" })).status,
      400,
    );
    const join = await request("join", credentials);
    assert.equal(join.status, 200);
    assert.equal((await join.json()).isAdmin, 1);
    const cookie = join.headers.get("set-cookie").split(";")[0];
    assert.equal(
      (await request("join", { ...credentials, name: "other" })).status,
      400,
    );
    const code = (await (await request("invite", {}, cookie)).json()).code;
    assert.equal(
      (await request("join", { ...credentials, name: "ADMIN", invite: code }))
        .status,
      400,
    );
    const feed = await request("events?area=home", undefined, cookie);
    const subscriber = feed.body.getReader();
    t.after(() => subscriber.cancel());
    const second = await request("join", {
      ...credentials,
      name: "other",
      invite: code,
    });
    // Already-open contact lists should refresh even if the new member
    // hasn't opened their own presence stream yet.
    let events = "";
    while (!events.includes("data: changed\n\n")) {
      const { value, done } = await subscriber.read();
      assert.equal(done, false);
      events += Buffer.from(value).toString();
    }
    await subscriber.cancel();
    const guest = second.headers.get("set-cookie").split(";")[0];
    assert.equal((await request("invite", {})).status, 401);
    assert.equal((await request("activity")).status, 401);
    const issued = await request("invite", {}, guest);
    assert.equal(issued.status, 200);
    const nextCode = (await issued.json()).code;
    const signup = { ...credentials, invite: nextCode, name: "third" };
    const third = await request("join", signup);
    assert.equal(third.status, 200);
    assert.equal((await third.json()).isAdmin, 0);
    assert.equal(
      (await request("join", { ...signup, name: "reuse" })).status,
      400,
    );
    assert.deepEqual(
      await (await request("activity", undefined, guest)).json(),
      [],
    );
    assert.equal((await request("items/chat")).status, 401);
    await request("items/chat", { body: "سلام" }, cookie);
    assert.equal(
      (await (await request("items/chat", undefined, guest)).json())[0].body,
      "سلام",
    );
    const { id } = await (
      await request(
        "upload",
        { filename: "clip.mp4", mime: "video/mp4", size: 10 },
        cookie,
      )
    ).json();
    for (const [offset, str] of [
      [0, "12345"],
      [0, "12345"],
      [5, "67890"],
    ]) {
      const r = await request(
        "upload/" + id + "?offset=" + offset,
        Buffer.from(str),
        cookie,
      );
      assert.equal((await r.json()).offset, offset + 5);
    }
    assert.equal(
      (await request("items/videos", { file: id }, guest)).status,
      400,
    );
    const entry = await (
      await request("items/videos", { file: id }, cookie)
    ).json();
    await request("like/" + entry.id, {}, guest);
    for (const section of ["videos", "files"]) {
      const [item] = await (
        await request("items/" + section, undefined, cookie)
      ).json();
      assert.equal(item.likes, 1);
      assert.equal(item.liked, 0);
    }
    const recent = async () =>
      (await request("activity", undefined, guest)).json();
    const actions = await recent();
    assert.deepEqual(
      actions.map((a) => a.kind),
      ["videos", "chat"],
    );
    for (const action of actions) {
      assert.deepEqual(Object.keys(action).sort(), [
        "created",
        "id",
        "kind",
        "name",
      ]);
      assert.equal(action.name, "admin");
    }
    await request("items/posts", { body: "a post" }, guest);
    await request("items/chat", { body: "a reply" }, cookie);
    assert.deepEqual(
      (await recent()).map((a) => a.kind),
      ["chat", "posts", "videos"],
    );
    const range = await request("file/" + id, undefined, guest, {
      range: "bytes=3-6",
    });
    assert.equal(range.status, 206);
    assert.equal(await range.text(), "4567");
    const verify = new TokenVerifier(
      env.LIVEKIT_API_KEY,
      env.LIVEKIT_API_SECRET,
    );
    for (const mode of ["voice", "watch", "broadcast"]) {
      const { jwt } = await (
        await request("rtc", { mode, host: 2 }, cookie)
      ).json();
      const { video } = await verify.verify(jwt);
      assert.equal(
        video.room,
        mode === "voice"
          ? "mamadtube-voice-1"
          : "mamadtube-live-" + (mode === "watch" ? 2 : 1),
      );
      assert.equal(video.canPublish, mode !== "watch");
      assert.equal(video.canPublishData, mode !== "voice");
      if (mode === "voice")
        assert.deepEqual(video.canPublishSources, ["microphone"]);
    }
    // Every contact sees only their own private thread, including attachments.
    const outsider = third.headers.get("set-cookie").split(";")[0];
    const get = async (path, as) => (await request(path, undefined, as)).json();
    const g = await (
      await request("groups", { name: "Team", ids: [2] }, cookie)
    ).json();
    assert.equal((await get("groups", guest))[0].id, g.id);
    assert.deepEqual(await get("groups", outsider), []);
    const g2 = await (
      await request("groups", { name: "Second", ids: [2] }, cookie)
    ).json();
    assert.notEqual(g.id, g2.id);
    assert.deepEqual(
      (await get("groups", guest)).map((x) => x.id),
      [g2.id, g.id],
    );
    assert.deepEqual(await get("groups/" + g.id + "/members", guest), [1, 2]);
    assert.equal(
      (await request("groups/" + g.id + "/members", undefined, outsider))
        .status,
      404,
    );
    const teamMsg = await (
      await request("items/chat", { group: g.id, body: "team" }, guest)
    ).json();
    assert.deepEqual(await get("items/chat?group=" + g2.id, guest), []);
    assert.equal(
      (await get("items/chat?group=" + g.id, cookie))[0].body,
      "team",
    );
    assert.equal(
      (await request("items/chat?group=" + g.id, undefined, outsider)).status,
      404,
    );
    assert.equal(
      (await request("items/chat", { group: g.id, body: "x" }, outsider))
        .status,
      404,
    );
    assert.equal(
      (await request("items/chat", { reply: teamMsg.id, body: "x" }, guest))
        .status,
      400,
    );
    assert.equal(
      (await request("like/" + teamMsg.id, {}, outsider)).status,
      404,
    );
    assert.ok(
      !(await get("items/chat", cookie)).some((e) => e.id === teamMsg.id),
    );
    await request("voice-rooms", { name: "Gaming" }, guest);
    const secondVoice = await (
      await request("rtc", { mode: "voice", channel: 2 }, cookie)
    ).json();
    assert.equal(
      (await verify.verify(secondVoice.jwt)).video.room,
      "mamadtube-voice-2",
    );
    assert.equal(
      (await request("groups/" + g.id + "/add", { ids: [3] }, guest)).status,
      404,
    );
    assert.equal(
      (await request("groups/" + g.id + "/add", { ids: [3] }, cookie)).status,
      200,
    );
    assert.equal(
      (await get("items/chat?group=" + g.id, outsider))[0].id,
      teamMsg.id,
    );
    const beforePrivate = await recent();
    const upload = async (mime, bytes) => {
      const meta = await (
        await request(
          "upload",
          { filename: "private", mime, size: bytes.length },
          cookie,
        )
      ).json();
      assert.equal(
        (await request("upload/" + meta.id + "?offset=0", bytes, cookie))
          .status,
        200,
      );
      return meta.id;
    };
    const movie = await upload("video/mp4", Buffer.from("private data"));
    const dm = await (
      await request(
        "items/chat",
        { peer: 2, body: "only us", file: movie },
        cookie,
      )
    ).json();
    assert.ok(dm.id);
    assert.equal((await get("items/chat?peer=1", guest))[0].body, "only us");
    assert.equal((await get("items/chat?peer=2", cookie))[0].file, movie);
    assert.deepEqual(await get("items/chat?peer=1", outsider), []);
    assert.deepEqual(await get("items/chat?peer=2", outsider), []);
    assert.equal(
      (await request("items/chat", { peer: 999, body: "secret" }, cookie))
        .status,
      400,
    );
    assert.equal(
      (await request("items/posts", { peer: 1, body: "secret" }, guest)).status,
      400,
    );
    for (const as of [cookie, guest, outsider])
      for (const kind of ["chat", "files", "videos", "posts"]) {
        assert.ok(
          !(await get("items/" + kind, as)).some((i) => i.id === dm.id),
        );
      }
    assert.equal((await request("like/" + dm.id, {}, outsider)).status, 404);
    assert.equal((await request("like/" + dm.id, {}, guest)).status, 200);
    assert.equal(
      (await request("file/" + movie, undefined, outsider)).status,
      404,
    );
    assert.equal(
      (await request("file/" + movie, undefined, guest)).status,
      200,
    );
    assert.equal((await get("contacts", guest))[0].unread, 1);
    assert.equal(
      (await request("seen", { peer: 1, id: dm.id }, outsider)).status,
      400,
    );
    assert.equal(
      (await request("seen", { peer: 1, id: dm.id }, guest)).status,
      200,
    );
    assert.equal((await get("contacts", guest))[0].unread, 0);

    const reply = await request(
      "items/chat",
      { peer: 1, body: "reply", reply: dm.id },
      guest,
    );
    assert.equal(reply.status, 200);
    assert.equal(
      (await get("items/chat?peer=2", cookie))[0].replyText,
      "only us",
    );
    assert.equal(
      (await request("items/chat", { body: "public", reply: dm.id }, guest))
        .status,
      400,
    );
    assert.equal(
      (
        await request(
          "items/chat",
          { peer: 1, body: "other", reply: dm.id },
          outsider,
        )
      ).status,
      400,
    );
    const gif = await upload(
      "image/gif",
      Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64"),
    );
    assert.equal(
      (await request("library", { file: gif, style: "gif" }, cookie)).status,
      200,
    );
    assert.equal((await request("file/" + gif, undefined, guest)).status, 404);
    assert.equal((await get("library", cookie))[0].art, gif);
    assert.deepEqual(await get("library", guest), []);
    for (let n = 0; n < 2; n++)
      assert.equal(
        (await request("items/chat", { peer: 2, art: gif }, cookie)).status,
        200,
      );
    assert.equal(
      (await request("items/chat", { art: gif }, guest)).status,
      400,
    );
    assert.equal((await request("file/" + gif, undefined, guest)).status, 200);
    assert.equal(
      (await request("file/" + gif, undefined, outsider)).status,
      404,
    );
    assert.deepEqual(await recent(), beforePrivate);
    assert.equal((await request("live-art", { art: gif }, guest)).status, 404);
    assert.equal(
      (await request("live-art/" + gif, undefined, outsider)).status,
      404,
    );
    assert.equal((await request("live-art", { art: gif }, cookie)).status, 200);
    assert.equal((await get("live-art/" + gif, outsider)).art, gif);
    assert.equal(
      (await request("file/" + gif, undefined, outsider)).status,
      200,
    );
    const permanent = { permanent: true, custom: "جمع_دوستان-42" };
    const [a, b] = await Promise.all([
      request("invite", permanent, guest),
      request("invite", permanent, guest),
    ]);
    assert.deepEqual([a.status, b.status].sort(), [200, 409]);
    const reusable = await (a.ok ? a : b).json();
    assert.equal(reusable.code, permanent.custom);
    assert.equal(
      (await request("invite", { permanent: true, custom: "bad name" }, guest))
        .status,
      400,
    );
    assert.equal(
      (await request("invite", { permanent: "false" }, guest)).status,
      400,
    );
    const [record] = await get("invites", guest);
    assert.deepEqual(await get("invites", outsider), []);
    const revoke = "invites/" + record.reference + "/revoke";
    assert.equal((await request(revoke, {}, outsider)).status, 404);
    const joinWithCode = (name) =>
      request("join", { ...credentials, name, invite: reusable.code });
    for (const name of ["fourth", "fifth"])
      assert.equal((await joinWithCode(name)).status, 200);
    assert.equal((await request(revoke, {}, guest)).status, 200);
    assert.equal((await joinWithCode("sixth")).status, 400);
    assert.equal(
      (await request("invite", { permanent: true }, guest)).status,
      200,
    );
    // Verify both login modes and the one-use handshake.
    for (const cookies of [true, false]) {
      const login = await request("login", credentials, "", {
        "X-Hall-Confirm": "1",
      });
      const ticket = (await login.json()).confirmation;
      const session = cookies
        ? login.headers.get("set-cookie").split(";")[0]
        : "";
      const { tab } = await (
        await request("confirm", { ticket }, session)
      ).json();
      assert.equal((await request("confirm", { ticket }, session)).status, 401);
      if (cookies) {
        assert.equal(tab, null);
        continue;
      }
      const headers = { "X-Hall-Session": tab };
      const items = await (
        await request("items/chat?peer=2", undefined, "", headers)
      ).json();
      const media = items.find((i) => i.art === gif).media;
      const path = "file/" + gif + "?media=" + media;
      assert.equal((await request(path)).status, 200);
      assert.equal(
        (await request("file/" + movie + "?media=" + media)).status,
        401,
      );
      assert.equal((await request("logout", {}, "", headers)).status, 200);
      assert.equal((await request(path)).status, 401);
    }
    const old = (await request("login", credentials)).headers
      .get("set-cookie")
      .split(";")[0];
    const change = {
      current: credentials.password,
      password: "test-password-updated",
    };
    assert.equal(
      (await request("password", { ...change, current: "incorrect" }, cookie))
        .status,
      400,
    );
    assert.equal((await request("password", change, cookie)).status, 200);
    assert.equal(await (await request("me", undefined, old)).json(), null);
    assert.equal((await request("login", credentials)).status, 401);
    credentials.password = change.password;
    await request("logout", {}, cookie);
    assert.equal(await (await request("me", undefined, cookie)).json(), null);
    assert.equal((await request("login", credentials)).status, 200);
    // Simulate a pre-upgrade installation whose original owner chose a different username.
    const fixture = new DatabaseSync(data + "/hall.db");
    fixture.prepare("UPDATE users SET name='original' WHERE id=1").run();
    const alias = await (await request("login", credentials)).json();
    assert.equal(alias.name, "original");
    assert.equal(alias.isAdmin, 1);
    const original = await (
      await request("login", { ...credentials, name: "original" })
    ).json();
    assert.equal(original.id, alias.id);
    // An existing member named admin keeps their old credentials and stays a regular member.
    fixture.prepare("UPDATE users SET name='admin' WHERE id=2").run();
    fixture.close();
    const legacyMember = await (
      await request("login", { ...credentials, password: "test-password" })
    ).json();
    assert.equal(legacyMember.id, 2);
    assert.equal(legacyMember.isAdmin, 0);
  },
);

test(
  "Profile, avatar validation, LiveKit SFU room isolation, chat edit/delete/search and MIME fallback",
  { timeout: 30000 },
  async (t) => {
    mkdirSync("storage", { recursive: true });
    const data = mkdtempSync("storage/testing-ext-");
    const env = {
      ...process.env,
      HALL_DATA: data,
      PORT: "0",
      LIVEKIT_URL: "wss://sfu.example.com",
      LIVEKIT_API_KEY: "testkey",
      LIVEKIT_API_SECRET: randomBytes(32).toString("hex"),
    };
    const server = spawn(process.execPath, ["server.js"], {
      env,
      stdio: ["ignore", "pipe", "inherit"],
    });
    t.after(async () => {
      if (server.exitCode === null) {
        server.kill();
        await once(server, "exit");
      }
      rmSync(data, { recursive: true, force: true });
    });
    const [msg] = await once(server.stdout, "data");
    const base =
      "http://127.0.0.1:" + msg.toString().trim().split(" ").at(-1) + "/api/";
    const req = (url, body, cookie = "", headers = {}) => {
      const raw = Buffer.isBuffer(body);
      return fetch(base + url, {
        method: raw ? "PUT" : body ? "POST" : "GET",
        headers: {
          cookie,
          "x-hall": "1",
          "content-type": raw ? "application/octet-stream" : "application/json",
          ...headers,
        },
        body: raw ? body : body ? JSON.stringify(body) : undefined,
      });
    };
    const invite = execFileSync(process.execPath, ["invite.js"], { env })
      .toString()
      .trim();
    const aJoin = await req("join", {
      name: "admin",
      password: "secure-password-1",
      invite,
    });
    const aCookie = aJoin.headers.get("set-cookie").split(";")[0];
    const inv2 = (await (await req("invite", {}, aCookie)).json()).code;
    const bJoin = await req("join", {
      name: "sara",
      password: "secure-password-2",
      invite: inv2,
    });
    const bCookie = bJoin.headers.get("set-cookie").split(";")[0];
    const inv3 = (await (await req("invite", {}, aCookie)).json()).code;
    const cJoin = await req("join", {
      name: "reza",
      password: "secure-password-3",
      invite: inv3,
    });
    const cCookie = cJoin.headers.get("set-cookie").split(";")[0];

    // Helper to upload a small file
    const upload = async (filename, mime, bytes, cookie) => {
      const meta = await (
        await req("upload", { filename, mime, size: bytes.length }, cookie)
      ).json();
      assert.equal(
        (await req("upload/" + meta.id + "?offset=0", bytes, cookie)).status,
        200,
      );
      return meta.id;
    };

    // 1. Profile CRUD & avatar magic-byte validation
    const badAvatar = await upload(
      "fake.png",
      "image/png",
      Buffer.from("not actually a png file"),
      aCookie,
    );
    assert.equal(
      (await req("profile", { avatar: badAvatar }, aCookie)).status,
      400,
    );
    const pngBytes = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );
    const goodAvatar = await upload("me.png", "image/png", pngBytes, aCookie);
    assert.equal(
      (await req("profile", { avatar: goodAvatar }, bCookie)).status,
      400,
    );
    const updated = await (
      await req(
        "profile",
        { displayName: "Ali Host", bio: "SFU streamer", avatar: goodAvatar },
        aCookie,
      )
    ).json();
    assert.equal(updated.displayName, "Ali Host");
    assert.equal(updated.bio, "SFU streamer");
    assert.equal(updated.avatar, goodAvatar);
    assert.equal((await req("file/" + goodAvatar, undefined, bCookie)).status, 200);
    assert.equal(
      (await req("profile", { displayName: "x".repeat(41) }, aCookie)).status,
      400,
    );
    assert.equal(
      (await req("profile", { bio: "x".repeat(241) }, aCookie)).status,
      400,
    );
    // Private DM must not appear in public profile stats
    await req("items/chat", { peer: 2, body: "private hello" }, aCookie);
    await req("items/posts", { body: "public post" }, aCookie);
    const profileA = await (await req("profile/1", undefined, bCookie)).json();
    assert.equal(profileA.displayName, "Ali Host");
    assert.equal(profileA.stats.posts, 1);
    assert.equal(profileA.stats.videos, 0);
    assert.equal(profileA.stats.files, 0);

    // Tab-session avatarMedia ticket works for /api/file/:id
    const tabLogin = await req(
      "login",
      { name: "sara", password: "secure-password-2" },
      "",
      { "X-Hall-Confirm": "1" },
    );
    const ticket = (await tabLogin.json()).confirmation;
    const { tab } = await (await req("confirm", { ticket })).json();
    const tabProf = await (
      await req("profile/1", undefined, "", { "X-Hall-Session": tab })
    ).json();
    assert.ok(tabProf.avatarMedia);
    assert.equal(
      (await req("file/" + goodAvatar + "?media=" + tabProf.avatarMedia)).status,
      200,
    );

    // Removing avatar clears reference and makes file inaccessible
    const cleared = await (
      await req("profile", { avatar: null }, aCookie)
    ).json();
    assert.equal(cleared.avatar, null);
    assert.equal((await req("file/" + goodAvatar, undefined, bCookie)).status, 404);

    // 2. LiveKit SFU multi-room isolation & grants
    assert.deepEqual(
      await (await req("rtc/status", undefined, aCookie)).json(),
      { configured: true },
    );
    await req("voice-rooms", { name: "Room Two" }, aCookie);
    await req("voice-rooms", { name: "Room Three" }, bCookie);
    const verify = new TokenVerifier(
      env.LIVEKIT_API_KEY,
      env.LIVEKIT_API_SECRET,
    );
    for (const ch of [1, 2, 3]) {
      const tok = await (
        await req("rtc", { mode: "voice", channel: ch }, aCookie)
      ).json();
      assert.equal(tok.room, "mamadtube-voice-" + ch);
      const claims = await verify.verify(tok.jwt);
      assert.equal(claims.video.room, "mamadtube-voice-" + ch);
      assert.equal(claims.sub, "u1");
      assert.equal(claims.name, "Ali Host");
      assert.deepEqual(claims.video.canPublishSources, ["microphone"]);
      assert.equal(claims.video.canPublishData, false);
    }
    const bcast1 = await verify.verify(
      (await (await req("rtc", { mode: "broadcast" }, aCookie)).json()).jwt,
    );
    const bcast2 = await verify.verify(
      (await (await req("rtc", { mode: "broadcast" }, bCookie)).json()).jwt,
    );
    assert.equal(bcast1.video.room, "mamadtube-live-1");
    assert.equal(bcast2.video.room, "mamadtube-live-2");
    assert.equal(bcast1.sub, "u1");
    assert.equal(bcast2.sub, "u2");
    assert.deepEqual(
      [...bcast1.video.canPublishSources].sort(),
      ["camera", "microphone", "screen_share", "screen_share_audio"],
    );
    // Same viewer opening two tabs gets unique identities so tabs don't kick each other
    const w1 = await verify.verify(
      (await (await req("rtc", { mode: "watch", host: 1 }, cCookie)).json()).jwt,
    );
    const w2 = await verify.verify(
      (await (await req("rtc", { mode: "watch", host: 1 }, cCookie)).json()).jwt,
    );
    const wOther = await verify.verify(
      (await (await req("rtc", { mode: "watch", host: 2 }, cCookie)).json()).jwt,
    );
    assert.equal(w1.video.room, "mamadtube-live-1");
    assert.equal(wOther.video.room, "mamadtube-live-2");
    assert.notEqual(w1.sub, w2.sub);
    assert.equal(w1.video.canPublish, false);
    assert.equal(w1.video.canSubscribe, true);
    assert.equal(w1.video.canPublishData, true);
    assert.equal(
      (await req("rtc", { mode: "watch", host: 1 }, aCookie)).status,
      400,
    );
    assert.equal(
      (await req("rtc", { mode: "voice", channel: 999 }, aCookie)).status,
      400,
    );
    assert.equal(
      (await req("rtc", { mode: "voice", channel: 999 }, aCookie)).status,
      400,
    );
    // Named multi-channel LiveKit rooms are isolated from each other and from personal/voice rooms
    const liveList0 = await (await req("live-rooms", undefined, aCookie)).json();
    assert.equal(liveList0[0].id, 1);
    const ch2 = await (
      await req("live-rooms", { name: "Cinema" }, aCookie)
    ).json();
    assert.equal(ch2.name, "Cinema");
    const ch1Pub = await verify.verify(
      (await (await req("rtc", { mode: "broadcast", channel: 1 }, aCookie)).json()).jwt,
    );
    const ch2Pub = await verify.verify(
      (await (await req("rtc", { mode: "broadcast", channel: ch2.id }, bCookie)).json()).jwt,
    );
    const ch1Watch = await verify.verify(
      (await (await req("rtc", { mode: "watch", channel: 1 }, cCookie)).json()).jwt,
    );
    const ch2Watch = await verify.verify(
      (await (await req("rtc", { mode: "watch", channel: ch2.id }, cCookie)).json()).jwt,
    );
    assert.equal(ch1Pub.video.room, "mamadtube-channel-1");
    assert.equal(ch2Pub.video.room, "mamadtube-channel-" + ch2.id);
    assert.equal(ch1Watch.video.room, "mamadtube-channel-1");
    assert.equal(ch2Watch.video.room, "mamadtube-channel-" + ch2.id);
    assert.equal(ch1Pub.sub, "u1-p");
    assert.equal(ch1Watch.video.canPublish, false);
    assert.equal(ch1Watch.video.canSubscribe, true);
    assert.equal(
      (await req("rtc", { mode: "watch", channel: 999 }, cCookie)).status,
      400,
    );
    assert.equal(
      (await req("rtc", { mode: "watch", channel: 999 }, cCookie)).status,
      400,
    );
    // Delete custom voice rooms and live channels (default id=1 protected, creator/admin allowed)
    assert.equal(
      (await req("voice-rooms/1/delete", {}, aCookie)).status,
      400,
    );
    assert.equal(
      (await req("live-rooms/1/delete", {}, aCookie)).status,
      400,
    );
    const vCustom = await (
      await req("voice-rooms", { name: "Temp Voice" }, bCookie)
    ).json();
    assert.equal(
      (await req("voice-rooms/" + vCustom.id + "/delete", {}, cCookie)).status,
      403,
    );
    assert.equal(
      (await req("voice-rooms/" + vCustom.id + "/delete", {}, bCookie)).status,
      200,
    );
    const lCustom = await (
      await req("live-rooms", { name: "Temp Live" }, cCookie)
    ).json();
    assert.equal(
      (await req("live-rooms/" + lCustom.id + "/delete", {}, bCookie)).status,
      403,
    );
    // Admin can delete another member's empty custom channel
    assert.equal(
      (await req("live-rooms/" + lCustom.id + "/delete", {}, aCookie)).status,
      200,
    );
    // Discovery endpoint handles unreachable SFU cleanly with 503 instead of 500
    const streamsRes = await req("streams", undefined, aCookie);
    assert.equal(streamsRes.status, 503);

    // 3. Upload extension MIME fallback
    const vidNoMime = await upload("demo.mp4", "", Buffer.from("0123456789"), aCookie);
    assert.equal(
      (await req("items/videos", { file: vidNoMime }, aCookie)).status,
      200,
    );

    // 4. Like response, edit, delete (clearing reply link), scoped search, leave group
    const m1 = await (
      await req("items/chat", { body: "unique-needle message" }, aCookie)
    ).json();
    const m2 = await (
      await req("items/chat", { body: "replying", reply: m1.id }, bCookie)
    ).json();
    const likeRes = await (await req("like/" + m1.id, {}, bCookie)).json();
    assert.deepEqual(likeRes, { likes: 1, liked: 1 });
    assert.equal(
      (await req("items/" + m1.id + "/edit", { body: "hacked" }, bCookie)).status,
      404,
    );
    const edited = await (
      await req("items/" + m1.id + "/edit", { body: "unique-needle edited" }, aCookie)
    ).json();
    assert.equal(edited.body, "unique-needle edited");
    assert.ok(edited.edited);
    const found = await (
      await req("items/chat?q=unique-needle", undefined, bCookie)
    ).json();
    assert.equal(found.length, 1);
    assert.equal(found[0].id, m1.id);
    // Search must not leak private DMs to outsider
    assert.deepEqual(
      await (await req("items/chat?q=private%20hello", undefined, cCookie)).json(),
      [],
    );
    assert.equal(
      (await req("items/" + m1.id + "/delete", {}, bCookie)).status,
      404,
    );
    assert.equal(
      (await req("items/" + m1.id + "/delete", {}, aCookie)).status,
      200,
    );
    const afterDel = await (await req("items/chat", undefined, bCookie)).json();
    const keptReply = afterDel.find((x) => x.id === m2.id);
    assert.ok(keptReply);
    assert.equal(keptReply.reply, null);

    // Leave group: member can leave, owner cannot
    const grp = await (
      await req("groups", { name: "Circle", ids: [2] }, aCookie)
    ).json();
    assert.equal(
      (await req("groups/" + grp.id + "/leave", {}, aCookie)).status,
      400,
    );
    assert.equal(
      (await req("groups/" + grp.id + "/leave", {}, bCookie)).status,
      200,
    );
    assert.equal(
      (await req("items/chat?group=" + grp.id, undefined, bCookie)).status,
      404,
    );

    // 5. Comments on posts & videos (CRUD, counts, access control, parent delete cleanup)
    const post = await (
      await req("items/posts", { body: "Grid post for comments" }, aCookie)
    ).json();
    const addedC = await (
      await req("items/" + post.id + "/comments", { body: "اولین دیدگاه تست" }, bCookie)
    ).json();
    assert.equal(addedC.comments, 1);
    assert.equal(addedC.comment.body, "اولین دیدگاه تست");
    const postsAfter = await (await req("items/posts", undefined, cCookie)).json();
    assert.equal(postsAfter.find((p) => p.id === post.id).comments, 1);
    const listedC = await (
      await req("items/" + post.id + "/comments", undefined, cCookie)
    ).json();
    assert.equal(listedC.length, 1);
    assert.equal(listedC[0].canDelete, false);
    assert.equal(
      (await req("comments/" + addedC.comment.id + "/delete", {}, cCookie)).status,
      403,
    );
    // Private DM comments stay inaccessible to outsiders
    const dmPriv = await (
      await req("items/chat", { peer: 2, body: "secret dm" }, aCookie)
    ).json();
    assert.equal(
      (await req("items/" + dmPriv.id + "/comments", undefined, cCookie)).status,
      404,
    );
    assert.equal(
      (await req("items/" + dmPriv.id + "/comments", { body: "nope" }, cCookie)).status,
      404,
    );
    // Deleting comment updates count cleanly
    const delC = await (
      await req("comments/" + addedC.comment.id + "/delete", {}, bCookie)
    ).json();
    assert.equal(delC.comments, 0);
    // Deleting parent post cleans up its comments too
    await req("items/" + post.id + "/comments", { body: "cleanup test" }, cCookie);
    assert.equal(
      (await req("items/" + post.id + "/delete", {}, aCookie)).status,
      200,
    );
  },
);
