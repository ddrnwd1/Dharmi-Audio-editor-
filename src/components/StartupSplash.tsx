import React, { useEffect, useState } from 'react';
import brandLogoMark from '../assets/brand-logo-mark.png';

interface StartupSplashProps {
  onComplete: () => void;
}

const EQ_BAR_HEIGHTS = [0.42, 0.74, 1.0, 0.62, 0.88, 0.52];

export const StartupSplash: React.FC<StartupSplashProps> = ({ onComplete }) => {
  const [fadingOut, setFadingOut] = useState(false);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const holdMs = prefersReduced ? 450 : 1250;
    const fadeMs = prefersReduced ? 150 : 350;

    const fadeTimer = window.setTimeout(() => setFadingOut(true), holdMs);
    const doneTimer = window.setTimeout(onComplete, holdMs + fadeMs);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        setFadingOut(true);
        window.setTimeout(onComplete, 180);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(doneTimer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onComplete]);

  return (
    <div
      data-testid="startup-splash"
      role="status"
      aria-label="Starting Dharmi Audio Editor"
      onClick={() => {
        setFadingOut(true);
        window.setTimeout(onComplete, 180);
      }}
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#0F1013] select-none transition-opacity duration-300 ease-out ${
        fadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100 cursor-pointer'
      }`}
    >
      {/* Subtle warm gold radial ambient studio glow */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(229, 169, 60, 0.14) 0%, rgba(20, 21, 24, 0) 58%)',
        }}
      />

      <div className="relative flex flex-col items-center">
        {/* Expanding acoustic wave ring behind logo */}
        <div className="relative flex items-center justify-center">
          <span
            aria-hidden="true"
            className="dharmi-splash-ring absolute w-32 h-32 sm:w-36 sm:h-36 rounded-full border border-[#E5A93C]/35"
          />
          <span
            aria-hidden="true"
            className="dharmi-splash-ring-delayed absolute w-32 h-32 sm:w-36 sm:h-36 rounded-full border border-[#E5A93C]/20"
          />

          <div className="dharmi-splash-emblem relative flex items-center justify-center w-24 h-24 sm:w-28 sm:h-28 rounded-2xl bg-[#16181D] border border-[#E5A93C]/30 shadow-2xl p-3">
            <img
              src={brandLogoMark}
              alt="Dharmi Audio Editor logo"
              className="w-full h-full object-contain"
            />
          </div>
        </div>

        {/* Brand wordmark lockup */}
        <div className="dharmi-splash-text mt-6 flex flex-col items-center text-center">
          <span className="text-2xl sm:text-3xl font-extrabold tracking-[0.22em] text-[#F4F5F7]">
            DHARMI
          </span>
          <span className="mt-1 text-xs sm:text-sm font-semibold tracking-[0.38em] text-[#E5A93C]">
            AUDIO EDITOR
          </span>
        </div>

        {/* Animated equalizer bars */}
        <div
          aria-hidden="true"
          className="mt-5 flex items-end justify-center gap-1.5 h-5"
        >
          {EQ_BAR_HEIGHTS.map((peak, index) => (
            <span
              key={index}
              className="dharmi-eq-bar w-1 rounded-full bg-[#E5A93C]"
              style={{
                height: `${Math.round(peak * 20)}px`,
                animationDelay: `${index * 90}ms`,
              }}
            />
          ))}
        </div>

        {/* Progress shimmer underline */}
        <div
          aria-hidden="true"
          className="mt-5 w-44 h-0.5 rounded-full bg-[#24272F] overflow-hidden"
        >
          <div className="dharmi-progress-sweep h-full w-full bg-[#E5A93C] origin-left" />
        </div>
      </div>
    </div>
  );
};
