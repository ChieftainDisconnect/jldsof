/**
 * Prices, at a precision the price deserves.
 *
 * Two decimal places is right for bitcoin and useless for the rest of the top
 * hundred: SHIB, PEPE and BONK all trade below a cent, and a fixed two-decimal
 * formatter renders their price, their range and their traded bands as "$0.00".
 * That is not a rounding annoyance. It puts "$0.00 to $0.00" in front of a
 * reader and, worse, into the synthesis prompt, where a model is then asked to
 * describe where the price spent its time.
 */
const CACHE = new Map<number, Intl.NumberFormat>();

function formatter(digits: number): Intl.NumberFormat {
  const cached = CACHE.get(digits);
  if (cached) return cached;

  const made = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  CACHE.set(digits, made);
  return made;
}

/**
 * Enough decimals to tell two prices apart, and no more. A dollar coin keeps
 * cents; a coin worth a hundredth of a cent gets the digits that make its
 * moves visible.
 */
export function formatPrice(value: number): string {
  const size = Math.abs(value);
  if (size >= 1) return formatter(2).format(value);
  if (size >= 0.01) return formatter(4).format(value);
  if (size >= 0.0001) return formatter(6).format(value);
  return formatter(8).format(value);
}
