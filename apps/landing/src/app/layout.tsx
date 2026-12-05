import type { Metadata } from "next";
import { DM_Mono, Inter, Jost } from "next/font/google";
import type { ReactNode } from "react";
import { SideRail } from "@/components/side-rail";
import { SiteFooter } from "@/components/site-footer";
import { THEME_SCRIPT } from "@/components/theme-toggle";
import { SITE_URL } from "@/lib/site";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

/** The sidebar only: a mono, so its vertical labels keep one column against Inter's body copy. */
const dmMono = DM_Mono({ subsets: ["latin"], weight: ["500"], variable: "--font-rail-face" });

/** The wordmark only: a geometric sans, so the name reads as a mark rather than as body copy. */
const jost = Jost({ subsets: ["latin"], weight: ["600"], variable: "--font-brand-face" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "9design: the AI design agent for Figma", template: "%s · 9design" },
  description:
    "Describe a screen, a flow or a whole app. 9design plans it, builds it as real, editable Figma layers on your design system, and reviews it before you do.",
  icons: { icon: "/favicon.svg" },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The head script adds `dark` before hydration, so the class differs from the server's on purpose.
    <html lang="en" className={`${inter.variable} ${dmMono.variable} ${jost.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      {/* The sidebar is fixed to the left edge at md and up, so the page starts after its width. */}
      <body className="pt-20 md:pt-0 md:pl-12">
        <SideRail />
        <main>{children}</main>
        <SiteFooter />
      </body>
    </html>
  );
}
