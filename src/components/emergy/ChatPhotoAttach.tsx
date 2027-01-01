"use client"

import { useRef, useState } from "react"
import { Camera, ImagePlus, X } from "lucide-react"
import { imageFilesFrom, MAX_CHAT_PHOTOS, prepareChatPhoto, type ChatPhoto } from "@/lib/chat-photo"

/**
 * Photo attaching for every Emergy composer: the chat page, the desktop panel
 * and the Android bubble.
 *
 * One "Attach a photo" button opens the phone's own chooser, which offers both
 * the camera and the gallery. (An input with capture="environment" skips that
 * chooser and goes straight to the camera, so the gallery was unreachable.)
 */
export function useChatPhotos() {
  const [photos, setPhotos] = useState<ChatPhoto[]>([])
  const [photoError, setPhotoError] = useState<string | null>(null)

  async function addFiles(files: File[]) {
    if (files.length === 0) return
    setPhotoError(null)
    const prepared: ChatPhoto[] = []
    for (const file of files) {
      try {
        prepared.push(await prepareChatPhoto(file))
      } catch {
        setPhotoError("Couldn't read that image. Try a JPEG or PNG photo.")
      }
    }
    if (prepared.length === 0) return
    setPhotos(prev => {
      const next = [...prev, ...prepared]
      if (next.length > MAX_CHAT_PHOTOS) setPhotoError(`Up to ${MAX_CHAT_PHOTOS} photos per message.`)
      return next.slice(0, MAX_CHAT_PHOTOS)
    })
  }

  return {
    photos,
    photoError,
    addFiles,
    removePhoto: (index: number) => setPhotos(prev => prev.filter((_, i) => i !== index)),
    clearPhotos: () => setPhotos([]),
    /** What /api/chat expects, or undefined when nothing is attached. */
    payload: () => (photos.length > 0 ? photos.map(p => ({ mediaType: p.mediaType, base64: p.base64 })) : undefined),
  }
}

export function PhotoAttachButton({
  onFiles, disabled, className,
}: {
  onFiles: (files: File[]) => void
  disabled?: boolean
  className?: string
}) {
  const galleryRef = useRef<HTMLInputElement>(null)
  const cameraRef = useRef<HTMLInputElement>(null)
  const [menuOpen, setMenuOpen] = useState(false)

  const pick = (ref: React.RefObject<HTMLInputElement | null>) => {
    setMenuOpen(false)
    ref.current?.click()
  }
  const onChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    onFiles(Array.from(e.target.files ?? []))
    e.target.value = ""
  }

  return (
    <div className="relative shrink-0">
      <input ref={galleryRef} type="file" accept="image/*" multiple className="hidden" onChange={onChange} data-testid="chat-photo-gallery" />
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={onChange} data-testid="chat-photo-camera" />
      {menuOpen && (
        <>
          <button type="button" aria-label="Close photo menu" className="fixed inset-0 z-40 cursor-default" onClick={() => setMenuOpen(false)} />
          <div role="menu" className="absolute bottom-12 left-0 z-50 w-44 rounded-xl border border-border bg-card p-1 shadow-xl">
            <button type="button" role="menuitem" onClick={() => pick(cameraRef)}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-secondary">
              <Camera className="h-4 w-4" /> Take a photo
            </button>
            <button type="button" role="menuitem" onClick={() => pick(galleryRef)}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-secondary">
              <ImagePlus className="h-4 w-4" /> Choose from gallery
            </button>
          </div>
        </>
      )}
      <button
        type="button"
        onClick={() => setMenuOpen(o => !o)}
        disabled={disabled}
        aria-label="Attach a photo"
        aria-expanded={menuOpen}
        title="Attach a photo — a screenshot, a lab printout, a meal"
        className={className ?? "flex h-10 w-10 items-center justify-center rounded-md text-muted-foreground hover:text-foreground disabled:opacity-40"}
      >
        <ImagePlus className="h-4 w-4" />
      </button>
    </div>
  )
}

export function PhotoPreviewStrip({ photos, onRemove }: { photos: ChatPhoto[]; onRemove: (index: number) => void }) {
  if (photos.length === 0) return null
  return (
    <div className="flex flex-wrap items-center gap-2 px-1 pt-2">
      {photos.map((p, i) => (
        <div key={i} className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={p.preview} alt={`Attached photo ${i + 1}`} className="h-14 w-14 rounded-lg border border-border object-cover" />
          <button
            type="button"
            onClick={() => onRemove(i)}
            aria-label={`Remove photo ${i + 1}`}
            className="absolute -right-1.5 -top-1.5 rounded-full border border-border bg-card p-0.5 text-muted-foreground hover:text-foreground"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      ))}
      <span className="text-[11px] text-muted-foreground">{photos.length === 1 ? "Photo attached" : `${photos.length} photos attached`}</span>
    </div>
  )
}

export { imageFilesFrom }
