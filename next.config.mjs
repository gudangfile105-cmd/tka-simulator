/** @type {import('next').NextConfig} */
const nextConfig = {
  // pdf-parse & mammoth tidak di-bundle ke server: pdf-parse v2 memuat
  // worker-nya lewat path relatif terhadap modulnya sendiri, yang rusak
  // bila di-bundle ke .next/server. Sebagai paket eksternal, require()
  // runtime mengarah ke node_modules dan worker ter-resolve dengan benar.
  serverExternalPackages: ["pdf-parse", "mammoth"],
};

export default nextConfig;
