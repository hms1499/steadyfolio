import type { Metadata } from "next";
import { IBM_Plex_Mono, Pixelify_Sans, Schibsted_Grotesk } from "next/font/google";
import "./globals.css";
import PageTransition from "./_components/page-transition";

const plex = IBM_Plex_Mono({ variable: "--font-plex", subsets: ["latin"], weight: ["400", "500", "600"] });
const pixel = Pixelify_Sans({ variable: "--font-pixel", subsets: ["latin"], weight: ["500", "700"] });
const sans = Schibsted_Grotesk({ variable: "--font-sans", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Steadyfolio",
  description: "An agent that keeps your USDT, gold (XAUt0), BTC and ETH mix on target inside your own passkey wallet on Celo. No returns are promised.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning: the script below sets data-theme before React hydrates.
    <html lang="en" className={`${plex.variable} ${pixel.variable} ${sans.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: `try{var t=localStorage.getItem("theme");if(t==="dark"||t==="light")document.documentElement.dataset.theme=t}catch(e){}` }} />
      </head>
      <body><PageTransition>{children}</PageTransition></body>
    </html>
  );
}
