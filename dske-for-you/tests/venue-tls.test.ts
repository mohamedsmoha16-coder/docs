import { X509Certificate } from "node:crypto";
import { mkdtempSync, statSync } from "node:fs";
import https from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { ensureVenueTls } from "../server/wifi/venue-tls";

const IPS = ["127.0.0.1", "192.168.88.20"];
const fresh = () => mkdtempSync(path.join(tmpdir(), "dske-tls-"));
const sans = (pem: string) => (new X509Certificate(pem).subjectAltName ?? "").split(", ").map((s) => s.replace("IP Address:", "")).sort();

/** A real TLS handshake against a server using the venue certificate; resolves the reply or the error code. */
async function handshake(tls: { certPem: string; keyPem: string }, ca?: string) {
  const server = https.createServer({ cert: tls.certPem, key: tls.keyPem }, (_q, s) => s.end("ok")).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const { port } = server.address() as AddressInfo;
  try {
    return await new Promise<string>((resolve) => {
      https.get({ host: "127.0.0.1", port, path: "/", ca, agent: false }, (res) => { let b = ""; res.on("data", (c) => (b += c)); res.on("end", () => resolve(b)); })
        .on("error", (e: NodeJS.ErrnoException) => resolve(e.code ?? e.message));
    });
  } finally {
    server.close();
  }
}

describe("venue certificate authority (router ↔ venue server over HTTPS without a domain)", () => {
  it("makes a CA once and a server certificate for the PC's addresses, signed by it", () => {
    const dir = fresh();
    const tls = ensureVenueTls({ dir, ips: IPS });
    const ca = new X509Certificate(tls.caPem);
    const server = new X509Certificate(tls.certPem);
    expect(ca.ca).toBe(true);
    expect(ca.subject).toMatch(/CN=Dske Venue CA [0-9a-f]{6}/);
    expect(server.ca).toBe(false);
    expect(server.checkIssued(ca) && server.verify(ca.publicKey)).toBe(true);
    expect(sans(tls.certPem)).toEqual(IPS);
    expect(tls.caFingerprint).toMatch(/^[0-9a-f]{64}$/);
    if (process.platform !== "win32") {
      expect(statSync(path.join(dir, "ca.key")).mode & 0o777).toBe(0o600);
      expect(statSync(path.join(dir, "server.key")).mode & 0o777).toBe(0o600);
    }
  });

  it("keeps the same CA (the router trusts it) and re-issues the server certificate only when needed", () => {
    const dir = fresh();
    const first = ensureVenueTls({ dir, ips: IPS });
    const again = ensureVenueTls({ dir, ips: IPS });
    expect(again.certPem).toBe(first.certPem); // nothing changed: same certificate
    const moved = ensureVenueTls({ dir, ips: ["127.0.0.1", "192.168.1.50"] });
    expect(moved.caFingerprint).toBe(first.caFingerprint);
    expect(moved.certPem).not.toBe(first.certPem);
    expect(sans(moved.certPem)).toEqual(["127.0.0.1", "192.168.1.50"]);
    const later = ensureVenueTls({ dir, ips: ["127.0.0.1", "192.168.1.50"], now: new Date(Date.now() + 810 * 86_400_000) });
    expect(later.caFingerprint).toBe(first.caFingerprint);
    expect(later.certPem).not.toBe(moved.certPem); // renewed before it expires
  });

  it("a client that trusts the venue CA connects; without it, or with another venue's CA, it is refused", async () => {
    const tls = ensureVenueTls({ dir: fresh(), ips: IPS });
    const other = ensureVenueTls({ dir: fresh(), ips: IPS });
    expect(await handshake(tls, tls.caPem)).toBe("ok");
    expect(await handshake(tls)).toMatch(/UNABLE_TO_VERIFY_LEAF_SIGNATURE|SELF_SIGNED|UNABLE_TO_GET_ISSUER/);
    expect(await handshake(tls, other.caPem)).toMatch(/UNABLE_TO_VERIFY_LEAF_SIGNATURE|SELF_SIGNED|UNABLE_TO_GET_ISSUER/);
  });
});
