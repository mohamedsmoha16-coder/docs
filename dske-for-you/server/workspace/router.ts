import { z } from "zod";

import { adminProcedure, protectedProcedure, publicProcedure, router, staffProcedure } from "../_core/trpc";
import { acknowledgeAlert, allMenuItems, closeDay, exportPayments, listUsers, ownerOverview, setCapacity, setMenuItem, setRole, setTableCount, setWalletReceiver } from "./admin";
import { rotateRouterKey, setWifiEnabled, setWifiSsid, wifiStatus } from "../wifi/admin";
import { createEmergencyCodes, revokeEmergencyCode } from "../wifi/codes";
import { activeVenueTls } from "../wifi/venue-tls";
import { automationStatus, setOwnerPush } from "./automation";
import { cancelBooking, createBooking, myBookings, roomsDay } from "./bookings";
import { publicCatalog } from "./catalog";
import { cancelMyCheckout, createCheckout, rotateCashQr } from "./checkout";
import { fail, requireDb } from "./core";
import { customerLimiter, staffLimiter } from "./rate-limit";
import { customerByCode, customerDashboard, deleteCustomer, requestStudent, setStudentStatus, updateProfile, userIdForCheckin } from "./customers";
import { liveFloor, searchCustomers } from "./floor";
import { issueResetCode } from "../auth/local-manage";
import { advanceOrder, createOrder, kitchenBoard } from "./orders";
import { staffPulse } from "./pulse";
import { runBackupNow } from "../system/backup";
import { systemStatus } from "../system/status";
import { ownerReport } from "./reports";
import { closeSession, openSession, setSessionTable } from "./sessions";
import { approveTransfer, inspectCashQr, receptionQueue, rejectTransfer, settleCashByQr, settleCashManual, submitTransfer } from "./settlement";

// Mutations are rate-limited per user (queries are not). Order: auth → limit → input validation → handler.
const guard = (limiter: typeof customerLimiter, userId: number, type: string) => {
  if (type === "mutation" && !limiter.hit(`u:${userId}`)) fail("rate_limited", "TOO_MANY_REQUESTS");
};
const customerProcedure = protectedProcedure.use(({ ctx, type, next }) => { guard(customerLimiter, ctx.user.id, type); return next(); });
const deskProcedure = staffProcedure.use(({ ctx, type, next }) => { guard(staffLimiter, ctx.user.id, type); return next(); });
const ownerProcedure = adminProcedure.use(({ ctx, type, next }) => { guard(staffLimiter, ctx.user.id, type); return next(); });

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** Router key and internet on/off are the owner's alone (admins see status and manage emergency codes). */
const ownerOnly = (user: { role: string }) => { if (user.role !== "owner") fail("owner_only", "FORBIDDEN"); };
/**
 * Where the venue router will call, always HTTPS. PUBLIC_API_URL when set (a hosted server); else, on a venue PC, this
 * PC's network address on the venue HTTPS port, with the venue CA the script must install; else this request's host.
 */
