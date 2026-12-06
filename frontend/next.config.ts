import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Yjs, y-protocols, and lib0 are ESM-only packages.
  // transpilePackages tells Next.js webpack to process them through Babel/SWC
  // so they can be imported in both Server and Client Components.
  transpilePackages: ["yjs", "y-protocols", "lib0"],
};

export default nextConfig;
