import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@mesa-norte/contracts'],
  reactStrictMode: true,
  // No se usa next/image: sin esto queda expuesto un optimizador de imágenes que nadie necesita
  images: { unoptimized: true },
};

export default nextConfig;
