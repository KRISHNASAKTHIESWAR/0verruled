import { describe, expect, it } from "vitest";
import { clientKey, limiter } from "@/core/limit";

describe("limiter", () => {
  it("allows up to the limit, then refuses with a wait time", () => {
    const l = limiter(2, 60_000);
    expect(l.take("a", 0).ok).toBe(true);
    expect(l.take("a", 1000).ok).toBe(true);
    expect(l.take("a", 2000)).toEqual({ ok: false, retryAfter: 58 });
  });

  it("counts each caller separately and resets after the window", () => {
    const l = limiter(1, 60_000);
    expect(l.take("a", 0).ok).toBe(true);
    expect(l.take("b", 0).ok).toBe(true);
    expect(l.take("a", 59_999).ok).toBe(false);
    expect(l.take("a", 60_000).ok).toBe(true);
  });

  it("does not grow without bound", () => {
    const l = limiter(1, 60_000, 3);
    for (const k of ["a", "b", "c", "d"]) expect(l.take(k, 0).ok).toBe(true);
    expect(l.take("d", 1).ok).toBe(false);
  });

  it("reads the first forwarded address", () => {
    expect(clientKey(new Request("http://x", { headers: { "x-forwarded-for": "1.2.3.4, 5.6.7.8" } }))).toBe("1.2.3.4");
    expect(clientKey(new Request("http://x"))).toBe("local");
  });
});
