import { formatRouterReport } from "../../shared/wifi/protocol";

type HotspotUser = { code: string; limit: number; uptime: number; kind: "s" | "e" };
export type Transport = (body: string) => Promise<{ status: number; text: string }>;

/**
 * A MikroTik hotspot as the dske-sync script drives it. Same rules as RouterOS:
 * hotspot users survive a reboot (they are configuration), active hosts do not; a user whose uptime reaches
 * limit-uptime is disconnected and cannot log in again; a reply is applied only when it starts with
 * "DSKE/1 ok" and ends with "end\n", and command lines are read by fixed positions like the script does.
 */
export class RouterSim {
  users = new Map<string, HotspotUser>();
  active = new Set<string>();
  applied = 0;
  rejected = 0;
  unreachable = 0;

  constructor(public id = "dske-gw", public version = "7.16.2") {}

  login(code: string) {
    const u = this.users.get(code);
    if (!u || u.uptime >= u.limit) return false;
    this.active.add(code);
    return true;
  }
  online = (code: string) => this.active.has(code);

  /** Router time passes: online users use uptime; RouterOS drops a user the moment the limit is reached. */
  tick(seconds: number) {
    for (const code of [...this.active]) {
      const u = this.users.get(code);
      if (!u) { this.active.delete(code); continue; }
      u.uptime = Math.min(u.limit, u.uptime + seconds);
      if (u.uptime >= u.limit) this.active.delete(code);
    }
  }

  report() {
    return formatRouterReport({ id: this.id, version: this.version, users: [...this.users.values()].map((u) => ({ code: u.code, uptime: u.uptime, online: this.active.has(u.code), limit: u.limit })) });
  }

  /** Mirrors the RouterOS script's positional parser exactly. */
  apply(reply: string): boolean {
    const n = reply.length;
    if (reply.slice(0, 9) !== "DSKE/1 ok" || reply.slice(n - 4) !== "end\n") { this.rejected++; return false; }
    const start = reply.indexOf("\n") + 1;
    // Pass 1 (validate): every line must be a well-formed add/set/del, or nothing is applied.
    if ((n - 4 - start) % 22 !== 0) { this.rejected++; return false; }
    for (let j = start; j < n - 4; j += 22) {
      const op = reply.slice(j, j + 3);
      if (!["add", "set", "del"].includes(op) || reply[j + 3] !== " " || reply[j + 12] !== " " || reply[j + 19] !== " " || reply[j + 21] !== "\n") { this.rejected++; return false; }
    }
    // Pass 2 (apply).
    let i = start;
    while (i < n - 4) {
      const op = reply.slice(i, i + 3);
      const code = reply.slice(i + 4, i + 12);
      const limit = Number(reply.slice(i + 13, i + 19));
      const kind = reply.slice(i + 20, i + 21) === "e" ? "e" : "s";
      if (op === "add") {
        const u = this.users.get(code);
        if (u) u.limit = limit; else this.users.set(code, { code, limit, uptime: 0, kind });
      } else if (op === "set") {
        const u = this.users.get(code);
        if (u) u.limit = limit;
      } else if (op === "del") {
        this.active.delete(code);
        this.users.delete(code);
      }
      const u = this.users.get(code);
      if (u && u.uptime >= u.limit) this.active.delete(code);
      i += 22;
    }
    this.applied++;
    return true;
  }

  /** One scheduler tick of dske-sync. Any transport error or non-200 = RouterOS on-error branch: nothing changes. */
  async sync(transport: Transport): Promise<"applied" | "rejected" | "unreachable"> {
    let reply: { status: number; text: string };
    try {
      reply = await transport(this.report());
    } catch {
      this.unreachable++;
      return "unreachable";
    }
    if (reply.status !== 200) { this.unreachable++; return "unreachable"; }
    return this.apply(reply.text) ? "applied" : "rejected";
  }

  /** dske-closing: the router-local guard that needs no API. */
  closingGuard() {
    for (const u of [...this.users.values()]) if (u.kind === "s") { this.active.delete(u.code); this.users.delete(u.code); }
  }

  reboot() { this.active.clear(); }
  factoryReset() { this.active.clear(); this.users.clear(); }
}
