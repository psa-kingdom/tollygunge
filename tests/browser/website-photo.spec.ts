import { test, expect } from "@playwright/test";
import { build } from "esbuild";
import sharp from "sharp";
import { randomBytes } from "node:crypto";

let bundle: string;
test.beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `import {compressWebsitePhoto} from './src/components/website-photo'; window.compressWebsitePhoto=compressWebsitePhoto;`, resolveDir: process.cwd(), loader: "ts" }, bundle: true, write: false, platform: "browser" })).outputFiles[0].text;
});

test("large website photos become bounded static uploads without losing transparency", async ({ page }) => {
  await page.goto("/");
  await page.addScriptTag({ content: bundle });
  const source = await sharp(randomBytes(3000 * 2400 * 3), { raw: { width: 3000, height: 2400, channels: 3 } }).png().toBuffer();
  expect(source.length).toBeGreaterThan(5 * 1024 * 1024);
  const compress = async (bytes: Buffer, type: string, limit: number) => page.evaluate(async ({ base64, type, limit }) => {
    const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
    const output = await (window as unknown as { compressWebsitePhoto: (file: File, limit: number) => Promise<File> }).compressWebsitePhoto(new File([bytes], "source.png", { type }), limit);
    const image = await createImageBitmap(output);
    const result = { size: output.size, width: image.width, height: image.height, type: output.type, base64: "" };
    image.close();
    const data = new Uint8Array(await output.arrayBuffer());
    for (let i = 0; i < data.length; i += 8192) result.base64 += String.fromCharCode(...data.subarray(i, i + 8192));
    result.base64 = btoa(result.base64);
    return result;
  }, { base64: bytes.toString("base64"), type, limit });
  const banner = await compress(source, "image/png", 1.5 * 1024 * 1024);
  expect(banner.size).toBeLessThanOrEqual(1.5 * 1024 * 1024);
  expect(Math.max(banner.width, banner.height)).toBeLessThanOrEqual(2400);
  const transparent = await sharp({ create: { width: 120, height: 80, channels: 4, background: { r: 20, g: 40, b: 80, alpha: 0.25 } } }).webp({ lossless: true }).toBuffer();
  const result = await compress(transparent, "image/webp", 4 * 1024 * 1024);
  expect(result.type).toBe("image/png");
  const decoded = await sharp(Buffer.from(result.base64, "base64")).raw().toBuffer();
  expect(decoded[3]).toBeGreaterThan(0);
  expect(decoded[3]).toBeLessThan(255);
});

test("unreadable, animated and oversized sources produce actionable errors", async ({ page }) => {
  await page.goto("/"); await page.addScriptTag({ content: bundle });
  const errors = await page.evaluate(async () => {
    const compress = (window as unknown as { compressWebsitePhoto: (file: File) => Promise<File> }).compressWebsitePhoto;
    const apng = new Uint8Array(40); apng.set([137,80,78,71,13,10,26,10]);
    apng.set([97,99,84,76],12);
    const files = [new File([new Uint8Array(40 * 1024 * 1024 + 1)], "huge.jpg", { type: "image/jpeg" }), new File([new Uint8Array([255,216,255,0,0])], "bad.jpg", { type: "image/jpeg" }), new File([apng], "animated.png", { type: "image/png" }), new File(["svg"], "unsafe.svg", { type: "image/svg+xml" }), new File([apng], "spoofed.jpg", { type: "image/jpeg" })];
    return Promise.all(files.map(async file => { try { await compress(file); return "unexpected success"; } catch (error) { return (error as Error).message; } }));
  });
  expect(errors[0]).toContain("40 MB");
  expect(errors[1]).toContain("could not be read");
  expect(errors[2]).toContain("static photo");
  expect(errors[3]).toContain("JPEG, PNG or WebP");
  expect(errors[4]).toContain("valid JPEG");
});
