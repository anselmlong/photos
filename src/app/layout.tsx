import "@/styles/globals.css";

import { type Metadata } from "next";
import { Playfair_Display, Source_Sans_3 } from "next/font/google";
import { pastHeroScript } from "./_components/past-hero";

const shareImage = {
  url: "/clips/legacy-cropped-poster.jpg",
  width: 1280,
  height: 720,
  alt: "Anselm Long — Photography",
};

export const metadata: Metadata = {
  metadataBase: new URL("https://photos.anselmlong.com"),
  title: "Anselm Long — Photography",
  description: "Portraits, weddings, events, and motion work by Anselm Long",
  icons: [{ rel: "icon", url: "/favicon.ico" }],
  openGraph: {
    title: "Anselm Long — Photography",
    description: "Capturing authentic moments with warmth and artistry",
    type: "website",
    url: "/",
    siteName: "Anselm Long — Photography",
    images: [shareImage],
  },
  twitter: {
    card: "summary_large_image",
    title: "Anselm Long — Photography",
    description: "Capturing authentic moments with warmth and artistry",
    images: [shareImage.url],
  },
};

// Headings only ever use the regular weight; the italic is the hero's "Long", the About
// line's turn to the camera and the featured note on /feedback, which the browser would
// otherwise fake by slanting the roman.
const playfair = Playfair_Display({
  subsets: ["latin"],
  variable: "--font-playfair",
  display: "swap",
  weight: ["400"],
  style: ["normal", "italic"],
});

const sourceSans = Source_Sans_3({
  subsets: ["latin"],
  variable: "--font-source-sans",
  display: "swap",
  weight: ["300", "400", "500"],
});

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`dark ${playfair.variable} ${sourceSans.variable}`}>
      <body className="bg-background text-foreground min-h-screen">
        {/* First in the body, so it is listening before the browser restores a reload's scroll position. */}
        <script dangerouslySetInnerHTML={{ __html: pastHeroScript }} />
        {children}
        <div className="px-4 pt-8 pb-6 text-center">
          <a
            href="https://anselmlong.com?from=photos"
            className="text-[0.8rem] tracking-[0.02em] text-foreground-muted transition-colors hover:text-foreground"
          >
            &larr; part of anselmlong.com
          </a>
          <span className="mx-2 text-[0.8rem] text-foreground-muted opacity-50" aria-hidden="true">
            &middot;
          </span>
          <a
            href="https://ko-fi.com/anselmlong"
            target="_blank"
            rel="noopener"
            className="text-[0.8rem] tracking-[0.02em] text-foreground-muted transition-colors hover:text-foreground"
          >
            &#9749; support me on ko-fi
          </a>
        </div>
      </body>
    </html>
  );
}
