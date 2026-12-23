"use client";

export const websitePhotoHelp = "JPEG, PNG or WebP, up to 40 MB. Photos are resized and compressed automatically before upload.";

/** Bound source files in the browser; keep the existing small server upload limit. */
export async function compressWebsitePhoto(file: File, maxBytes = 4 * 1024 * 1024): Promise<File> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || !file.size || file.size > 40 * 1024 * 1024)
    throw Error("Choose a JPEG, PNG or WebP photo up to 40 MB. It will be compressed automatically.");
  // Do not silently turn animations into a first-frame photograph.
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const chunkName = (offset: number) => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  if (file.type === "image/jpeg") {
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw Error("Choose a valid JPEG photo.");
  } else if (file.type === "image/png") {
    if (bytes.length < 24 || ![137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value)) throw Error("Choose a valid PNG photo.");
    if (view.getUint32(16) * view.getUint32(20) > 60_000_000) throw Error("Choose a photo up to 60 megapixels.");
    for (let offset = 8; offset + 12 <= bytes.length;) {
      if (chunkName(offset + 4) === "acTL") throw Error("Choose a static photo rather than an animation.");
      offset += 12 + view.getUint32(offset);
    }
  } else if (file.type === "image/webp") {
    if (bytes.length < 12 || chunkName(0) !== "RIFF" || chunkName(8) !== "WEBP") throw Error("Choose a valid WebP photo.");
    for (let offset = 12; offset + 8 <= bytes.length;) {
      if (["ANIM", "ANMF"].includes(chunkName(offset))) throw Error("Choose a static photo rather than an animation.");
      const size = view.getUint32(offset + 4, true);
      offset += 8 + size + (size % 2);
    }
  }
  let image: ImageBitmap;
  try { image = await createImageBitmap(file); }
  catch { throw Error("This photo could not be read. Choose a static JPEG, PNG or WebP image."); }
  try {
    if (image.width * image.height > 60_000_000) throw Error("Choose a photo up to 60 megapixels.");
    let edge = 2400;
    const type = file.type === "image/jpeg" ? "image/jpeg" : "image/png";
    while (edge >= 500) {
      const ratio = Math.min(1, edge / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * ratio));
      canvas.height = Math.max(1, Math.round(image.height * ratio));
      const context = canvas.getContext("2d");
      if (!context) throw Error("Photo processing is unavailable in this browser.");
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, 0.84));
      canvas.width = canvas.height = 0;
      if (!blob) throw Error("The photo could not be compressed. Try another photo.");
      if (blob.size <= maxBytes)
        return new File([blob], file.name.replace(/\.[^.]+$/, "") + (type === "image/jpeg" ? ".jpg" : ".png"), { type, lastModified: file.lastModified });
      edge = Math.floor(edge * 0.8);
    }
    throw Error("The photo could not be optimized safely. Try a smaller image.");
  } finally { image.close(); }
}
