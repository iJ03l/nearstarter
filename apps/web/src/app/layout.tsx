import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "nearstarter — AI Judge FYP for NEAR Hackathon Projects",
  description:
    "Scroll all 2,465 NEAR Hackathon projects from loops.house in a TikTok-style AI Judge FYP. Watch X demo videos, inspect cached Loops.house rubric scores, rate whether the AI Judge got it right, debate in comments, and explore who's Leading.",
  referrer: "no-referrer",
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
