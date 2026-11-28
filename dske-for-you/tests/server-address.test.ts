import { describe, expect, it } from "vitest";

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
