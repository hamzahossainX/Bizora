import type { Metadata } from 'next';
import { fraunces, instrumentSans, jetbrainsMono } from './fonts';
import { Providers } from '@/components/providers/Providers';
import { serverApi } from '@/lib/api/server';
import './globals.css';

export async function generateMetadata(): Promise<Metadata> {
  const store = await serverApi.store.get();
  const defaultTitle = `${store.name} — ${store.tagline}`;
  return {
    title: {
      default: defaultTitle,
      template: `%s — ${store.name}`,
    },
    description: store.tagline,
    metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'),
    openGraph: {
      type: 'website',
      siteName: store.name,
      title: defaultTitle,
      description: store.tagline,
      images: [
        {
          url: '/mock/editorial/hero.jpg',
          width: 2400,
          height: 1600,
          alt: store.tagline,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
    },
  };
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${fraunces.variable} ${instrumentSans.variable} ${jetbrainsMono.variable}`}
    >
      <body className="min-h-dvh bg-bg text-fg font-sans antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
