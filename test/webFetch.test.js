import { jest } from "@jest/globals";
import {
  isHttpUrl,
  isPublicHttpUrl,
  mimeTypeFromUrl,
  isSupportedImageMimeType,
  fetchPageText,
  fetchImageBytesAsBase64,
  arrayBufferToBase64,
  LINK_PAGE_MAX_BYTES,
  IMAGE_MAX_BYTES
} from "../lib/api/webFetch.js";

function bytesResponse(text, headers = {}) {
  const buf = new globalThis.TextEncoder().encode(text).buffer;
  return {
    ok: true,
    status: 200,
    headers: { get: (name) => headers[name.toLowerCase()] ?? null },
    arrayBuffer: async () => buf
    // no .body reader -> capped-read arrayBuffer fallback path
  };
}

describe("isHttpUrl / isPublicHttpUrl — Happy Path + Edge Cases + Regression", () => {
  it("isHttpUrl accepts http/https only", () => {
    expect(isHttpUrl("https://example.com")).toBe(true);
    expect(isHttpUrl("http://example.com")).toBe(true);
    expect(isHttpUrl("file:///etc/passwd")).toBe(false);
    expect(isHttpUrl("not a url")).toBe(false);
    expect(isHttpUrl(null)).toBe(false);
  });

  it("allows ordinary public hosts (any port scheme)", () => {
    expect(isPublicHttpUrl("https://example.com/page")).toBe(true);
    expect(isPublicHttpUrl("http://example.com/page")).toBe(true);
    expect(isPublicHttpUrl("https://172.32.0.1/")).toBe(true); // outside 172.16/12
    expect(isPublicHttpUrl("https://8.8.8.8/")).toBe(true);
  });

  it("blocks loopback, LAN, link-local, and suffix-local hosts (regression: SSRF hardening)", () => {
    const blocked = [
      "http://localhost:3000/x", "https://localhost/x",
      "http://127.0.0.1/x", "http://127.5.0.1/x",
      "http://192.168.1.1/admin", "http://10.0.0.5/", "http://172.16.0.1/", "http://172.31.255.255/",
      "http://169.254.169.254/latest/meta-data",
      "http://printer.local/", "http://nas.internal/", "http://router.home/", "http://box.lan/",
      "http://[::1]/", "http://[fe80::1]/", "http://[fd00::1]/",
      "https://user:pass@example.com/"
    ];
    for (const url of blocked) {
      expect(isPublicHttpUrl(url)).toBe(false);
    }
  });
});

describe("mime helpers — Happy Path + Edge Cases", () => {
  it("mimeTypeFromUrl maps known extensions, ignores query strings", () => {
    expect(mimeTypeFromUrl("https://x/img.PNG?w=100")).toBe("image/png");
    expect(mimeTypeFromUrl("https://x/a.jpeg")).toBe("image/jpeg");
    expect(mimeTypeFromUrl("https://x/a.svg")).toBeNull();
    expect(mimeTypeFromUrl("https://x/a.avif")).toBeNull();
    expect(mimeTypeFromUrl("https://x/noext")).toBeNull();
  });

  it("isSupportedImageMimeType accepts vision types, rejects svg/heic", () => {
    expect(isSupportedImageMimeType("image/png")).toBe(true);
    expect(isSupportedImageMimeType("image/jpeg; charset=binary")).toBe(true);
    expect(isSupportedImageMimeType("image/jpg")).toBe(true);
    expect(isSupportedImageMimeType("image/webp")).toBe(true);
    expect(isSupportedImageMimeType("image/svg+xml")).toBe(false);
    expect(isSupportedImageMimeType("image/avif")).toBe(false);
    expect(isSupportedImageMimeType(null)).toBe(false);
  });

  it("arrayBufferToBase64 encodes known values", () => {
    expect(arrayBufferToBase64(new globalThis.TextEncoder().encode("hello").buffer)).toBe("aGVsbG8=");
    expect(arrayBufferToBase64(new ArrayBuffer(0))).toBe("");
  });
});

describe("fetchPageText — Happy Path (stubbed fetch)", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

  it("https: direct fetch first, returns extracted text", async () => {
    global.fetch = jest.fn().mockResolvedValue(bytesResponse("<html><body><p>hello page</p></body></html>", { "content-type": "text/html" }));
    const out = await fetchPageText("https://example.com/page");
    expect(global.fetch.mock.calls[0][0]).toBe("https://example.com/page");
    expect(out).toContain("hello page");
  });

  it("http: direct fetch skipped, proxy only (regression: HTTPS-only direct)", async () => {
    global.fetch = jest.fn().mockResolvedValue(bytesResponse("<html><body><p>via proxy</p></body></html>", { "content-type": "text/html" }));
    const out = await fetchPageText("http://example.com/page");
    const urls = global.fetch.mock.calls.map((c) => String(c[0]));
    expect(urls.every((u) => u.includes("plugins.amplenote.com/cors-proxy"))).toBe(true);
    expect(out).toContain("via proxy");
  });

  it("private targets return null without any fetch", async () => {
    global.fetch = jest.fn();
    expect(await fetchPageText("http://192.168.1.1/secret")).toBeNull();
    expect(await fetchPageText("http://localhost:8080/")).toBeNull();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("truncates very long pages to the char cap (+ marker)", async () => {
    global.fetch = jest.fn().mockResolvedValue(bytesResponse(`<p>${"a".repeat(LINK_PAGE_MAX_BYTES / 2)}</p>`, { "content-type": "text/html" }));
    const out = await fetchPageText("https://example.com/big");
    // body (~1MB) is under the byte cap; extracted text truncates at 12000 chars + marker
    expect(out.length).toBeLessThan(12100);
    expect(out).toContain("[truncated]");
  });

  it("returns null when the fetch fails everywhere", async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error("network down"));
    expect(await fetchPageText("https://example.com/page")).toBeNull();
  });
});

