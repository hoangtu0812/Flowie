import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { Toaster } from '@/components/ui/sonner';
import '@fontsource-variable/geist/index.css';
import '@fontsource-variable/geist-mono/index.css';
import '@fontsource-variable/ibm-plex-sans/index.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/600.css';
import './globals.css';
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import '@astryxdesign/theme-neutral/theme.css';
import { withBasePath } from '@/lib/base-path';

// The fonts come from npm packages, so a build needs nothing from Google. Only the Latin letters of Geist go through
// next/font, which preloads them; the package's own CSS brings the other scripts, Vietnamese included, and the browser
// fetches a file of it only when the page has its letters. The "... Fallback" faces and IBM Plex are in globals.css.
// VI: Font lấy từ gói npm nên lúc build không cần gì từ Google. Chỉ chữ Latin của Geist đi qua next/font để được
// VI: preload; CSS của gói mang các bộ chữ khác, kể cả tiếng Việt, và trình duyệt chỉ tải file nào trang có chữ của nó.
// VI: Các font "... Fallback" và IBM Plex nằm trong globals.css.
const geistSans = localFont({
   src: '../node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2',
   weight: '100 900',
   declarations: [
      {
         prop: 'unicode-range',
         value: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
      },
   ],
   variable: '--font-geist-sans',
   fallback: ["'Geist Variable'", "'Geist Fallback'"],
   adjustFontFallback: false,
});

const geistMono = localFont({
   src: '../node_modules/@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2',
   weight: '100 900',
   declarations: [
      {
         prop: 'unicode-range',
         value: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
      },
   ],
   variable: '--font-geist-mono',
   fallback: ["'Geist Mono Variable'", "'Geist Mono Fallback'"],
   adjustFontFallback: false,
});

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export const metadata: Metadata = {
   // No title here: DocumentTitle renders it. VI: Không đặt title ở đây: DocumentTitle lo việc đó.
   description:
      'Open-source project management and team collaboration platform for work of every kind.',
   icons: {
      icon: withBasePath('/flowie-icon.svg'),
      shortcut: withBasePath('/flowie-icon.svg'),
      apple: withBasePath('/flowie-icon.svg'),
   },
   openGraph: {
      type: 'website',
      title: 'Flowie',
      locale: 'en_US',
      url: siteUrl,
      siteName: 'Flowie',
      images: [
         {
            url: `${siteUrl}/banner.png`,
            width: 2560,
            height: 1440,
            alt: 'Flowie',
         },
      ],
   },
   twitter: {
      card: 'summary_large_image',
      images: [
         {
            url: `${siteUrl}/banner.png`,
            width: 2560,
            height: 1440,
            alt: 'Flowie',
         },
      ],
   },
   keywords: ['flowie', 'project management', 'team collaboration', 'fastapi', 'next.js'],
};

import { UiPreferencesApplier } from '@/components/layout/ui-preferences-applier';
import { ClientErrorObserver } from '@/features/shared/error-reporting';
import { RouteProgress } from '@/components/layout/route-progress';
import { DocumentTitle } from '@/features/shared/document-title';
import { ThemeProvider } from '@/components/layout/theme-provider';
import { NuqsAdapter } from 'nuqs/adapters/next/app';

export default function RootLayout({
   children,
}: Readonly<{
   children: React.ReactNode;
}>) {
   return (
      <html lang="en" suppressHydrationWarning>
         <body
            className={`${geistSans.variable} ${geistMono.variable} antialiased bg-background`}
            suppressHydrationWarning
         >
            <NuqsAdapter>
               <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
                  <UiPreferencesApplier />
                  <ClientErrorObserver />
                  <RouteProgress />
                  <DocumentTitle />
                  {children}
                  <Toaster />
               </ThemeProvider>
            </NuqsAdapter>
         </body>
      </html>
   );
}
