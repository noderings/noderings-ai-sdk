import path from "node:path";
import type { NextConfig } from "next";

const config: NextConfig = {
  // The example uses the package from this repository (file:../..), which lives outside this folder.
  turbopack: { root: path.join(__dirname, "../..") },
  outputFileTracingRoot: path.join(__dirname, "../.."),
};

export default config;
