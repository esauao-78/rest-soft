import type { NextConfig } from 'next';

// En el servidor se construye con poca memoria. Tipos y lint se revisan antes de publicar.
const lowMemoryBuild = process.env.RESTIA_LOW_MEMORY_BUILD === '1';

const nextConfig: NextConfig = {
  transpilePackages: ['@mesa-norte/contracts'],
  reactStrictMode: true,
  // No se usa next/image: sin esto queda expuesto un optimizador de imágenes que nadie necesita
  images: { unoptimized: true },
  // Next manda los metadatos en el <body> cuando la página es dinámica, y Chrome solo reconoce
  // el manifiesto en el <head>: sin esto ninguna app se puede instalar
  htmlLimitedBots: /.*/,
  ...(lowMemoryBuild
    ? {
        typescript: { ignoreBuildErrors: true },
        eslint: { ignoreDuringBuilds: true },
        experimental: { cpus: 1, webpackMemoryOptimizations: true },
      }
    : {}),
};

export default nextConfig;