function routerApi(req: { protocol: string; get?: (name: string) => string | undefined; headers: Record<string, unknown> }): { url: string; caPem?: string } {
  const configured = process.env.PUBLIC_API_URL?.trim();
  const tls = activeVenueTls();
  if (!configured && tls) {
    const asked = (req.get?.("host") ?? "").replace(/:\d+$/, "");
    const lan = tls.ips.filter((ip) => ip !== "127.0.0.1");
    const ip = lan.includes(asked) ? asked : lan.length === 1 ? lan[0] : null;
    if (!ip) fail("router_address_unknown", "PRECONDITION_FAILED"); // opened as localhost on a PC with several networks
    return { url: `https://${ip}:${tls.port}`, caPem: tls.caPem };
  }
  const host = req.get?.("x-forwarded-host") ?? req.get?.("host");
  const proto = req.get?.("x-forwarded-proto")?.split(",")[0]?.trim() ?? req.protocol;
  const url = configured || (host ? `${proto}://${host}` : "");
  if (!/^https:\/\//.test(url)) fail("api_url_not_https", "PRECONDITION_FAILED");
  return { url };
}
const checkoutId = z.string().uuid();
const checkinId = z.string().uuid();
const amount = z.number().nonnegative().max(1_000_000);
const spaceCode = z.string().min(1).max(64);
const reason = z.string().max(200);
const tableNo = z.number().int().nullable().optional();
const room = z.enum(["room_small", "room_medium", "room_large"]);

const bookingsRouter = router({
  mine: customerProcedure.query(async ({ ctx }) => myBookings(await requireDb(), ctx.user.id)),
  create: customerProcedure.input(z.object({ spaceCode: room, startsAt: z.string().datetime({ offset: true }), minutes: z.number().int(), note: z.string().max(300).optional() })).mutation(({ ctx, input }) => createBooking(ctx.user.id, input)),
  cancel: customerProcedure.input(z.object({ id: z.number().int().positive() })).mutation(({ ctx, input }) => cancelBooking({ id: ctx.user.id, staff: false }, input.id)),
  /** Busy ranges only — customers never see who booked. */
  day: customerProcedure.input(z.object({ date, spaceCode: room })).query(async ({ input }) => {
    const day = await roomsDay(input.date, input.spaceCode);
    return { date: day.date, window: day.window, busy: day.rows.map((r) => ({ startsAt: r.startsAt, endsAt: r.endsAt })) };
  }),
});

const staffRouter = router({
  queue: deskProcedure.query(() => receptionQueue()),
  inspectQr: deskProcedure.input(z.object({ qrPayload: z.string().min(1).max(256) })).query(({ input }) => inspectCashQr(input.qrPayload)),
  settleCash: deskProcedure.input(z.object({ qrPayload: z.string().min(1).max(256), receivedAmount: amount })).mutation(({ ctx, input }) => settleCashByQr(ctx.user, input.qrPayload, input.receivedAmount)),
  settleCashManual: deskProcedure.input(z.object({ checkoutId, receivedAmount: amount })).mutation(({ ctx, input }) => settleCashManual(ctx.user, input.checkoutId, input.receivedAmount)),
  approveTransfer: deskProcedure.input(z.object({ checkoutId, receivedAmount: amount })).mutation(({ ctx, input }) => approveTransfer(ctx.user, input.checkoutId, input.receivedAmount)),
  rejectTransfer: deskProcedure.input(z.object({ checkoutId, reason })).mutation(({ ctx, input }) => rejectTransfer(ctx.user, input.checkoutId, input.reason)),
  kitchen: deskProcedure.query(() => kitchenBoard()),
  /** Background order alerts on staff phones: new order and waiting payment ids only. */
  pulse: deskProcedure.query(() => staffPulse()),
  advanceOrder: deskProcedure.input(z.object({ orderId: z.number().int().positive(), to: z.enum(["preparing", "ready", "delivered", "cancelled"]) })).mutation(({ input }) => advanceOrder(input.orderId, input.to)),
  customer: deskProcedure.input(z.object({ code: z.string().min(1).max(120) })).query(({ input }) => customerByCode(input.code)),
  floor: deskProcedure.query(() => liveFloor()),
  wifi: deskProcedure.query(() => wifiStatus()),
  search: deskProcedure.input(z.object({ q: z.string().max(60) })).query(({ input }) => searchCustomers(input.q)),
  setStudent: deskProcedure.input(z.object({ checkinId, verified: z.boolean() })).mutation(({ ctx, input }) => setStudentStatus(ctx.user.id, input.checkinId, input.verified)),
  /** A single-use recovery code for a customer who forgot their password (staff check it is them first). Tiered by role. */
  recoveryCode: deskProcedure.input(z.object({ checkinId })).mutation(({ ctx, input }) => issueResetCode(ctx.user, input.checkinId)),
  openSessionFor: deskProcedure.input(z.object({ checkinId, spaceCode, overrideHours: z.boolean().default(false), tableNo })).mutation(async ({ ctx, input }) => {
    // Only admin/owner may open outside business hours.
    if (input.overrideHours && !["admin", "owner"].includes(ctx.user.role)) fail("outside_hours", "FORBIDDEN");
    return openSession(await userIdForCheckin(input.checkinId), input.spaceCode, { openedById: ctx.user.id, overrideHours: input.overrideHours, tableNo: input.tableNo });
  }),
  closeSessionFor: deskProcedure.input(z.object({ checkinId })).mutation(async ({ input }) => closeSession(await userIdForCheckin(input.checkinId), "staff")),
  bookingsDay: deskProcedure.input(z.object({ date })).query(async ({ input }) => {
    const day = await roomsDay(input.date);
    return { date: day.date, window: day.window, bookings: day.rows.map((r) => ({ id: r.id, spaceCode: r.spaceCode, startsAt: r.startsAt, endsAt: r.endsAt, name: r.name ?? "—", note: r.note })) };
  }),
  cancelBooking: deskProcedure.input(z.object({ id: z.number().int().positive() })).mutation(({ ctx, input }) => cancelBooking({ id: ctx.user.id, staff: true }, input.id)),
});

const adminRouter = router({
  overview: ownerProcedure.input(z.object({ date: date.optional() }).optional()).query(({ input }) => ownerOverview(input?.date)),
  closeDay: ownerProcedure.input(z.object({ date })).query(({ input }) => closeDay(input.date)),
  ackAlert: ownerProcedure.input(z.object({ id: z.number().int().positive() })).mutation(({ ctx, input }) => acknowledgeAlert(ctx.user, input.id)),
  setCapacity: ownerProcedure.input(z.object({ spaceCode, capacity: z.number().int().nullable() })).mutation(({ ctx, input }) => setCapacity(ctx.user, input.spaceCode, input.capacity)),
  menu: ownerProcedure.query(() => allMenuItems()),
  setMenuItem: ownerProcedure.input(z.object({ code: z.string().min(1).max(64), price: z.number().optional(), active: z.boolean().optional() })).mutation(({ ctx, input }) => setMenuItem(ctx.user, input.code, { price: input.price, active: input.active })),
  users: ownerProcedure.input(z.object({ search: z.string().max(80).optional() }).optional()).query(({ input }) => listUsers(input?.search)),
  setRole: ownerProcedure.input(z.object({ userId: z.number().int().positive(), role: z.enum(["user", "reception", "admin", "owner"]) })).mutation(({ ctx, input }) => setRole(ctx.user, input.userId, input.role)),
  setWalletReceiver: ownerProcedure.input(z.object({ phone: z.string().max(20) })).mutation(({ ctx, input }) => setWalletReceiver(ctx.user, input.phone)),
  deleteCustomer: ownerProcedure.input(z.object({ checkinId, reason })).mutation(({ ctx, input }) => deleteCustomer(ctx.user, input.checkinId, input.reason)),
  exportPayments: ownerProcedure.input(z.object({ from: date, to: date })).query(({ input }) => exportPayments(input.from, input.to)),
  setTableCount: ownerProcedure.input(z.object({ count: z.number().int() })).mutation(({ ctx, input }) => setTableCount(ctx.user, input.count)),
  reports: ownerProcedure.input(z.object({ days: z.union([z.literal(7), z.literal(30)]) })).query(({ input }) => ownerReport(input.days)),
  automation: ownerProcedure.query(() => automationStatus()),
  setOwnerPush: ownerProcedure.input(z.object({ on: z.boolean() })).mutation(({ ctx, input }) => setOwnerPush(ctx.user, input.on)),
  /** Developer app: the venue server's health and a backup on demand. The owner's alone. */
  systemStatus: ownerProcedure.query(({ ctx }) => { ownerOnly(ctx.user); return systemStatus(); }),
  runBackup: ownerProcedure.mutation(({ ctx }) => { ownerOnly(ctx.user); return runBackupNow(); }),
  wifiEnable: ownerProcedure.input(z.object({ on: z.boolean() })).mutation(({ ctx, input }) => { ownerOnly(ctx.user); return setWifiEnabled(ctx.user, input.on); }),
  wifiSsid: ownerProcedure.input(z.object({ ssid: z.string().max(40) })).mutation(({ ctx, input }) => setWifiSsid(ctx.user, input.ssid)),
  wifiRotateKey: ownerProcedure.mutation(({ ctx }) => { ownerOnly(ctx.user); const api = routerApi(ctx.req); return rotateRouterKey(ctx.user, api.url, api.caPem); }),
  wifiEmergencyCreate: ownerProcedure.input(z.object({ count: z.number().int(), minutes: z.number().int() })).mutation(({ ctx, input }) => createEmergencyCodes(ctx.user, input.count, input.minutes)),
  wifiEmergencyRevoke: ownerProcedure.input(z.object({ id: z.number().int().positive() })).mutation(({ ctx, input }) => revokeEmergencyCode(ctx.user, input.id)),
});

export const workspaceRouter = router({
  catalog: publicProcedure.query(async () => publicCatalog(await requireDb())),
  me: customerProcedure.query(({ ctx }) => customerDashboard(ctx.user)),
  updateProfile: customerProcedure.input(z.object({ phone: z.string().max(20).nullable().optional(), whatsapp: z.string().max(20).nullable().optional() })).mutation(({ ctx, input }) => updateProfile(ctx.user.id, input)),
  requestStudent: customerProcedure.mutation(({ ctx }) => requestStudent(ctx.user.id)),
  openSession: customerProcedure.input(z.object({ spaceCode, tableNo })).mutation(({ ctx, input }) => openSession(ctx.user.id, input.spaceCode, { tableNo: input.tableNo })),
  setTable: customerProcedure.input(z.object({ tableNo: z.number().int().nullable() })).mutation(({ ctx, input }) => setSessionTable(ctx.user.id, input.tableNo)),
  closeSession: customerProcedure.mutation(({ ctx }) => closeSession(ctx.user.id, "customer")),
  createOrder: customerProcedure.input(z.object({ items: z.array(z.object({ code: z.string().min(1).max(64), quantity: z.number().int().min(1).max(50) })).min(1).max(30) })).mutation(({ ctx, input }) => createOrder(ctx.user.id, input.items)),
  createCheckout: customerProcedure.input(z.object({ method: z.enum(["cash", "wallet"]), dayPass: z.enum(["floor1", "floor2"]).optional(), includeDues: z.boolean().default(true) }).strict()).mutation(({ ctx, input }) => createCheckout(ctx.user.id, input)),
  rotateCashQr: customerProcedure.input(z.object({ checkoutId })).mutation(({ ctx, input }) => rotateCashQr(ctx.user.id, input.checkoutId)),
  cancelCheckout: customerProcedure.input(z.object({ checkoutId })).mutation(({ ctx, input }) => cancelMyCheckout(ctx.user.id, input.checkoutId)),
  submitTransfer: customerProcedure.input(z.object({ checkoutId, senderPhone: z.string().max(20), reference: z.string().max(64) })).mutation(({ ctx, input }) => submitTransfer(ctx.user.id, input)),
  bookings: bookingsRouter,
  staff: staffRouter,
  admin: adminRouter,
});
