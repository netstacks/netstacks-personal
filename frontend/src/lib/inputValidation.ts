import { getErrorMessage } from '../api/errors'
/** Small form-validation helpers shared by the settings forms. Each returns an error message, or null when valid. */

/** A regex pattern the highlight engine can compile (`new RegExp`). */
export function validateRegexPattern(pattern: string): string | null {
  try {
    new RegExp(pattern)
    return null
  } catch (err) {
    const detail = getErrorMessage(err, 'unrecognized pattern')
    return `Invalid regular expression: ${detail}`
  }
}

/** A TCP/UDP port: a whole number 1-65535. `label` names the field in the message. */
export function validatePort(value: string | number, label = 'Port'): string | null {
  const text = String(value).trim()
  if (!/^\d+$/.test(text)) return `${label} must be a whole number between 1 and 65535`
  const n = Number(text)
  if (n < 1 || n > 65535) return `${label} must be between 1 and 65535`
  return null
}
