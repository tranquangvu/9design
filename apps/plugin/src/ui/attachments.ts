import type { Attachment } from "@9design/shared";

/** Long edge sent to the model: vision models downscale beyond this anyway. */
const MAX_EDGE = 1568;

/** Read an image file (paste, drop, picker), downscale it and encode it for the prompt. */
export async function readImage(file: File): Promise<Attachment> {
  if (!file.type.startsWith("image/")) throw new Error(`${file.name || "File"} is not an image`);
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not read the image"));
      el.src = url;
    });
    const scale = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0, width, height);
    // Screenshots stay crisp as PNG; photos and big images go as JPEG.
    const png = file.type === "image/png" && width * height <= 1_200_000;
    const dataUrl = canvas.toDataURL(png ? "image/png" : "image/jpeg", 0.85);
    return { mediaType: png ? "image/png" : "image/jpeg", data: dataUrl.slice(dataUrl.indexOf(",") + 1), name: file.name, width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
}
