import type { Metadata } from "next";
import { Barlow, Barlow_Condensed, Inter } from "next/font/google";
import "./globals.css";

import { MetaPixel } from "@/components/providers/meta-pixel";
import { SiteVisitTracker } from "@/components/providers/site-visit-tracker";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { Toaster } from "@/components/ui/sonner";
import { appUrl } from "@/lib/app-url";
import { SCL_BRAND_NAME, SCL_TITLE } from "@/lib/brand";

const barlow = Barlow({
  variable: "--font-barlow",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const barlowCondensed = Barlow_Condensed({
  variable: "--font-barlow-condensed",
  subsets: ["latin"],
  weight: ["600", "700"],
});

/** Ledger numerics — distinct from Barlow UI/display; strong tabular figures. */
const interData = Inter({
  variable: "--font-inter-data",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
});

const SCL_DESCRIPTION =
  "Inspect verified sports capper records, public picks, and transparent leaderboard history. SCL tracks inspectable records — it does not process payments or guarantee outcomes.";

/**
 * The default share card for the whole site.
 *
 * Declared at the root so EVERY route inherits it. Only the home page, a capper
 * profile and an honor set their own; until now every other page — the
 * leaderboard, packages, picks, a storefront — shared with no image at all, and
 * the home page pointed at a seed capper that does not exist in production, so
 * the main URL unfurled as "Capper not found".
 *
 * `metadataBase` above is what turns this relative path into the absolute URL
 * that iMessage and Slack require.
 */
/**
 * The owner's share artwork, served as a static file.
 *
 * It was a generated `next/og` card; the owner supplied the real brand artwork,
 * so the card is the artwork now. A file under `public/` is CDN-served, costs
 * no function invocation per unfurl, and cannot fail to render.
 */
const SCL_SHARE_CARD = "/assets/scl/share-card.png";

export const metadata: Metadata = {
  metadataBase: new URL(appUrl()),
  title: {
    default: SCL_TITLE,
    template: "%s · SCL",
  },
  description: SCL_DESCRIPTION,
  openGraph: {
    type: "website",
    siteName: "SCL",
    title: SCL_TITLE,
    description: SCL_DESCRIPTION,
    images: [
      {
        url: SCL_SHARE_CARD,
        width: 1200,
        height: 630,
        alt: `${SCL_BRAND_NAME} — Follow the Leaderboard, Win More Bets`,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: SCL_TITLE,
    description: SCL_DESCRIPTION,
    images: [SCL_SHARE_CARD],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${barlow.variable} ${barlowCondensed.variable} ${interData.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <MetaPixel />
        <SiteVisitTracker enabled={process.env.VERCEL_ENV !== "preview"} />
        <ThemeProvider
          attribute="class"
          defaultTheme="dark"
          enableSystem={false}
          disableTransitionOnChange
        >
          {children}
          <Toaster richColors position="top-center" />
        </ThemeProvider>
      </body>
    </html>
  );
}
