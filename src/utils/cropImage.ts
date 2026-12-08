import type { Area } from 'react-easy-crop'

export const createImage = (url: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image()
    image.addEventListener('load', () => resolve(image))
    image.addEventListener('error', (error) => reject(error))
    image.setAttribute('crossOrigin', 'anonymous')
    image.src = url
  })

export async function getCroppedImg(
  imageSrc: string,
  pixelCrop: Area,
  rotation = 0,
  outputMime: 'image/png' | 'image/jpeg' | 'image/webp' = 'image/png',
): Promise<Blob | null> {
  const image = await createImage(imageSrc)
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')

  if (!ctx) {
    return null
  }

  const maxSize = Math.max(image.width, image.height)
  const safeArea = Math.round(2 * ((maxSize / 2) * Math.sqrt(2)))

  canvas.width = safeArea
  canvas.height = safeArea

  ctx.translate(safeArea / 2, safeArea / 2)
  ctx.rotate((rotation * Math.PI) / 180)
  ctx.translate(-safeArea / 2, -safeArea / 2)

  ctx.drawImage(
    image,
    safeArea / 2 - image.width * 0.5,
    safeArea / 2 - image.height * 0.5,
  )

  const data = ctx.getImageData(0, 0, safeArea, safeArea)

  canvas.width = pixelCrop.width
  canvas.height = pixelCrop.height

  ctx.putImageData(
    data,
    Math.round(0 - safeArea / 2 + image.width * 0.5 - pixelCrop.x),
    Math.round(0 - safeArea / 2 + image.height * 0.5 - pixelCrop.y),
  )

  // Downscale large avatars to max 512x512 for fast upload
  const MAX_DIM = 512
  let exportCanvas = canvas
  if (pixelCrop.width > MAX_DIM || pixelCrop.height > MAX_DIM) {
    const scaled = document.createElement('canvas')
    scaled.width = MAX_DIM
    scaled.height = MAX_DIM
    const sCtx = scaled.getContext('2d')
    if (sCtx) {
      sCtx.drawImage(canvas, 0, 0, MAX_DIM, MAX_DIM)
      exportCanvas = scaled
    }
  }

  return new Promise((resolve) => {
    exportCanvas.toBlob(
      (file) => resolve(file),
      outputMime,
      outputMime === 'image/jpeg' ? 0.92 : undefined,
    )
  })
}
