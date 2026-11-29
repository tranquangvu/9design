import type { NextConfig } from "next";

const config: NextConfig = {
  // A static marketing site: every page is prerendered, nothing runs on a server.
  output: "export",
  images: { unoptimized: true },
};

export default config;
