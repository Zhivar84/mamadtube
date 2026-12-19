import test from "node:test";
import assert from "node:assert/strict";
import { profiles, publishVideo } from "../src/quality.js";
import { Track } from "livekit-client";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, writeFile, readFile, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createServer } from "node:net";

test("Manual camera and screen targets match encoder limits; failed capture is released", async (t) => {
  const requested = [];
  let stops = 0,
    settings;
  const source = { getSettings: () => settings, stop: () => stops++ };
  const capture = async ({ video }) => {
    requested.push(video);
    return {
      getTracks: () => [source],
      getVideoTracks: () => [source],
      getAudioTracks: () => [],
    };
  };
  const prev = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: capture, getDisplayMedia: capture },
  });
  t.after(() => {
    if (prev) Object.defineProperty(navigator, "mediaDevices", prev);
    else delete navigator.mediaDevices;
  });
  const published = [];
  const room = {
    state: "connected",
    localParticipant: {
      publishTrack: async (track, opts) => {
        published.push(opts);
        return { track };
      },
    },
  };
  assert.equal(Object.keys(profiles).length, 8);
  for (const screen of [false, true]) {
    for (const [name, [width, height, frameRate, kbps]] of Object.entries(
      profiles,
    )) {
      settings = { width, height, frameRate };
      await publishVideo(room, screen, name);
      const opts = published.at(-1);
      assert.equal(
        opts.source,
        screen ? Track.Source.ScreenShare : Track.Source.Camera,
      );
      assert.deepEqual(opts[screen ? "screenShareEncoding" : "videoEncoding"], {
        maxFramerate: frameRate,
        maxBitrate: kbps * 1000,
      });
      for (const [key, value] of Object.entries(settings))
        assert.equal(requested.at(-1)[key][screen ? "max" : "exact"], value);
      assert.equal(opts.simulcast, true);
    }
    for (const values of [
      [1920, 1080, 30],
      [1280, 720, 60],
      [2560, 1440, 60],
    ]) {
      const [width, height, frameRate] = values;
      settings = { width, height, frameRate };
      await assert.rejects(publishVideo(room, screen, "1080p60"), /Source/);
    }
  }
  assert.equal(published.length, 16);
  assert.equal(stops, 6);
});
test("Installer skips occupied ports and keeps self-hosted credentials on upgrades", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "mamad-ports-"));
  const server = createServer();
  t.after(async () => {
    server.close();
    await rm(cwd, { recursive: true, force: true });
  });
  await new Promise((resolve) => server.listen(0, "0.0.0.0", resolve));
  const port = server.address().port;
  await writeFile(join(cwd, ".env"), "PORT=" + port + "\n");
  await mkdir(join(cwd, ".runtime"));
  const run = (arg) =>
    promisify(execFile)(process.execPath, [resolve("ports.js"), arg], {
      cwd,
      env: { ...process.env, SFU_PUBLIC_IP: "127.0.0.1" },
    });
  await run("app");
  const read = () => readFile(join(cwd, ".env"), "utf8");
  assert.notEqual(Number((await read()).match(/PORT=(\d+)/)[1]), port);
  await run("tube.example.com");
  const first = await read();
  assert.match(first, /LIVEKIT_API_SECRET=[a-f0-9]{64}/);
  await run("tube.example.com");
  assert.equal(await read(), first);
  const ports = JSON.parse(
    await readFile(join(cwd, ".runtime/sfu.json"), "utf8"),
  );
  assert.equal(new Set(Object.values(ports)).size, 5);
  const yaml = await readFile(join(cwd, ".runtime/livekit.yaml"), "utf8");
  assert.match(yaml, /turn:\n  enabled: true\n  domain: tube\.example\.com/);
  assert.match(yaml, /udp_port: \d+/);
  assert.match(yaml, /relay_range_start: 30000/);
});
