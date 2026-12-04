import type { Metadata } from "next";
import { Suspense } from "react";
import { Karla } from "next/font/google";
import localFont from "next/font/local";
import "./globals.css";
import Header from "./components/Header";
import UploadManagerProvider from "./components/UploadManagerProvider";
import InstallPrompt from "./components/InstallPrompt";
import VisitTracker from "./components/VisitTracker";
import AnalyticsTracker from "./components/AnalyticsTracker";
import ConsoleEasterEgg from "./components/ConsoleEasterEgg";
import ServiceWorkerRegistrar from "./components/ServiceWorkerRegistrar";
import { Toaster } from "sonner";
import { GoogleAnalytics } from '@next/third-parties/google';
import { Analytics } from '@vercel/analytics/next';
import { SpeedInsights } from '@vercel/speed-insights/next';

const karla = Karla({
  subsets: ["latin"],
  variable: "--font-karla",
});

const sweetSans = localFont({
  src: [
    {
      path: "../public/fonts/SweetSansPro/fonnts.com-SweetSansProLight.otf",
      weight: "300",
      style: "normal",
    },
    {
      path: "../public/fonts/SweetSansPro/fonnts.com-SweetSansProRegular.otf",
      weight: "400",
      style: "normal",
    },
    {
      path: "../public/fonts/SweetSansPro/fonnts.com-SweetSansProMedium.otf",
      weight: "500",
      style: "normal",
    },
    {
      path: "../public/fonts/SweetSansPro/fonnts.com-SweetSansProBold.otf",
      weight: "700",
      style: "normal",
    },
  ],
  variable: "--font-sweet-sans",
});

const moontime = localFont({
  src: "../public/fonts/Moontime/MoonTime-Regular.otf",
  variable: "--font-moontime",
  weight: "400",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://www.aryachrista.wedding"),
  title: "The Wedding of Arya & Christa",
  description: "December 12, 2026 at The Cape, a Thompson Hotel, by Hyatt",
  openGraph: {
    title: "The Wedding of Arya & Christa",
    description: "December 12, 2026 at The Cape, a Thompson Hotel, by Hyatt",
    images: [
      {
        url: "/sketch.png",
        width: 1200,
        height: 630,
        alt: "The Cape Hotel Sketch",
      },
    ],
  },
  robots: {
    index: false,
    follow: false,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${karla.variable} ${sweetSans.variable} ${moontime.variable} font-sans flex flex-col min-h-screen bg-zinc-50 text-black`}
      >
        <VisitTracker />
        {/* useSearchParams needs a Suspense boundary so pages can still prerender */}
        <Suspense fallback={null}>
          <AnalyticsTracker />
        </Suspense>
        <ConsoleEasterEgg />
        <ServiceWorkerRegistrar />
        <UploadManagerProvider>
          <Header />
          <main className="flex-grow flex flex-col items-center w-full">
            {children}
          </main>
        </UploadManagerProvider>
        <Toaster
          position="bottom-center"
          closeButton
          toastOptions={{
            className: "font-karla",
          }}
        />
        {/* <InstallPrompt /> */}
        <GoogleAnalytics gaId="G-84D8ZG5MB3" />
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
