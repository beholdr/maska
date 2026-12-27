import { Mask, MaskOptions } from './mask'
import { parseInput } from './parser'

type OnMaskaType = (detail: MaskaDetail) => void
type MaskaTarget = string | NodeListOf<HTMLInputElement> | HTMLInputElement

export interface MaskInputOptions extends MaskOptions {
  onMaska?: OnMaskaType | OnMaskaType[]
  preProcess?: (value: string) => string
  postProcess?: (value: string) => string
}

export interface MaskaDetail {
  masked: string
  unmasked: string
  completed: boolean
}

export const supportedTypes = ['text', 'search', 'url', 'tel', 'password']

export class MaskInput {
  readonly items = new Map<HTMLInputElement, Mask>()
  private readonly eventAbortController: AbortController
  private readonly lastValues = new WeakMap<HTMLInputElement, string>()

  constructor (target: MaskaTarget, private options: MaskInputOptions = {}) {
    this.eventAbortController = new AbortController()
    this.init(this.getInputs(target))
  }

  update (options: MaskInputOptions = {}): void {
    this.options = { ...options }
    this.init(Array.from(this.items.keys()))
  }

  updateValue (input: HTMLInputElement): void {
    if (input.value !== '' && input.value !== this.processInput(input)?.masked) {
      this.setValue(input, input.value)
    }
  }

  destroy (): void {
    this.eventAbortController.abort()
    this.items.clear()
  }

  private init (inputs: HTMLInputElement[]): void {
    const defaults = this.getOptions(this.options)

    for (const input of inputs) {
      if (!supportedTypes.includes(input.type)) continue

      if (!this.items.has(input)) {
        const { signal }: { signal: AbortSignal } = this.eventAbortController
        input.addEventListener('input', this.onInput, { capture: true, signal })
      }

      const mask = new Mask(parseInput(input, defaults))
      this.items.set(input, mask)
      this.lastValues.set(input, input.value)

      queueMicrotask(() => this.updateValue(input))
    }
  }

  private getInputs (target: MaskaTarget): HTMLInputElement[] {
    if (typeof target === 'string') {
      return Array.from(document.querySelectorAll(target))
    }

    return 'length' in target ? Array.from(target) : [target]
  }

  private getOptions (options: MaskInputOptions): MaskOptions {
    const { onMaska, preProcess, postProcess, ...opts } = options

    return opts
  }

  private readonly onInput = (e: Event | InputEvent): void => {
    // check both CustomEvent and isTrusted https://github.com/beholdr/maska/issues/227
    // also check for bubbles because of Safari autofill bug https://github.com/beholdr/maska/issues/238
    if (e instanceof CustomEvent && e.type === 'input' && !e.isTrusted && !e.bubbles) {
      return
    }

    const input = e.target as HTMLInputElement
    const mask = this.items.get(input)

    if (mask === undefined) return

    const isDelete = 'inputType' in e && e.inputType.startsWith('delete')
    let value = input.value

    if (isDelete && mask.isEager()) {
      const previous = this.lastValues.get(input)
      const pos = input.selectionStart
      if (!mask.isReversed() && previous != null && previous.length > value.length && pos != null && pos < value.length) {
        const prefix = value.slice(0, pos)
        const suffix = value.slice(pos)
        // Only discard a suffix that the mask generated, never digits typed after it.
        if (previous.startsWith(prefix) && previous.endsWith(suffix) && mask.masked(previous.slice(0, -suffix.length)) === previous) {
          value = prefix
        }
      }

      if (mask.unmasked(value) === '') value = ''
    }

    this.fixCursor(input, isDelete, () => this.setValue(input, value))
  }

  private fixCursor (input: HTMLInputElement, isDelete: boolean, closure: CallableFunction): void {
    const pos = input.selectionStart
    const value = input.value

    closure()

    // if pos is null, it means element does not support setSelectionRange
    // and when cursor at the end, skip non-delete event
    if (pos === null || (pos === value.length && !isDelete)) return

    const valueNew = input.value
    const leftPart = value.slice(0, pos)
    const leftPartNew = valueNew.slice(0, pos)
    const unmasked = this.processInput(input, leftPart)?.unmasked
    const unmaskedNew = this.processInput(input, leftPartNew)?.unmasked

    if (unmasked === undefined || unmaskedNew === undefined) return

    let posFixed = pos

    if (leftPart !== leftPartNew) {
      if (isDelete) {
        posFixed += valueNew.length - value.length
      } else if (unmasked.length === 0) {
        posFixed = 0
      } else {
        // place cursor right after the same count of unmasked characters:
        // multi-char literal sequences can push it further than the length
        // difference of the left parts
        posFixed = valueNew.length

        for (let i = 1; i <= valueNew.length; i++) {
          const unmaskedPrefix = this.processInput(input, valueNew.slice(0, i))?.unmasked ?? ''

          if (unmaskedPrefix.length >= unmasked.length) {
            posFixed = i
            break
          }
        }
      }
    }

    input.setSelectionRange(posFixed, posFixed)
  }

  private setValue (input: HTMLInputElement, value: string): void {
    const detail = this.processInput(input, value)

    if (detail === undefined) return

    input.value = detail.masked
    this.lastValues.set(input, input.value)

    if (this.options.onMaska != null) {
      if (Array.isArray(this.options.onMaska)) {
        this.options.onMaska.forEach((f) => f(detail))
      } else {
        this.options.onMaska(detail)
      }
    }

    input.dispatchEvent(new CustomEvent<MaskaDetail>('maska', { detail }))
    input.dispatchEvent(new CustomEvent('input', { detail: detail.masked }))
  }

  private processInput (input: HTMLInputElement, value?: string): MaskaDetail | undefined {
    const mask = this.items.get(input)

    if (mask === undefined) return undefined

    let valueNew = value ?? input.value

    if (this.options.preProcess != null) {
      valueNew = this.options.preProcess(valueNew)
    }

    let masked = mask.masked(valueNew)

    if (this.options.postProcess != null) {
      masked = this.options.postProcess(masked)
    }

    return {
      masked,
      unmasked: mask.unmasked(valueNew),
      completed: mask.completed(valueNew)
    }
  }
}
