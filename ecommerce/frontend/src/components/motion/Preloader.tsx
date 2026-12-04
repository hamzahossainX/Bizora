'use client';

import * as React from 'react';
import { gsap, SplitText, useGSAP } from '@/lib/motion/gsap';
import { usePrefersReducedMotion } from '@/lib/motion/use-reduced-motion';
import { gsapEase } from '@/lib/motion/tokens';

function subscribe() {
  return () => {};
}

export function Preloader() {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [count, setCount] = React.useState(0);
  const [active, setActive] = React.useState(true);
  const reduced = usePrefersReducedMotion();

  const isClient = React.useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );

  const alreadyShown = React.useSyncExternalStore(
    subscribe,
    () => {
      try {
        return sessionStorage.getItem('aurelo_intro_shown') === 'true';
      } catch {
        return true;
      }
    },
    () => true,
  );

  const shouldPlay = isClient && !alreadyShown && !reduced && active;

  useGSAP(
    () => {
      if (!shouldPlay || !containerRef.current) return;

      const countObj = { val: 0 };
      const tl = gsap.timeline({
        onComplete: () => {
          try {
            sessionStorage.setItem('aurelo_intro_shown', 'true');
          } catch {
            // Storage quota / sandbox
          }
          setActive(false);
        },
      });

      // Split wordmark
      let split: { revert?: () => void; lines?: Element[] } | null = null;
      try {
        if (typeof SplitText !== 'undefined' && SplitText?.create) {
          split = SplitText.create('[data-preloader-title]', {
            type: 'lines',
            mask: 'lines',
            linesClass: 'overflow-hidden',
          });
        }
      } catch {
        // Fallback for non-browser or test environments
      }

      // 1. Entrance of wordmark
      if (split?.lines && split.lines.length > 0) {
        tl.fromTo(
          split.lines,
          { yPercent: 100, opacity: 0 },
          {
            yPercent: 0,
            opacity: 1,
            duration: 0.6,
            ease: gsapEase.out,
          },
          0,
        );
      }

      // 2. Counter animation from 0 to 100
      tl.to(
        countObj,
        {
          val: 100,
          duration: 1.1,
          ease: 'power2.inOut',
          onUpdate: () => {
            setCount(Math.round(countObj.val));
          },
        },
        0.1,
      );

      // 3. Subtle tagline fade
      tl.fromTo(
        '[data-preloader-sub]',
        { opacity: 0, y: 8 },
        { opacity: 1, y: 0, duration: 0.4, ease: gsapEase.out },
        0.4,
      );

      // 4. Cinematic curtain lift
      tl.to(containerRef.current, {
        yPercent: -100,
        duration: 0.7,
        ease: 'expo.inOut',
        delay: 0.1,
      });

      return () => {
        tl.kill();
        if (split?.revert) split.revert();
      };
    },
    { scope: containerRef, dependencies: [shouldPlay] },
  );

  if (!shouldPlay) return null;

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-50 flex flex-col justify-between bg-bg p-8 sm:p-12 text-fg select-none"
      aria-hidden="true"
    >
      <div className="flex items-center justify-between text-xs font-mono uppercase tracking-widest text-fg-muted">
        <span>Karughor Studio</span>
        <span>Est. 2026</span>
      </div>

      <div className="my-auto text-center space-y-4">
        <h1
          data-preloader-title
          className="font-display text-display-xl tracking-tight text-fg font-medium"
        >
          Karughor
        </h1>
        <p data-preloader-sub className="text-body text-fg-muted max-w-sm mx-auto">
          Handcrafted objects from Bengal for mindful living.
        </p>
      </div>

      <div className="flex items-end justify-between">
        <span className="text-xs font-mono text-fg-muted uppercase">Curating sanctuary</span>
        <div className="font-mono text-display-md text-fg tabular-nums font-light">
          {String(count).padStart(2, '0')}%
        </div>
      </div>
    </div>
  );
}

export default Preloader;
