import type { MetadataRoute } from "next";

/** Web app manifest: name, colours and home-screen icons (files in public/brand/). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "PreWear",
    short_name: "PreWear",
    description: "Your customers PreWear it. You only make what sells.",
    start_url: "/",
    display: "standalone",
    theme_color: "#803B43",
    background_color: "#F5F0E8",
    icons: [
      { src: "/brand/prewear-icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/brand/prewear-icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
