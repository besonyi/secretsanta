import type { MetadataRoute } from "next";

/** Installable app: home-screen icon, no browser chrome. Colours are the app's paper and pine. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "SantaCircle",
    short_name: "SantaCircle",
    description: "A private Secret Santa for a group of friends.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#f5f7f3",
    theme_color: "#1f4439",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
