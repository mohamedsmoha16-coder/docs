import { afterEach, describe, expect, it, vi } from "vitest";

import { normalizeServerAddress } from "@/shared/server-address";

describe("server address typed on first launch (test builds)", () => {
  it("adds http for a PC on the venue Wi-Fi and https for a domain", () => {
    expect(normalizeServerAddress("192.168.1.20:3000")).toBe("http://192.168.1.20:3000");
    expect(normalizeServerAddress(" 10.0.0.5:3000/ ")).toBe("http://10.0.0.5:3000");
    expect(normalizeServerAddress("api.dske.example")).toBe("https://api.dske.example");
    expect(normalizeServerAddress("HTTPS://API.dske.example/api/")).toBe("https://api.dske.example");
    expect(normalizeServerAddress("http://localhost:3000")).toBe("http://localhost:3000");
  });
  it("refuses anything that is not a plain origin", () => {
    for (const bad of ["", "   ", "ftp://x.example", "https://user:pass@x.example", "https://x.example/some/path", "https://x.example/?a=1", "https://bad host.example", "javascript:alert(1)"]) {
      expect(normalizeServerAddress(bad), bad).toBeNull();
    }
  });
});

vi.mock("@react-native-async-storage/async-storage", () => ({ default: { getItem: vi.fn(async () => null), setItem: vi.fn(async () => undefined), removeItem: vi.fn(async () => undefined) } }));

describe("connecting to the server address (first launch)", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  /** fetch that answers each call in turn: "hang" never answers (until aborted), "refuse" fails at once, a number is a status. */
  const fetchSequence = (steps: ("hang" | "refuse" | number)[]) => {
    const calls: number[] = [];
    vi.stubGlobal("fetch", vi.fn((_url: string, init: { signal: AbortSignal }) => {
      const step = steps[calls.length] ?? "refuse";
      calls.push(Date.now());
      if (step === "refuse") return Promise.reject(new TypeError("Network request failed"));
      if (step === "hang") return new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(new Error("Aborted"))));
      return Promise.resolve({ ok: step >= 200 && step < 300 });
    }));
    return calls;
  };

  it("a slow first answer gets one longer try and then saves the address", async () => {
    vi.useFakeTimers();
    const { testAndSaveServerAddress, HEALTH_TIMEOUTS_MS } = await import("@/lib/server-address");
    const calls = fetchSequence(["hang", 200]);
    const pending = testAndSaveServerAddress("10.0.2.2:3000");
    await vi.advanceTimersByTimeAsync(HEALTH_TIMEOUTS_MS[0]);
    expect(await pending).toEqual({ ok: true, address: "http://10.0.2.2:3000" });
    expect(calls).toHaveLength(2);
  });

  it("a refused or wrong address fails at once (no second wait); two timeouts fail", async () => {
    vi.useFakeTimers();
    const { testAndSaveServerAddress, HEALTH_TIMEOUTS_MS } = await import("@/lib/server-address");
    const refused = fetchSequence(["refuse", 200]);
    expect(await testAndSaveServerAddress("10.0.2.2:3000")).toEqual({ ok: false, error: "unreachable" });
    expect(refused).toHaveLength(1);
    const notOurs = fetchSequence([404, 200]);
    expect(await testAndSaveServerAddress("10.0.2.2:3000")).toEqual({ ok: false, error: "unreachable" });
    expect(notOurs).toHaveLength(1);
    const slow = fetchSequence(["hang", "hang"]);
    const pending = testAndSaveServerAddress("10.0.2.2:3000");
    await vi.advanceTimersByTimeAsync(HEALTH_TIMEOUTS_MS[0] + HEALTH_TIMEOUTS_MS[1]);
    expect(await pending).toEqual({ ok: false, error: "unreachable" });
    expect(slow).toHaveLength(2);
  });
});
