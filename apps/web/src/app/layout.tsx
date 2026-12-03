import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://nearstarter.online"),
  title: "nearstarter — Proof-of-Ship Crypto Social · Watch Builders Ship & Back Early",
  description:
    "The TikTok-native social feed for crypto builders and early scouts. Watch real 𝕏 build demos, challenge AI scores, back projects in 1 tap, and launch tokens on NEAR.",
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
    title: "nearstarter — Watch Builders Ship. Back Them Early.",
    description:
      "Scroll real crypto demos from 𝕏 like TikTok, rate & challenge AI scores, back builders with 1 tap, and launch tokens directly on NEAR.",
    images: [
      {
        url: "/og-card.png",
        width: 1200,
        height: 630,
        alt: "nearstarter — Proof-of-Ship Crypto Social on NEAR",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "nearstarter — Watch Builders Ship. Back Them Early.",
    description:
      "The TikTok-native crypto social feed: watch real build demos, earn Early Scout clout, and back or launch builder tokens directly on NEAR.",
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
