import { lookup } from "node:dns/promises";
import net from "node:net";
import dgram from "node:dgram";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";

const env = fs.readFileSync(".env", "utf8");
const { parseEnv } = await import("node:util");
const settings = parseEnv(env);
const reserved = new Set([80, 443]);
function available(port, udp) {
  return new Promise((resolve, reject) => {
    const socket = udp ? dgram.createSocket("udp4") : net.createServer();
    socket.once("error", (err) =>
      ["EADDRINUSE", "EACCES"].includes(err.code)
        ? resolve(false)
        : reject(err),
    );
    const ready = () => socket.close(() => resolve(true));
    if (udp) socket.bind(port, "0.0.0.0", ready);
    else socket.listen(port, "0.0.0.0", ready);
  });
}
async function pick(preferred, udp = false) {
  if (!Number.isInteger(preferred) || preferred < 1024 || preferred > 65535)
    throw Error("Invalid port");
  for (let i = 0; i < 100; i++) {
    const port = preferred + i <= 65535 ? preferred + i : 1024 + i;
    if (reserved.has(port) || !(await available(port, udp))) continue;
    reserved.add(port);
    if (port !== preferred) console.error(preferred + " occupied → " + port);
    return port;
  }
  throw Error("No free port near " + preferred);
}
function update(fields) {
  let s = env;
  for (const [key, value] of Object.entries(fields)) {
    const line = key + "=" + value;
    const re = new RegExp("^" + key + "=.*$", "m");
    s = re.test(s) ? s.replace(re, line) : s.trimEnd() + "\n" + line + "\n";
  }
  fs.writeFileSync(".env.next", s, { mode: 0o600 });
  fs.renameSync(".env.next", ".env");
}
if (process.argv[2] === "app") {
  const port = await pick(Number(settings.PORT || 3000));
  update({ PORT: port });
} else {
  const domain = process.argv[2];
  if (!/^[a-z0-9.-]+$/.test(domain) || !domain?.includes("."))
    throw Error("Invalid domain");
  reserved.add(Number(settings.PORT || 3000));
  const ip =
    process.env.SFU_PUBLIC_IP || (await lookup(domain, { family: 4 })).address;
  if (!net.isIPv4(ip))
    throw Error("Set SFU_PUBLIC_IP to the server IPv4 address");
  const dir = ".runtime/";
  const previous = fs.existsSync(dir + "sfu.json")
    ? JSON.parse(fs.readFileSync(dir + "sfu.json"))
    : null;
  const running = process.argv[3] === "active";
  const ports =
    running && previous && previous.turnUdp && previous.turnTls
      ? previous
      : {
          http: running && previous?.http ? previous.http : await pick(previous?.http || 7880),
          tcp: running && previous?.tcp ? previous.tcp : await pick(previous?.tcp || 7881),
          udp: running && previous?.udp ? previous.udp : await pick(previous?.udp || 7882, true),
          turnUdp: await pick(previous?.turnUdp || 3478, true),
          turnTls: await pick(previous?.turnTls || 5349),
        };
  const key = previous
    ? settings.LIVEKIT_API_KEY
    : randomBytes(12).toString("hex");
  const secret = previous
    ? settings.LIVEKIT_API_SECRET
    : randomBytes(32).toString("hex");
  if (!/^[a-f0-9]{24}$/.test(key) || !/^[a-f0-9]{64}$/.test(secret))
    throw Error("Check LiveKit credentials");
  const { http, tcp, udp, turnUdp, turnTls } = ports;
  for (const x of [http, tcp, udp, turnUdp, turnTls])
    if (!Number.isInteger(x) || x < 1024 || x > 65535)
      throw Error("Bad SFU port");
  // Bind strictly to the matching non-loopback interface so duplicate TUN/VPN
  // addresses (e.g. ctunnel/WireGuard) never break LiveKit startup.
  let boundIface = null;
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    if (
      addrs?.some(
        (a) => a.family === "IPv4" && !a.internal && a.address === ip,
      )
    ) {
      boundIface = name;
      break;
    }
  }
  const bindYaml = boundIface
    ? [
        "  ips:",
        "    includes:",
        '      - "' + ip + '/32"',
        "  interfaces:",
        "    includes:",
        '      - "' + boundIface + '"',
      ]
    : [];
  if (boundIface)
    console.error("SFU media bound to " + boundIface + " (" + ip + ")");
  const certBase = path.resolve(
    dir,
    "tls/caddy/certificates/acme-v02.api.letsencrypt.org-directory",
    domain,
    domain,
  );
  const certFile = certBase + ".crt";
  const keyFile = certBase + ".key";
  const hasTurnTls = fs.existsSync(certFile) && fs.existsSync(keyFile);
  const turnYaml = [
    "turn:",
    "  enabled: true",
    "  domain: " + domain,
    "  udp_port: " + turnUdp,
    "  relay_range_start: 30000",
    "  relay_range_end: 30100",
    ...(hasTurnTls
      ? [
          "  tls_port: " + turnTls,
          '  cert_file: "' + certFile + '"',
          '  key_file: "' + keyFile + '"',
        ]
      : []),
  ];
  fs.writeFileSync(
    dir + "livekit.yaml",
    [
      "port: " + http,
      'bind_addresses: ["127.0.0.1"]',
      "rtc:",
      "  tcp_port: " + tcp,
      "  udp_port: " + udp,
      "  node_ip: " + ip,
      ...bindYaml,
      ...turnYaml,
      "keys:",
      '  "' + key + '": "' + secret + '"',
      "room:",
      "  auto_create: true",
      "  empty_timeout: 60",
      "  departure_timeout: 15",
      "",
    ].join("\n"),
    { mode: 0o600 },
  );
  update({
    LIVEKIT_URL: "wss://" + domain,
    LIVEKIT_INTERNAL_URL: "http://127.0.0.1:" + http,
    LIVEKIT_API_KEY: key,
    LIVEKIT_API_SECRET: secret,
  });
  fs.writeFileSync(dir + "sfu.json", JSON.stringify(ports));
  console.log(http, tcp, udp, turnUdp, turnTls);
}
