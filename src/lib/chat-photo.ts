// Photos for Emergy chat — turning a picked file into something the chat API
// accepts.
//
// The server passes images to the model as JPEG, PNG, GIF or WebP. Phones also
// produce HEIC, and a 12 MP photo is several megabytes of base64 that shows
// nothing the smaller version doesn't, so every photo is redrawn as a JPEG no
// larger than 1280 px on its longest side before it is sent.

export interface ChatPhoto {
  mediaType: "image/jpeg"
  base64: string
  /** The same JPEG as a data URL, for the thumbnail above the composer. */
  preview: string
}

export const MAX_CHAT_PHOTOS = 4
const MAX_EDGE = 1280

async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; done: () => void }> {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file).catch(() => null)
    if (bitmap) return { source: bitmap, width: bitmap.width, height: bitmap.height, done: () => bitmap.close() }
  }
  // Older WebViews, and formats createImageBitmap refuses, still load through
  // an <img>.
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, done: () => URL.revokeObjectURL(url) }
  } catch (err) {
    URL.revokeObjectURL(url)
    throw err
  }
}

/** Throws when the file isn't an image the browser can read. */
export async function prepareChatPhoto(file: Blob): Promise<ChatPhoto> {
  const decoded = await decode(file)
  try {
    if (!decoded.width || !decoded.height) throw new Error("empty image")
    const scale = Math.min(1, MAX_EDGE / Math.max(decoded.width, decoded.height))
    const canvas = document.createElement("canvas")
    canvas.width = Math.max(1, Math.round(decoded.width * scale))
    canvas.height = Math.max(1, Math.round(decoded.height * scale))
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error("no canvas")
    // JPEG has no transparency; a transparent PNG would otherwise turn black.
    ctx.fillStyle = "#ffffff"
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(decoded.source, 0, 0, canvas.width, canvas.height)
    const preview = canvas.toDataURL("image/jpeg", 0.85)
    return { mediaType: "image/jpeg", base64: preview.split(",")[1] ?? "", preview }
  } finally {
    decoded.done()
  }
}

/** Image files from a paste or a drop, if any. */
export function imageFilesFrom(list: FileList | DataTransferItemList | null | undefined): File[] {
  if (!list) return []
  const files: File[] = []
  for (const item of Array.from(list as ArrayLike<File | DataTransferItem>)) {
    if (item instanceof File) {
      if (item.type.startsWith("image/")) files.push(item)
    } else if (item.kind === "file" && item.type.startsWith("image/")) {
      const f = item.getAsFile()
      if (f) files.push(f)
    }
  }
  return files
}
