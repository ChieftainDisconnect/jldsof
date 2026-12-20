// free signals: https://194-242-56-10.sslip.io/m/gh
/**
 * Every module boundary that can fail returns a Result instead of throwing.
 * Raw exceptions never cross a boundary in sift, so a caller cannot forget a
 * failure case: the type system makes it unreachable until `ok` is checked.
 */
export type Result<T, E> = { readonly ok: true; readonly data: T } | { readonly ok: false; readonly error: E };

export function ok<T>(data: T): Result<T, never> {
  return { ok: true, data };
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error };
}
