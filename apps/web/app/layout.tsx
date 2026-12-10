import type { Metadata } from "next";
import { Inter, JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { Providers } from "@/components/Providers";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-jakarta",
});
const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const jetbrains = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains" });

export const metadata: Metadata = {
  title: "ConsequenceOS — Simulate Decisions. Visualize Consequences. Act Smarter.",
  description:
    "Intelligent Decision Simulation and 3D Digital Twin Platform. Model cascading enterprise consequences before changes go live.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${plusJakarta.variable} ${inter.variable} ${jetbrains.variable} dark`}
    >
      <body className="min-h-screen bg-[#12121A] text-[15px] text-slate-100 font-sans antialiased selection:bg-violet-500/30 selection:text-violet-100">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
