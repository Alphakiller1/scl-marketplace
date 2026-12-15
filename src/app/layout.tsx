import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

import { MetaPixel } from "@/components/providers/meta-pixel";
import { SiteVisitTracker } from "@/components/providers/site-visit-tracker";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { Toaster } from "@/components/ui/sonner";
import { appUrl } from "@/lib/app-url";
import { SCL_BRAND_NAME, SCL_TITLE } from "@/lib/brand";

/**
 * The three families are served from this repo, not fetched from Google.
 *
 * `next/font/google` resolves each family over the network at BUILD time, and
 * on 2026-12-15 that fetch failed three times in six builds — twice on a Vercel
 * preview, once on CI for main — each with the loader's
 * `Cannot read properties of null (reading '1')` on a response it could not
 * parse. Every one of them was a correct commit, and every one needed a human
 * to press re-run. A build that depends on a third party answering is a build
 * that fails for reasons the change never touched.
 *
 * Same families, same weights, same latin subset, same CSS variable names — the
 * woff2 files are Fontsource's packaging of the upstream fonts (SIL Open Font
 * License 1.1; the licences sit beside them in `fonts/`). Only two things
 * change: the bytes now ship with the app, and the build no longer asks anyone
 * for them.
 *
 * Weights are declared one file each because Barlow and Barlow Condensed have
 * no variable release; add a weight here only with the matching file.
 */
const barlow = localFont({
  variable: "--font-barlow",
  display: "swap",
  src: [
    {
      path: "./fonts/barlow-latin-400-normal.woff2",
      weight: "400",
      style: "normal",
    },
    {
      path: "./fonts/barlow-latin-500-normal.woff2",
      weight: "500",
      style: "normal",
    },
    {
      path: "./fonts/barlow-latin-600-normal.woff2",
      weight: "600",
      style: "normal",
    },
    {
      path: "./fonts/barlow-latin-700-normal.woff2",
      weight: "700",
      style: "normal",
    },
  ],
});

const barlowCondensed = localFont({
  variable: "--font-barlow-condensed",
  display: "swap",
  src: [
    {
      path: "./fonts/barlow-condensed-latin-600-normal.woff2",
      weight: "600",
      style: "normal",
    },
    {
      path: "./fonts/barlow-condensed-latin-700-normal.woff2",
      weight: "700",
      style: "normal",
    },
  ],
});

/** Ledger numerics — distinct from Barlow UI/display; strong tabular figures. */
const interData = localFont({
  variable: "--font-inter-data",
  display: "swap",
  src: [
    {
      path: "./fonts/inter-latin-500-normal.woff2",
      weight: "500",
      style: "normal",
    },
    {
      path: "./fonts/inter-latin-600-normal.woff2",
      weight: "600",
      style: "normal",
    },
    {
      path: "./fonts/inter-latin-700-normal.woff2",
      weight: "700",
      style: "normal",
    },
  ],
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
