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
    const invite = execFileSync(process.execPath, ["invite.js"], { env })
      .toString()
      .trim();
    const credentials = { name: "member", password: "test-password", invite };
    const join = await request("join", credentials);
    assert.equal(join.status, 200);
    const cookie = join.headers.get("set-cookie").split(";")[0];
    assert.equal(
      (await request("join", { ...credentials, name: "other" })).status,
      400,
    );
    const code = (await (await request("invite", {}, cookie)).json()).code;
    const second = await request("join", {
      ...credentials,
      name: "other",
      invite: code,
    });
    const guest = second.headers.get("set-cookie").split(";")[0];
    assert.equal((await request("invite", {}, guest)).status, 403);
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
      const { jwt } = await (await request("rtc", { mode }, cookie)).json();
      const { video } = await verify.verify(jwt);
      assert.equal(video.canPublish, mode !== "watch");
      if (mode === "voice")
        assert.deepEqual(video.canPublishSources, ["microphone"]);
    }
    await request("logout", {}, cookie);
    assert.equal(await (await request("me", undefined, cookie)).json(), null);
    assert.equal((await request("login", credentials)).status, 200);
  },
);
