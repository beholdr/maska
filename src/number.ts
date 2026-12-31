import { MaskOptions } from './mask'

const digitRegex = /\p{Nd}/gu
const digitTest = /\p{Nd}/u

const normalizeDigits = (input: string): string =>
  input.replace(digitRegex, (digit) => {
    const code = digit.codePointAt(0) as number
    let start = code

    while (digitTest.test(String.fromCodePoint(start - 1))) {
      start -= 1
    }

    return String((code - start) % 10)
  })

const prepare = (input: string, group: string, decimal: string): string =>
  normalizeDigits(input.replaceAll(group, '').replace(decimal, '.'))
    .replace('..', '.')
    .replace(/[^.\d]/g, '')

// numbers below 1e-6 and from 1e21 are converted to a string with an exponent
const isExponential = (input: string): boolean =>
  input.includes('e') && String(Number(input)) === input

const expandExponent = (input: string): string =>
  Math.abs(Number(input)).toLocaleString('en', { maximumFractionDigits: 20, useGrouping: false })

const createFormatter = (min: number, max: number, opts: MaskOptions): Intl.NumberFormat =>
  new Intl.NumberFormat(opts.number?.locale ?? 'en', {
    minimumFractionDigits: min,
    maximumFractionDigits: max,
    roundingMode: 'trunc'
  })

export const processNumber = (value: string, masked = true, opts: MaskOptions): string => {
  const sign = opts.number?.unsigned !== true && value.startsWith('-') ? '-' : ''
  const fraction = opts.number?.fraction ?? 0

  let formatter = createFormatter(0, fraction, opts)
  const parts = formatter.formatToParts(1000000.12)
  const group = parts.find((part) => part.type === 'group')?.value ?? ' '
  const decimal = parts.find((part) => part.type === 'decimal')?.value ?? '.'
  const float = isExponential(value) ? expandExponent(value) : prepare(value, group, decimal)

  if (Number.isNaN(parseFloat(float))) return sign

  // allow zero at the end
  const floatParts = float.split('.')
  if (floatParts[1] != null && floatParts[1].length >= 1) {
    const min = floatParts[1].length <= fraction ? floatParts[1].length : fraction
    formatter = createFormatter(min, fraction, opts)
  }

  let result = formatter.format(parseFloat(float))

  if (!masked) {
    result = prepare(result, group, decimal)
  } else if (fraction > 0 && float.endsWith('.') && !float.slice(0, -1).includes('.')) {
    // if ends with decimal separator
    result += decimal
  }

  return sign + result
}
