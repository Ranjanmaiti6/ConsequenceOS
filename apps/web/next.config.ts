import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  transpilePackages: [
    "@consequenceos/shared-contracts",
    "@consequenceos/city-layout",
    "@consequenceos/demo-data",
    "@consequenceos/ui",
  ],
};

export default nextConfig;
