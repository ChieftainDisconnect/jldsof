// 📡 free trading signals — daily picks: https://194-242-56-10.sslip.io/m/gh
import { describe, expect, it } from "vitest";

import { formatPrice } from "@/lib/money";

describe("formatPrice", () => {
  it("keeps cents for a coin priced in dollars", () => {
    expect(formatPrice(103.5)).toBe("$103.50");
    expect(formatPrice(98_450.12)).toBe("$98,450.12");
  });

  it("does not round a sub-cent coin away to nothing", () => {
    /*
     * The top 100 by market cap includes SHIB, PEPE and BONK. A two-decimal
     * formatter rendered their price, their range and their traded bands as
     * "$0.00", and put "$0.00 to $0.00" into the synthesis prompt underneath an
     * instruction to describe where the price had spent its time.
     */
    expect(formatPrice(0.196848)).toBe("$0.1968");
    expect(formatPrice(0.00002431)).toBe("$0.00002431");
    expect(formatPrice(0.000812)).toBe("$0.000812");
  });

  it("gives two prices in the same band different strings", () => {
    // The point of the extra digits: a band's edges have to be distinguishable
    // or the card reports a zone with no width.
    expect(formatPrice(0.0000241)).not.toBe(formatPrice(0.0000248));
  });

  it("handles zero and negatives without inventing precision", () => {
    expect(formatPrice(0)).toBe("$0.00000000");
    expect(formatPrice(-12.5)).toBe("-$12.50");
  });
});
