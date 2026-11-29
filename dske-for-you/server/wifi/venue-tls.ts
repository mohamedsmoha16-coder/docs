// The venue's own certificate authority, for the router ↔ venue-server link. A venue PC has no public domain, so it
// issues its own server certificate (covering its network addresses) from a CA made once on that PC. The router script
// embeds the CA and keeps certificate checking on: a server not signed by this CA is refused (checked on RouterOS
// 7.16.2). Files live in VENUE_TLS_DIR (default data/tls, git-ignored); keys are written owner-only (0600).
import { createHash, generateKeyPairSync, randomBytes, X509Certificate } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import path from "node:path";
import forge from "node-forge";

export type VenueTls = { caPem: string; certPem: string; keyPem: string; ips: string[]; caFingerprint: string; port: number };

const DAY = 86_400_000;
const CA_YEARS = 10;
const SERVER_DAYS = 825;
const RENEW_WITHIN_DAYS = 30;

/** The PC's own IPv4 addresses (what the router dials), plus VENUE_TLS_EXTRA_IPS and loopback. */
export function venueAddresses(extra = process.env.VENUE_TLS_EXTRA_IPS ?? ""): string[] {
  const own = Object.values(networkInterfaces()).flat().filter((a) => a && a.family === "IPv4" && !a.internal).map((a) => a!.address);
  const added = extra.split(",").map((s) => s.trim()).filter((s) => /^\d{1,3}(\.\d{1,3}){3}$/.test(s));
  return [...new Set(["127.0.0.1", ...own, ...added])].sort();
}

const serial = () => `0${randomBytes(15).toString("hex")}`; // positive: the leading hex digit is 0
const fingerprint = (pem: string) => createHash("sha256").update(new X509Certificate(pem).raw).digest("hex");

function newKeyPair() {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const keyPem = privateKey.export({ type: "pkcs1", format: "pem" }).toString();
  return { keyPem, key: forge.pki.privateKeyFromPem(keyPem), pub: forge.pki.publicKeyFromPem(publicKey.export({ type: "spki", format: "pem" }).toString()) };
}

function makeCa(now: Date) {
  const pair = newKeyPair();
  const cert = forge.pki.createCertificate();
  cert.publicKey = pair.pub;
  cert.serialNumber = serial();
  cert.validity.notBefore = new Date(now.getTime() - DAY);
  cert.validity.notAfter = new Date(now.getTime() + CA_YEARS * 365 * DAY);
  const name = [{ name: "commonName", value: `Dske Venue CA ${randomBytes(3).toString("hex")}` }, { name: "organizationName", value: "Dske for you" }];
  cert.setSubject(name);
  cert.setIssuer(name);
  cert.setExtensions([{ name: "basicConstraints", cA: true, critical: true }, { name: "keyUsage", keyCertSign: true, cRLSign: true, critical: true }, { name: "subjectKeyIdentifier" }]);
  cert.sign(pair.key, forge.md.sha256.create());
  return { caPem: forge.pki.certificateToPem(cert), caKeyPem: pair.keyPem };
}

function makeServerCert(caPem: string, caKeyPem: string, ips: string[], now: Date) {
  const ca = forge.pki.certificateFromPem(caPem);
  const pair = newKeyPair();
  const cert = forge.pki.createCertificate();
  cert.publicKey = pair.pub;
  cert.serialNumber = serial();
  cert.validity.notBefore = new Date(now.getTime() - DAY);
  cert.validity.notAfter = new Date(now.getTime() + SERVER_DAYS * DAY);
  cert.setSubject([{ name: "commonName", value: ips.find((ip) => ip !== "127.0.0.1") ?? "127.0.0.1" }]);
  cert.setIssuer(ca.subject.attributes);
  cert.setExtensions([
    { name: "basicConstraints", cA: false },
    { name: "keyUsage", digitalSignature: true, keyEncipherment: true, critical: true },
    { name: "extKeyUsage", serverAuth: true },
    { name: "subjectAltName", altNames: ips.map((ip) => ({ type: 7, ip })) },
    { name: "authorityKeyIdentifier", keyIdentifier: ca.generateSubjectKeyIdentifier().getBytes() },
  ]);
  cert.sign(forge.pki.privateKeyFromPem(caKeyPem), forge.md.sha256.create());
  return { certPem: forge.pki.certificateToPem(cert), keyPem: pair.keyPem };
}

/** Server certificate still fits: issued by this CA, covers exactly these addresses, and not close to expiry. */
function serverCertFits(certPem: string, caPem: string, ips: string[], now: Date) {
  try {
    const cert = new X509Certificate(certPem);
    const covered = (cert.subjectAltName ?? "").split(", ").filter((s) => s.startsWith("IP Address:")).map((s) => s.slice(11)).sort();
    return cert.checkIssued(new X509Certificate(caPem)) && cert.verify(new X509Certificate(caPem).publicKey)
      && JSON.stringify(covered) === JSON.stringify(ips) && new Date(cert.validTo).getTime() - now.getTime() > RENEW_WITHIN_DAYS * DAY;
  } catch {
    return false;
  }
}

const write = (file: string, data: string, secret = false) => writeFileSync(file, data, secret ? { mode: 0o600 } : undefined);

/**
 * Loads the venue CA (making it once) and a server certificate for the PC's current addresses (re-issued when the
 * addresses change or it nears expiry; the CA, which the router trusts, stays the same).
 */
export function ensureVenueTls(opts: { dir?: string; ips?: string[]; now?: Date; port?: number } = {}): VenueTls {
  const dir = path.resolve(opts.dir ?? process.env.VENUE_TLS_DIR ?? "data/tls");
  const ips = [...new Set(opts.ips ?? venueAddresses())].sort();
  const now = opts.now ?? new Date();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = (name: string) => path.join(dir, name);
  if (!existsSync(file("ca.crt")) || !existsSync(file("ca.key"))) {
    const ca = makeCa(now);
    write(file("ca.key"), ca.caKeyPem, true);
    write(file("ca.crt"), ca.caPem);
  }
  const caPem = readFileSync(file("ca.crt"), "utf8");
  const existing = existsSync(file("server.crt")) && existsSync(file("server.key")) ? readFileSync(file("server.crt"), "utf8") : null;
  if (!existing || !serverCertFits(existing, caPem, ips, now)) {
    const server = makeServerCert(caPem, readFileSync(file("ca.key"), "utf8"), ips, now);
    write(file("server.key"), server.keyPem, true);
    write(file("server.crt"), server.certPem);
  }
  return {
    caPem,
    certPem: readFileSync(file("server.crt"), "utf8"),
    keyPem: readFileSync(file("server.key"), "utf8"),
    ips,
    caFingerprint: fingerprint(caPem),
    port: opts.port ?? Number(process.env.ROUTER_HTTPS_PORT ?? 3443),
  };
}

// Set once at startup when the venue HTTPS port is running; read when the owner makes the router script.
let active: VenueTls | null = null;
export const setActiveVenueTls = (tls: VenueTls | null) => { active = tls; };
export const activeVenueTls = () => active;
