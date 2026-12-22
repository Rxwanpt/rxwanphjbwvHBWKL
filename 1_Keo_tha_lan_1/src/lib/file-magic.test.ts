import { describe, it, expect } from "vitest";
import { matchesEvidenceMagicBytes } from "./file-magic";

describe("matchesEvidenceMagicBytes", () => {
  it("accepts valid JPEG, PNG, GIF, WEBP, PDF headers", () => {
    expect(matchesEvidenceMagicBytes("image/jpeg", new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
    expect(matchesEvidenceMagicBytes("image/png", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);
    expect(matchesEvidenceMagicBytes("image/gif", new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]))).toBe(true);
    expect(
      matchesEvidenceMagicBytes(
        "image/webp",
        new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50])
      )
    ).toBe(true);
    expect(matchesEvidenceMagicBytes("application/pdf", new TextEncoder().encode("%PDF-1.7"))).toBe(true);
  });

  it("rejects spoofed HTML/SVG/text claiming to be JPEG or PDF", () => {
    const html = new TextEncoder().encode("<script>alert(1)</script>");
    const svg = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>");
    expect(matchesEvidenceMagicBytes("image/jpeg", html)).toBe(false);
    expect(matchesEvidenceMagicBytes("image/png", svg)).toBe(false);
    expect(matchesEvidenceMagicBytes("application/pdf", html)).toBe(false);
    expect(matchesEvidenceMagicBytes("image/svg+xml", svg)).toBe(false);
    expect(matchesEvidenceMagicBytes("image/jpeg", new Uint8Array([0xff, 0xd8]))).toBe(false);
  });
});
