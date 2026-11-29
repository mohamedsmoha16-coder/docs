// Creates the owner's venue account. Run it on the server, by whoever runs the server:
//   pnpm owner:create <mobile> "<name>"                       asks for the password (hidden)
//   OWNER_PASSWORD=… pnpm owner:create <mobile> "<name>"      non-interactive
// If that number already has an account it is refused: someone may have signed up with the owner's number first.
// After checking the account shown, re-run with --promote-existing; it always gets the new password, and every
// device that used the old one is signed out.
import "dotenv/config";
import { eq } from "drizzle-orm";

import { users, workspaceLocalLogins } from "../drizzle/schema";
import { setOwnerAccount } from "../server/auth/local-manage";
import { requireDb } from "../server/workspace/core";
import { normalizeEgyptPhone } from "../shared/workspace/checkout";

/** Hidden input that also copes with pasted text (a chunk can hold many characters and the Enter key). */
function askHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    process.stdout.write(question);
    const stdin = process.stdin;
    let value = "";
    stdin.setRawMode?.(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n" || ch === "\u0004") {
          stdin.setRawMode?.(false);
          stdin.pause();
          stdin.off("data", onData);
          process.stdout.write("\n");
          return resolve(value);
        }
        if (ch === "\u0003") process.exit(130);
        value = ch === "\u007f" || ch === "\b" ? value.slice(0, -1) : value + ch;
      }
    };
    stdin.on("data", onData);
  });
}

async function main() {
  const args = process.argv.slice(2);
  const promoteExisting = args.includes("--promote-existing");
  const [rawPhone, ...nameParts] = args.filter((a) => a !== "--promote-existing");
  const phone = normalizeEgyptPhone(rawPhone ?? "");
  if (!phone) throw new Error('usage: pnpm owner:create <Egyptian mobile 01xxxxxxxxx> "<name>" [--promote-existing]');
  const db = await requireDb();
  const [existing] = await db.select({ user: users, login: workspaceLocalLogins }).from(workspaceLocalLogins).innerJoin(users, eq(users.id, workspaceLocalLogins.userId)).where(eq(workspaceLocalLogins.phone, phone)).limit(1);
  if (existing) {
    console.log(`An account already uses ${phone}: "${existing.user.name ?? "?"}", role ${existing.user.role}, created ${existing.login.createdAt.toISOString().slice(0, 16)} UTC.`);
    if (!promoteExisting) throw new Error("not changed. If this account is really yours, re-run with --promote-existing (it gets a new password).");
  }
  let password = process.env.OWNER_PASSWORD ?? "";
  if (!password) {
    password = await askHidden("New owner password (8+ characters): ");
    if (password !== (await askHidden("Repeat the password: "))) throw new Error("passwords do not match");
  }
  const result = await setOwnerAccount({ phone, name: nameParts.join(" ") || undefined, password, promoteExisting });
  console.log(result.created ? `owner: ${phone} created (user #${result.userId})` : `owner: ${phone} promoted, new password set, old sessions signed out`);
}

main().then(() => process.exit(0), (error) => {
  console.error(`owner:create: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
