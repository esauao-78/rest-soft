import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@mesa-norte/contracts'],
  reactStrictMode: true,
};

export default nextConfig;