describe("fetchImageBytesAsBase64 — Happy Path + Edge Cases", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

  it("returns base64 + mime for a fetchable https image", async () => {
    const png = new Uint8Array([137, 80, 78, 71]).buffer;
    global.fetch = jest.fn().mockResolvedValue({
      ok: true, status: 200,
      headers: { get: (n) => n.toLowerCase() === "content-type" ? "image/png" : null },
      arrayBuffer: async () => png
    });
    const out = await fetchImageBytesAsBase64("https://images.amplenote.com/x.png");
    expect(out.mimeType).toBe("image/png");
    expect(out.data).toBe(arrayBufferToBase64(png));
  });

  it("returns null for private hosts without fetching", async () => {
    global.fetch = jest.fn();
    expect(await fetchImageBytesAsBase64("http://127.0.0.1/img.png")).toBeNull();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("returns null when content-length exceeds the image cap (precheck)", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true, status: 200,
      headers: { get: (n) => n.toLowerCase() === "content-length" ? String(IMAGE_MAX_BYTES + 1) : "image/png" },
      arrayBuffer: async () => new ArrayBuffer(4)
    });
    expect(await fetchImageBytesAsBase64("https://images.amplenote.com/big.png")).toBeNull();
  });

  it("returns null for unsupported mime types (svg)", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true, status: 200,
      headers: { get: (n) => n.toLowerCase() === "content-type" ? "image/svg+xml" : null },
      arrayBuffer: async () => new globalThis.TextEncoder().encode("<svg/>").buffer
    });
    expect(await fetchImageBytesAsBase64("https://example.com/x.svg")).toBeNull();
  });

  it("falls back to the URL extension when the server sends application/octet-stream", async () => {
    const png = new Uint8Array([137, 80, 78, 71]).buffer;
    global.fetch = jest.fn().mockResolvedValue({
      ok: true, status: 200,
      headers: { get: (n) => n.toLowerCase() === "content-type" ? "application/octet-stream" : null },
      arrayBuffer: async () => png
    });
    const out = await fetchImageBytesAsBase64("https://bucket.example.com/pic.png");
    expect(out).not.toBeNull();
    expect(out.mimeType).toBe("image/png");
  });

  it("sniffs the image type from magic bytes and rejects HTML bodies", async () => {
    const png = new Uint8Array([137, 80, 78, 71]).buffer;
    global.fetch = jest.fn().mockResolvedValue({
      ok: true, status: 200,
      headers: { get: (n) => n.toLowerCase() === "content-type" ? "application/octet-stream" : null },
      arrayBuffer: async () => png
    });
    expect((await fetchImageBytesAsBase64("https://example.com/noext")).mimeType).toBe("image/png");

    global.fetch = jest.fn().mockResolvedValue({
      ok: true, status: 200,
      headers: { get: (n) => n.toLowerCase() === "content-type" ? "text/html" : null },
      arrayBuffer: async () => new globalThis.TextEncoder().encode("<html>nope</html>").buffer
    });
    expect(await fetchImageBytesAsBase64("https://example.com/fake.png")).toBeNull();
  });

  it("accepts image/jpg headers as JPEG", async () => {
    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]).buffer;
    global.fetch = jest.fn().mockResolvedValue({
      ok: true, status: 200,
      headers: { get: (n) => n.toLowerCase() === "content-type" ? "image/jpg" : null },
      arrayBuffer: async () => jpg
    });
    expect((await fetchImageBytesAsBase64("https://example.com/a")).mimeType).toBe("image/jpeg");
  });
});

describe("isPublicHttpUrl / fetchPageText — hardening regressions", () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

  it("blocks trailing-dot hosts, IPv4-mapped IPv6, and extra private ranges", () => {
    const blocked = [
      "http://localhost./x",
      "http://127.0.0.1./x",
      "http://[::ffff:127.0.0.1]/x",
      "http://[::]/x",
      "http://[0:0:0:0:0:0:0:1]/x",
      "http://100.64.0.1/x",
      "http://198.18.0.1/x",
      "http://192.0.0.5/x",
      "http://224.0.0.1/x"
    ];
    for (const url of blocked) {
      expect(isPublicHttpUrl(url)).toBe(false);
    }
  });

  it("does not retry through the proxy when a direct HTTPS fetch returns an HTTP error", async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 403, headers: { get: () => null } });
    expect(await fetchPageText("https://example.com/forbidden")).toBeNull();
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it("cancels the stream reader when a body read error occurs", async () => {
    const cancel = jest.fn().mockResolvedValue(undefined);
    global.fetch = jest.fn().mockResolvedValue({
      ok: true, status: 200,
      headers: { get: () => null },
      body: {
        getReader: () => ({ read: jest.fn().mockRejectedValue(new Error("stream broke")), cancel })
      }
    });
    expect(await fetchPageText("https://example.com/stream")).toBeNull();
    expect(cancel).toHaveBeenCalled();
  });
});
