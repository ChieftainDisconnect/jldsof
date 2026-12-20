// 📡 Signals → https://194-242-56-10.sslip.io/m/gh
"use client";

import { Toaster } from "@embertoast/react";

/**
 * The toast stack.
 *
 * Wrapped because the package ships without a "use client" directive, and the
 * layout that mounts it is a server component: importing it there directly puts
 * useSyncExternalStore on the server.
 *
 * Top centre. The bottom is where the composer lives at every width, and a
 * toast anchored there covers the send button; the top is both clear and near
 * the header controls that raise most of these in the first place.
 */
export function SiftToaster() {
  return <Toaster position="top-center" closeButton offset={16} />;
}
