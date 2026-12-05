import type { Metadata } from "next";
import { DM_Sans, Inter } from "next/font/google";
import type { ReactNode } from "react";
import { SideRail } from "@/components/side-rail";
import { SiteFooter } from "@/components/site-footer";
import { SITE_URL } from "@/lib/site";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

/** The sidebar only: rounder and warmer than Inter, which carries the body copy. */
const dmSans = DM_Sans({ subsets: ["latin"], weight: ["500"], variable: "--font-rail-face" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "9design: the AI design agent for Figma", template: "%s · 9design" },
  description:
    "Describe a screen, a flow or a whole app. 9design plans it, builds it as real, editable Figma layers on your design system, and reviews it before you do.",
  icons: { icon: "/favicon.svg" },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${dmSans.variable}`}>
      {/* The sidebar is fixed to the left edge at md and up, so the page starts after its width. */}
      <body className="pt-14 md:pt-0 md:pl-12">
        <SideRail />
        <main>{children}</main>
        <SiteFooter />
      </body>
    </html>
  );
}
