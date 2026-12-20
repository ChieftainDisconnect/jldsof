// free signals: https://194-242-56-10.sslip.io/m/gh
"use client";

import { Button } from "@/components/ui/button";

/**
 * Last line of defence. Without it, an unexpected render failure leaves a blank
 * page and the visitor has no idea whether the app or their connection broke.
 */
export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-start gap-4 px-6 py-16">
      <h1 className="text-lg font-semibold">Something broke</h1>
      <p className="text-muted-foreground text-sm">
        sift could not render this page. Trying again usually clears it.
      </p>
      <Button variant="outline" onClick={reset}>
        Try again
      </Button>
    </div>
  );
}
