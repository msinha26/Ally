import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ally - your friend in a new city",
  description:
    "An AI companion that helps a newcomer settle in, build a routine and feel they belong within their first 90 days.",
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
          /* DM Sans and Tinos join for the LANDING PAGE only (2026-12-21):
             its editorial serif headlines and the geometric sans the PM's
             reference uses. Every signed-in screen keeps Plus Jakarta
             Sans and Inter - the .lp- classes in globals.css are the only
             place the two new families are read. */
          href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500;700;800&family=Inter:wght@400;500&family=DM+Sans:wght@400;500;700&family=Arimo:wght@400;700&family=Tinos:wght@400&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
