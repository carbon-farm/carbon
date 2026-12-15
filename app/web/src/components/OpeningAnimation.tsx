import { useEffect, useState } from 'react';
import { strings } from '../i18n/strings';

const SEEN_KEY = 'agriai.introSeen';
const DURATION_MS = 6200;
const RAYS = Array.from({ length: 24 }, (_, i) => i * 15);

function alreadySeen(): boolean {
  try {
    // "?intro=1" on any address plays it again (for testers and demos)
    if (new URLSearchParams(window.location.search).get('intro') === '1') return false;
    return localStorage.getItem(SEEN_KEY) === '1' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return true;
  }
}

// The opening: Sri Matre Namaha with a Ganapathi painting in the middle, a bright sun and moon
// on the white left half, a sun with rays and planets on the black right half; the halves then
// slide apart to show the app. Drawn in code (no video), shown once per device, with Skip.
export function OpeningAnimation() {
  const [show, setShow] = useState(() => !alreadySeen());

  function close() {
    try {
      localStorage.setItem(SEEN_KEY, '1');
    } catch {
      // storage blocked — it may show again next time, which is harmless
    }
    setShow(false);
  }

  useEffect(() => {
    if (!show) return;
    const t = window.setTimeout(close, DURATION_MS);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show]);

  if (!show) return null;
  return (
    <div className="intro" role="dialog" aria-label="Sri Matre Namaha">
      <div className="intro-half intro-left">
        <div className="intro-sun-l" />
        <div className="intro-moon" />
      </div>
      <div className="intro-half intro-right">
        <div className="intro-sys">
          <svg viewBox="-100 -100 200 200" aria-hidden="true">
            <defs>
              <radialGradient id="introSunFill">
                <stop offset="0" stopColor="#FFF3C4" />
                <stop offset=".6" stopColor="#F2B84B" />
                <stop offset="1" stopColor="#D98A1F" />
              </radialGradient>
            </defs>
            {[30, 44, 60, 78, 96].map((r) => (
              <circle key={r} className="intro-ring" r={r} />
            ))}
            <g className="intro-rays">
              {RAYS.map((a, i) => (
                <line key={a} x1="0" y1="-62" x2="0" y2={i % 2 === 0 ? -96 : -82} transform={`rotate(${a})`} />
              ))}
            </g>
            <circle r="20" fill="url(#introSunFill)" />
            {[
              [30, 9, '#B9B9B9', 2.6],
              [44, 15, '#E6C98B', 3.6],
              [60, 22, '#4F8FD8', 4],
              [78, 32, '#C9603A', 3.2],
              [96, 48, '#D9B27A', 6],
            ].map(([cx, dur, fill, r]) => (
              <g key={String(cx)} className="intro-orbit" style={{ animationDuration: `${dur}s` }}>
                <circle cx={cx as number} r={r as number} fill={fill as string} />
              </g>
            ))}
          </svg>
        </div>
      </div>
      <div className="intro-centre">
        <div className="intro-medal">
          <img src="/ganapathi.jpg" alt="Ganapathi" />
        </div>
        <div className="intro-te">శ్రీ మాత్రే నమః</div>
        <div className="intro-en">Sri Matre Namaha</div>
      </div>
      <button type="button" className="intro-skip" onClick={close}>
        {strings.introSkip.en} / {strings.introSkip.te}
      </button>
    </div>
  );
}
