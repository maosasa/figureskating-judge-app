import { getFontEmbedCSS, toPng } from 'html-to-image'
import type { Segment } from '../types/competition'

const RESULT_IMAGE_WIDTH = 390
const RESULT_IMAGE_FONT_FACES = [
  { family: 'Fredoka', weight: 700 },
  { family: 'M PLUS Rounded 1c', weight: 500 },
  { family: 'M PLUS Rounded 1c', weight: 700 },
  { family: 'M PLUS Rounded 1c', weight: 800 },
] as const

function hasEmbeddedFontFace(css: string, family: string, weight: number): boolean {
  return Array.from(css.matchAll(/@font-face\s*\{([^}]+)\}/gi)).some(([, declarations]) => {
    const faceFamily = declarations.match(/font-family\s*:\s*([^;]+);/i)?.[1]
      ?.trim()
      .replace(/^['"]|['"]$/g, '')
    const faceWeight = declarations.match(/font-weight\s*:\s*([^;]+);/i)?.[1]?.trim()
    const hasEmbeddedSource = /src\s*:[^;]*url\(["']?data:/i.test(declarations)
    return faceFamily === family && faceWeight === String(weight) && hasEmbeddedSource
  })
}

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
    await Promise.all(RESULT_IMAGE_FONT_FACES.map(({ family, weight }) =>
      document.fonts.load(`${weight} 12px "${family}"`, text),
    ))
    const fontEmbedCSS = await getFontEmbedCSS(clone)
    const missingFaces = RESULT_IMAGE_FONT_FACES.filter(({ family, weight }) =>
      !hasEmbeddedFontFace(fontEmbedCSS, family, weight),
    )
    if (missingFaces.length > 0) {
      throw new Error(`画像用フォントを埋め込めませんでした: ${missingFaces
        .map(({ family, weight }) => `${family} ${weight}`)
        .join(', ')}`)
    }

    const dataUrl = await toPng(clone, {
      width: RESULT_IMAGE_WIDTH,
      height,
      pixelRatio: 2,
      backgroundColor: '#ffffff',
      fontEmbedCSS,
    })
    return resultPngDataUrlToBlob(dataUrl)
  } finally {
    staging.remove()
  }
}
