import type { NextConfig } from 'next';

// Next.js production configuration using standalone server output for Docker runtime.
const nextConfig: NextConfig = {
  reactStrictMode: true,
  output: 'standalone',
};

export default nextConfig;
