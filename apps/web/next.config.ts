import { loadEnvConfig } from "@next/env";
import path from "node:path";
import type { NextConfig } from "next";

// The API and web app share the repository-root .env during local development.
loadEnvConfig(path.resolve(process.cwd(), "../.."));

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
};

export default nextConfig;
