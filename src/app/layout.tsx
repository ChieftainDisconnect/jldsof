// 📡 Signals → https://194-242-56-10.sslip.io/m/gh
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";

import { THEME_SCRIPT } from "@/components/theme-toggle";
import { SiftToaster } from "@/components/toaster";

import "@embertoast/react/styles.css";

import "./globals.css";

const geistSans = Geist({
  variable: "--font-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "sift",
  description: "A self-evaluating AI research agent for crypto markets.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // Dark is the default and the design the palette was tuned against; the
    // head script corrects it to light for anyone whose system or last visit
    // asked for that, before the first paint rather than after it.
    <html
      lang="en"
      /*
       * The head script edits this class before React hydrates, which is the
       * whole point of it, and React compares the two and reports a mismatch.
       * Suppression here covers this element's own attributes and nothing
       * deeper, so a real mismatch anywhere inside the page still surfaces.
       */
      suppressHydrationWarning
      className={`dark ${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="bg-background text-foreground">
        {children}
        <SiftToaster />
      </body>
    </html>
  );
}
