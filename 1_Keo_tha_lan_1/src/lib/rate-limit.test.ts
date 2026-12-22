import { describe, it, expect, beforeEach } from "vitest";
import { checkRateLimit, resetRateLimits } from "./rate-limit";

describe("rate-limit", () => {
  beforeEach(() => {
    resetRateLimits();
  });

  it("allows requests up to the limit and blocks the next with 429", () => {
    const t0 = 1_000_000;
    expect(checkRateLimit("k1", 3, 60_000, t0).remaining).toBe(2);
    expect(checkRateLimit("k1", 3, 60_000, t0 + 100).remaining).toBe(1);
    expect(checkRateLimit("k1", 3, 60_000, t0 + 200).remaining).toBe(0);
    expect(() => checkRateLimit("k1", 3, 60_000, t0 + 300)).toThrowError(/quá nhanh/i);
  });

  it("recovers after the sliding window expires", () => {
    const t0 = 1_000_000;
    checkRateLimit("k2", 2, 10_000, t0);
    checkRateLimit("k2", 2, 10_000, t0 + 1_000);
    expect(() => checkRateLimit("k2", 2, 10_000, t0 + 5_000)).toThrow();
    expect(checkRateLimit("k2", 2, 10_000, t0 + 10_500).remaining).toBe(0);
    expect(checkRateLimit("k2", 2, 10_000, t0 + 25_000).remaining).toBe(1);
  });

  it("isolates buckets by key", () => {
    const t0 = 1_000_000;
    checkRateLimit("a", 1, 60_000, t0);
    expect(() => checkRateLimit("a", 1, 60_000, t0 + 1)).toThrow();
    expect(checkRateLimit("b", 1, 60_000, t0 + 1).remaining).toBe(0);
  });
});
