// Router lab only: HTTPS in front of the API (lab CA) + a file server for the router.
// In the lab dir: touch "down" = API outage (connections reset); touch "corrupt" = one reply line is damaged.
import fs from "node:fs"; import http from "node:http"; import https from "node:https"; import path from "node:path";
const dir = process.argv[2]; // lab working directory (tls/, files/, down, corrupt)
const log = (m) => fs.appendFileSync(path.join(dir, "proxy.log"), `${new Date().toISOString()} ${m}\n`);
https.createServer({ cert: fs.readFileSync(`${dir}/tls/server.crt`), key: fs.readFileSync(`${dir}/tls/server.key`) }, (req, res) => {
  if (fs.existsSync(`${dir}/down`)) { log(`DOWN ${req.method} ${req.url}`); req.socket.destroy(); return; }
  const chunks = []; req.on("data", (c) => chunks.push(c)); req.on("end", () => {
    const body = Buffer.concat(chunks);
    if (req.url.startsWith("/api/wifi/sync")) fs.writeFileSync(`${dir}/last-report.txt`, body);
    const up = http.request({ host: "127.0.0.1", port: 3000, path: req.url, method: req.method, headers: { ...req.headers, "content-length": body.length } }, (r) => {
      const out = []; r.on("data", (c) => out.push(c)); r.on("end", () => { let text = Buffer.concat(out); if (req.url.startsWith("/api/wifi/sync") && fs.existsSync(`${dir}/corrupt`)) text = Buffer.from(String(text).replace(/\n(add|del|set) /, "\nrm  ")); if (req.url.startsWith("/api/wifi/sync")) fs.writeFileSync(`${dir}/last-reply.txt`, text); log(`${req.method} ${req.url} -> ${r.statusCode} (${text.length}b)`); res.writeHead(r.statusCode, r.headers); res.end(text); });
    });
    up.on("error", (e) => { log(`ERR ${e.message}`); res.writeHead(502); res.end(); }); up.end(body);
  });
}).listen(3443, "127.0.0.1");
http.createServer((req, res) => { const f = path.join(dir, "files", path.basename(req.url)); if (fs.existsSync(f)) res.end(fs.readFileSync(f)); else { res.writeHead(404); res.end(); } }).listen(3080, "127.0.0.1");
