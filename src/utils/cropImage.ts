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
  maxDimension = 512,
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

  // Downscale large crops proportionally to preserve aspect ratio for fast upload
  let exportCanvas = canvas
  const longestSide = Math.max(pixelCrop.width, pixelCrop.height)
  if (maxDimension > 0 && longestSide > maxDimension) {
    const scale = maxDimension / longestSide
    const targetWidth = Math.max(1, Math.round(pixelCrop.width * scale))
    const targetHeight = Math.max(1, Math.round(pixelCrop.height * scale))
    const scaled = document.createElement('canvas')
    scaled.width = targetWidth
    scaled.height = targetHeight
    const sCtx = scaled.getContext('2d')
    if (sCtx) {
      sCtx.drawImage(canvas, 0, 0, targetWidth, targetHeight)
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
