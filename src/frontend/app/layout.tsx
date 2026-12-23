import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ally - your friend in a new city",
  description:
    "An AI companion that helps a newcomer settle in, build a routine and feel they belong within their first 90 days.",
  icons: {
    icon: [
      { url: "/favicon-16.png", sizes: "16x16", type: "image/png" },
      { url: "/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-64.png", sizes: "64x64", type: "image/png" },
    ],
  },
};

/* One responsive web app for phone, tablet and laptop, with nothing to install
   (PRD 9.1). The viewport is scalable on purpose: pinch-zoom is an
   accessibility requirement, not a nuisance. */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  themeColor: "#ffffff",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          /* TWO FAMILIES, EVERY SCREEN (PM 2026-12-21: "ensure that the
             font style is consistent across all the screens" - the Home
             look). Arimo for what is read, Tinos for every heading, both
             named once in globals.css as --font-body and --font-head.
             Plus Jakarta Sans stays loaded for ONE thing: the "ally"
             wordmark in components/Logo.tsx, which is a brand mark rather
             than text. Inter and DM Sans are gone. */
          href="https://fonts.googleapis.com/css2?family=Arimo:wght@400;500;600;700&family=Tinos:wght@400;700&family=Plus+Jakarta+Sans:wght@800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
