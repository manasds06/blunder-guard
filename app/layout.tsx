import type { Metadata } from "next";
import { Instrument_Sans } from "next/font/google";
import { Nav } from "@/components/Nav";
import "./globals.css";

const sans = Instrument_Sans({ variable: "--font-sans", subsets: ["latin"] });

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
      className={`${sans.variable} h-full`}
    >
      <body className="min-h-full flex flex-col font-[family-name:var(--font-sans)] antialiased">
        <Nav />
        <main className="flex flex-1 flex-col">{children}</main>
      </body>
    </html>
  );
}
