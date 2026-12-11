import { toPng } from 'html-to-image'
import type { Segment } from '../types/competition'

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
  const width = Math.ceil(element.getBoundingClientRect().width)
  if (width < 1) throw new Error('画像の幅を取得できませんでした。')

  const clone = element.cloneNode(true) as HTMLElement
  clone.dataset.resultImageCapture = 'true'
  clone.style.width = `${width}px`
  if (!clone.querySelector('[data-result-image-scroll]')) {
    throw new Error('画像にする結果の範囲を特定できませんでした。')
  }
  clone.querySelectorAll('[data-result-image-exclude]').forEach((node) => node.remove())

  const staging = document.createElement('div')
  staging.style.cssText = [
    'position:fixed',
    'left:-100000px',
    'top:0',
    `width:${width}px`,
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

    const dataUrl = await toPng(clone, {
      width,
      height,
      pixelRatio: 2,
      backgroundColor: '#ffffff',
    })
    return resultPngDataUrlToBlob(dataUrl)
  } finally {
    staging.remove()
  }
}
