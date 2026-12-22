import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Dependencies are hoisted to the npm workspace root, one level up.
  turbopack: { root: path.resolve(process.cwd(), "..") },
};

export default nextConfig;
