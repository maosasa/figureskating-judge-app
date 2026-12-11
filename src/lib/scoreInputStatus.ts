export interface GoeInputElement {
  id: string
  isNv?: boolean
}

export function getUnenteredGoeElementIds(
  elements: readonly GoeInputElement[],
  enteredElementIds: ReadonlySet<string>,
): string[] {
  return elements
    .filter((element) => !element.isNv && !enteredElementIds.has(element.id))
    .map((element) => element.id)
}

export function getNextUnenteredGoeElementId(
  elements: readonly GoeInputElement[],
  enteredElementIds: ReadonlySet<string>,
  currentElementId: string,
): string | null {
  if (elements.length === 0) return null
  const currentIndex = elements.findIndex((element) => element.id === currentElementId)
  const startIndex = Math.max(currentIndex, -1)

  for (let offset = 1; offset <= elements.length; offset += 1) {
    const index = (startIndex + offset) % elements.length
    const element = elements[index]
    if (!element.isNv && !enteredElementIds.has(element.id)) return element.id
  }

  return null
}

export function shouldConfirmIncompleteScore(
  elements: readonly GoeInputElement[],
  enteredElementIds: ReadonlySet<string>,
  pcsWasConfirmedOrEdited: boolean,
): boolean {
  return getUnenteredGoeElementIds(elements, enteredElementIds).length > 0
    || !pcsWasConfirmedOrEdited
}
