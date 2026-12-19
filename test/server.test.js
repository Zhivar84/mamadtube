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
