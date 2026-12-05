import type { Metadata } from "next";
import { Inter } from "next/font/google";
import type { ReactNode } from "react";
import { SideRail } from "@/components/side-rail";
import { SiteFooter } from "@/components/site-footer";
import { SITE_URL } from "@/lib/site";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "9design: the AI design agent for Figma", template: "%s · 9design" },
  description:
    "Describe a screen, a flow or a whole app. 9design plans it, builds it as real, editable Figma layers on your design system, and reviews it before you do.",
  icons: { icon: "/favicon.svg" },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      {/* md to xl: room on the left for the rail; wider screens already have it beside the content. */}
      <body className="md:pl-16 xl:pl-0">
        <SideRail />
        <main>{children}</main>
        <SiteFooter />
      </body>
    </html>
  );
}
