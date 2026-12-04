import type { Metadata } from 'next';
import Link from 'next/link';
import { Sparkles, Heart, ShieldCheck, Leaf, Layers, ArrowRight, CheckCircle2 } from 'lucide-react';
import { Container } from '@/components/ui/Container';

export const metadata: Metadata = {
  title: 'About Karughor — Handcrafted Objects for Mindful Living',
  description:
    'Karughor bridges the rich heritage of Bengal craftsmanship with thoughtful, minimalist modern living. Discover our artisanal journey, ethical commitment, and quality promise.',
};

export default function AboutPage() {
  return (
    <div className="bg-bg text-fg min-h-screen">
      {/* Breadcrumb Header */}
      <div className="border-b border-border bg-surface/60 py-4 backdrop-blur-sm">
        <Container>
          <nav
            aria-label="Breadcrumb"
            className="flex items-center gap-2 text-caption text-fg-muted"
          >
            <Link href="/" className="hover:text-fg transition-colors">
              Home
            </Link>
            <span>/</span>
            <span className="text-fg font-medium">About Karughor</span>
          </nav>
        </Container>
      </div>

      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-border py-16 sm:py-24 bg-gradient-to-b from-surface/40 to-bg">
        <Container className="relative z-10 text-center max-w-3xl mx-auto space-y-6">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-pill bg-accent/10 text-accent text-caption font-semibold tracking-wider uppercase">
            <Sparkles size={14} />
            <span>Our Heritage & Purpose</span>
          </div>

          <h1 className="font-display text-display-lg sm:text-display-xl font-medium tracking-tight text-fg leading-tight">
            Objects for Slow, <br className="hidden sm:inline" />
            <span className="italic font-normal">Mindful Living</span>
          </h1>

          <p className="text-body-lg text-fg-muted leading-relaxed font-sans max-w-2xl mx-auto">
            Karughor was created out of a desire for enduring, tactile simplicity. We curate and
            craft everyday lifestyle essentials designed to age with grace, honoring the human hands
            that shaped them.
          </p>

          <div className="pt-2 flex flex-wrap justify-center gap-4">
            <Link
              href="/shop"
              className="inline-flex items-center gap-2 rounded-xl bg-accent px-6 py-3.5 text-body font-semibold text-accent-fg shadow-card hover:bg-accent/90 transition-all hover:gap-3"
            >
              <span>Explore Collection</span>
              <ArrowRight size={16} />
            </Link>
          </div>
        </Container>
      </section>

      {/* Brand Story Section */}
      <section className="py-16 sm:py-20 border-b border-border">
        <Container>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-6 space-y-6">
              <div className="space-y-3">
                <span className="text-caption font-bold tracking-wider text-accent uppercase">
                  The Karughor Story
                </span>
                <h2 className="font-display text-display-sm sm:text-display-md text-fg font-medium">
                  Bridging Ancient Heritage with Contemporary Spaces
                </h2>
              </div>

              <div className="space-y-4 text-body text-fg-muted leading-relaxed font-sans">
                <p>
                  In a world dominated by mass production and disposable goods, Karughor stands for
                  deliberate stillness. We partner with multi-generational master craftspeople
                  across Bengal—from rural potters working with riverbed terracotta to brass
                  artisans hammering metal with centuries-old precision.
                </p>
                <p>
                  We blend these age-old regional techniques with Scandinavian clarity and Japanese
                  wabi-sabi philosophy: clean architectural silhouettes, understated natural
                  palettes, and purposeful textures that feel grounding in modern homes.
                </p>
                <p>
                  Every piece carries subtle variations—gentle throwing rings on ceramics, natural
                  grain variations on reclaimed teakwood, and the honest touch of the artisan’s
                  hand. No two objects are identical, and that is precisely their beauty.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-4 pt-2">
                <div className="rounded-xl border border-border bg-surface p-4">
                  <span className="block font-display text-title-lg font-bold text-accent">
                    100%
                  </span>
                  <span className="text-caption text-fg-muted font-medium">
                    Authentic artisan made
                  </span>
                </div>
                <div className="rounded-xl border border-border bg-surface p-4">
                  <span className="block font-display text-title-lg font-bold text-accent">
                    Zero
                  </span>
                  <span className="text-caption text-fg-muted font-medium">
                    Toxic coatings or plastic
                  </span>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="rounded-2xl border border-border bg-surface p-8 sm:p-10 shadow-card space-y-6">
                <h3 className="font-display text-title font-semibold text-fg border-b border-border pb-4">
                  Why Customers Love Karughor
                </h3>

                <ul className="space-y-4">
                  <li className="flex items-start gap-3">
                    <CheckCircle2 size={20} className="text-success shrink-0 mt-0.5" />
                    <div>
                      <strong className="text-body font-semibold text-fg block">
                        Cash on Delivery Across All 64 Districts
                      </strong>
                      <span className="text-small text-fg-muted">
                        Inspect and verify your parcel upon arrival before paying. No advance fees
                        required.
                      </span>
                    </div>
                  </li>

                  <li className="flex items-start gap-3">
                    <CheckCircle2 size={20} className="text-success shrink-0 mt-0.5" />
                    <div>
                      <strong className="text-body font-semibold text-fg block">
                        7-Day Hassle-Free Returns
                      </strong>
                      <span className="text-small text-fg-muted">
                        If an item doesn&apos;t seamlessly complement your home, return or exchange
                        it within 7 days.
                      </span>
                    </div>
                  </li>

                  <li className="flex items-start gap-3">
                    <CheckCircle2 size={20} className="text-success shrink-0 mt-0.5" />
                    <div>
                      <strong className="text-body font-semibold text-fg block">
                        Direct Fair-Trade Artisan Support
                      </strong>
                      <span className="text-small text-fg-muted">
                        Your purchase directly ensures fair wages and sustained livelihood for
                        heritage artisan families.
                      </span>
                    </div>
                  </li>

                  <li className="flex items-start gap-3">
                    <CheckCircle2 size={20} className="text-success shrink-0 mt-0.5" />
                    <div>
                      <strong className="text-body font-semibold text-fg block">
                        Eco-Friendly Plastic-Free Unboxing
                      </strong>
                      <span className="text-small text-fg-muted">
                        Packed safely with honeycomb paper, recycled kraft boxes, and natural jute
                        twine.
                      </span>
                    </div>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </Container>
      </section>

      {/* 4 Core Pillars */}
      <section className="py-16 sm:py-24 bg-surface-2/40 border-b border-border">
        <Container className="space-y-12">
          <div className="text-center max-w-2xl mx-auto space-y-3">
            <span className="text-caption font-bold tracking-wider text-accent uppercase">
              Our Core Principles
            </span>
            <h2 className="font-display text-display-sm sm:text-display-md text-fg font-medium">
              Four Pillars of Karughor
            </h2>
            <p className="text-body text-fg-muted">
              Every creation, collaboration, and customer interaction is guided by our four
              fundamental commitments.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {/* Pillar 1 */}
            <div className="rounded-2xl border border-border bg-surface p-6 shadow-card hover:shadow-card-hover transition-all space-y-4">
              <div className="size-12 rounded-xl bg-accent/10 text-accent flex items-center justify-center">
                <Leaf size={24} />
              </div>
              <h3 className="font-display text-title font-semibold text-fg">Natural Materials</h3>
              <p className="text-small text-fg-muted leading-relaxed">
                We craft solely with natural stoneware clay, pure brass, organic unbleached linen,
                and reclaimed timber. Honest textures that age beautifully with use.
              </p>
            </div>

            {/* Pillar 2 */}
            <div className="rounded-2xl border border-border bg-surface p-6 shadow-card hover:shadow-card-hover transition-all space-y-4">
              <div className="size-12 rounded-xl bg-accent/10 text-accent flex items-center justify-center">
                <Layers size={24} />
              </div>
              <h3 className="font-display text-title font-semibold text-fg">
                Artisanal Small Batches
              </h3>
              <p className="text-small text-fg-muted leading-relaxed">
                Rather than conveyor-belt manufacturing, our collections are thrown on manual
                pottery wheels and hand-assembled in small, intentional batches.
              </p>
            </div>

            {/* Pillar 3 */}
            <div className="rounded-2xl border border-border bg-surface p-6 shadow-card hover:shadow-card-hover transition-all space-y-4">
              <div className="size-12 rounded-xl bg-accent/10 text-accent flex items-center justify-center">
                <Heart size={24} />
              </div>
              <h3 className="font-display text-title font-semibold text-fg">
                Fair & Ethical Trade
              </h3>
              <p className="text-small text-fg-muted leading-relaxed">
                We eliminate middlemen and work directly with craft communities, paying above
                fair-market rates to preserve traditional Bengali handicraft legacies.
              </p>
            </div>

            {/* Pillar 4 */}
            <div className="rounded-2xl border border-border bg-surface p-6 shadow-card hover:shadow-card-hover transition-all space-y-4">
              <div className="size-12 rounded-xl bg-accent/10 text-accent flex items-center justify-center">
                <ShieldCheck size={24} />
              </div>
              <h3 className="font-display text-title font-semibold text-fg">Unconditional Trust</h3>
              <p className="text-small text-fg-muted leading-relaxed">
                Your satisfaction is paramount. Full Cash on Delivery, open-box inspection, and
                dedicated customer care ensure complete peace of mind.
              </p>
            </div>
          </div>
        </Container>
      </section>

      {/* Impact Stats */}
      <section className="py-16 sm:py-20 border-b border-border">
        <Container>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-8 text-center">
            <div className="space-y-2">
              <div className="font-display text-display-md sm:text-display-lg font-bold text-accent">
                5,000+
              </div>
              <p className="text-body font-medium text-fg">Homes Transformed</p>
              <p className="text-caption text-fg-muted">Across all divisions of Bangladesh</p>
            </div>

            <div className="space-y-2">
              <div className="font-display text-display-md sm:text-display-lg font-bold text-accent">
                100%
              </div>
              <p className="text-body font-medium text-fg">Handcrafted Quality</p>
              <p className="text-caption text-fg-muted">Curated small-batch artistry</p>
            </div>

            <div className="space-y-2">
              <div className="font-display text-display-md sm:text-display-lg font-bold text-accent">
                64
              </div>
              <p className="text-body font-medium text-fg">Districts Reached</p>
              <p className="text-caption text-fg-muted">Reliable door-to-door delivery</p>
            </div>

            <div className="space-y-2">
              <div className="font-display text-display-md sm:text-display-lg font-bold text-accent">
                0%
              </div>
              <p className="text-body font-medium text-fg">Plastic Packaging</p>
              <p className="text-caption text-fg-muted">100% recyclable & biodegradable</p>
            </div>
          </div>
        </Container>
      </section>

      {/* CTA Bottom Band */}
      <section className="py-20 bg-surface">
        <Container className="text-center max-w-2xl mx-auto space-y-6">
          <h2 className="font-display text-display-sm sm:text-display-md text-fg font-medium">
            Bring Warmth and Intention to Your Everyday
          </h2>
          <p className="text-body text-fg-muted font-sans leading-relaxed">
            Discover our collection of stoneware tableware, living accessories, and handcrafted
            textiles.
          </p>
          <div className="pt-2">
            <Link
              href="/shop"
              className="inline-flex items-center gap-2 rounded-xl bg-accent px-8 py-4 text-body font-semibold text-accent-fg shadow-card hover:bg-accent/90 transition-all hover:gap-3"
            >
              <span>Shop All Products</span>
              <ArrowRight size={16} />
            </Link>
          </div>
        </Container>
      </section>
    </div>
  );
}
