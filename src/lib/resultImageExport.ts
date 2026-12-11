import { getFontEmbedCSS, toPng } from 'html-to-image'
import type { Segment } from '../types/competition'

const RESULT_IMAGE_WIDTH = 390
// Keep aligned with the font families and weights loaded for the result screen.
const RESULT_IMAGE_FONT_FACES = [
  { family: 'Fredoka', weight: 700 },
  { family: 'M PLUS Rounded 1c', weight: 500 },
  { family: 'M PLUS Rounded 1c', weight: 700 },
  { family: 'M PLUS Rounded 1c', weight: 800 },
] as const

export function createResultImageFileName(entryId: string, segment: Segment): string {
  const safeEntryId = entryId.replace(/[^a-zA-Z0-9_-]/g, '-')
  return `judging-result-${safeEntryId}-${segment}.png`
}

export function resultPngDataUrlToBlob(dataUrl: string): Blob {
  const separatorIndex = dataUrl.indexOf(',')
  if (separatorIndex < 0 || !dataUrl.slice(0, separatorIndex).includes('image/png')) {
    throw new Error('PNG画像データを読み取れませんでした。')
  }

  const binary = atob(dataUrl.slice(separatorIndex + 1))
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
  if (bytes.length === 0) throw new Error('PNG画像データが空です。')
  return new Blob([bytes], { type: 'image/png' })
}

export async function createResultPngBlob(element: HTMLElement): Promise<Blob> {
  const clone = element.cloneNode(true) as HTMLElement
  clone.dataset.resultImageCapture = 'true'
  clone.style.width = `${RESULT_IMAGE_WIDTH}px`
  clone.style.maxWidth = 'none'
  if (!clone.querySelector('[data-result-image-scroll]')) {
    throw new Error('画像にする結果の範囲を特定できませんでした。')
  }
  clone.querySelectorAll('[data-result-image-exclude]').forEach((node) => node.remove())

  const staging = document.createElement('div')
  staging.style.cssText = [
    'position:fixed',
    'left:-100000px',
    'top:0',
    `width:${RESULT_IMAGE_WIDTH}px`,
    'height:auto',
    'overflow:visible',
    'pointer-events:none',
    'z-index:-1',
  ].join(';')
  staging.append(clone)
  document.body.append(staging)

  try {
    await document.fonts?.ready
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))

    const height = Math.ceil(clone.scrollHeight)
    if (height < 1) throw new Error('画像の高さを取得できませんでした。')
    const text = clone.textContent?.trim() || ' '
    await Promise.all(RESULT_IMAGE_FONT_FACES.map(async ({ family, weight }) => {
      try {
        await document.fonts?.load(`${weight} 12px "${family}"`, text)
      } catch {
        // Font loading is best-effort; keep going with the screen's CSS fallbacks.
      }
    }))

    let fontEmbedCSS = ''
    try {
      fontEmbedCSS = await getFontEmbedCSS(clone)
    } catch {
      // External CSS/font failures must not prevent exporting the result image.
    }

    const imageOptions = {
      width: RESULT_IMAGE_WIDTH,
      height,
      pixelRatio: 2,
      backgroundColor: '#ffffff',
    } as const
    let dataUrl: string
    if (fontEmbedCSS) {
      try {
        dataUrl = await toPng(clone, { ...imageOptions, fontEmbedCSS })
      } catch {
        dataUrl = await toPng(clone, { ...imageOptions, skipFonts: true })
      }
    } else {
      dataUrl = await toPng(clone, { ...imageOptions, skipFonts: true })
    }
    return resultPngDataUrlToBlob(dataUrl)
  } finally {
    staging.remove()
  }
}
