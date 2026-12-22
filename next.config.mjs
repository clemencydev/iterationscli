/** @type {import('next').NextConfig} */
const nextConfig = {
  // One copy on the server: two would not recognise each other's documents.
  serverExternalPackages: ["yjs"],
  allowedDevOrigins: [ "prospera" ]
}

export default nextConfig
