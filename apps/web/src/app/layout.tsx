import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://nearstarter.online"),
  title: "nearstarter — Was the AI Judge Right or Wrong?",
  description:
    "Watch 2,465 NEAR Hackathon demos like TikTok. Check each project's Loops.house AI Judge score and vote on whether the AI got it Right or Wrong.",
  referrer: "no-referrer",
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  openGraph: {
    type: "website",
    url: "https://nearstarter.online",
    siteName: "nearstarter",
    title: "nearstarter — Judge the AI Judge: Right or Wrong?",
    description:
      "Scroll 2,465 NEAR Hackathon demos like TikTok — inspect the AI Judge score, watch playable 𝕏 demos, and vote on whether the AI got it Right or Wrong.",
    images: [
      {
        url: "/og-card.png",
        width: 1200,
        height: 630,
        alt: "nearstarter — Scroll 2,465 NEAR Hackathon demos and vote if the AI Judge is Right or Wrong",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "nearstarter — Judge the AI Judge: Right or Wrong?",
    description:
      "Watch playable 𝕏 demos for 2,465 NEAR Hackathon ships and vote on whether the AI Judge got each project Right or Wrong.",
    images: ["/og-card.png"],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#0E171D",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark">
      <head>
        <meta name="referrer" content="no-referrer" />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="icon" href="/favicon.ico" sizes="any" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Fredoka:wght@600;700&family=JetBrains+Mono:wght@500;700&family=Nunito:wght@600;700;800;900&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="bg-[#0E171D] text-[#F3F8FA] antialiased selection:bg-[#58CC02] selection:text-[#0B1C04]">
        {children}
      </body>
    </html>
  );
}
