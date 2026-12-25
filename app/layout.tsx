import type { Metadata } from "next";
import { Alegreya, Alegreya_Sans } from "next/font/google";
import { Nav } from "@/components/Nav";
import "./globals.css";

// Charts letter water in italics and land upright; headings here do the same
const display = Alegreya({
  variable: "--font-display",
  subsets: ["latin"],
  style: ["normal", "italic"],
});

const sans = Alegreya_Sans({
  variable: "--font-sans",
  subsets: ["latin"],
  weight: ["400", "500", "700"],
});

export const metadata: Metadata = {
  title: "Blunder Guard: chess trainer",
  description:
    "A chess trainer that warns you where players at your level go wrong, before you move.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${display.variable} ${sans.variable} h-full`}
    >
      <body className="min-h-full flex flex-col font-[family-name:var(--font-sans)] antialiased">
        <Nav />
        <main className="flex flex-1 flex-col">{children}</main>
      </body>
    </html>
  );
}
