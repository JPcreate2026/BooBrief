import type { GhostState } from '../types';

function Eyes({ state }: { state: GhostState }) {
  if (state === 'error') {
    return (
      <g stroke="#2a1745" strokeWidth="5" strokeLinecap="round">
        <path d="M71 86 L89 104 M89 86 L71 104" />
        <path d="M111 86 L129 104 M129 86 L111 104" />
      </g>
    );
  }
  if (state === 'completed') {
    return (
      <g stroke="#2a1745" strokeWidth="5.5" strokeLinecap="round" fill="none">
        <path d="M70 100 Q80 82 90 100" />
        <path d="M110 100 Q120 82 130 100" />
      </g>
    );
  }
  const big = state === 'listening';
  const ry = big ? 14 : 11.5;
  return (
    <g className={state === 'processing' ? 'eyes-look' : undefined}>
      {[80, 120].map((cx) => (
        <g key={cx} className="eye">
          <ellipse cx={cx} cy="94" rx={big ? 11 : 9.5} ry={ry} fill="#2a1745" />
          <circle cx={cx + 3} cy="89" r="3.6" fill="#fff" />
          <circle cx={cx - 3} cy="99" r="1.8" fill="#fff" opacity=".8" />
        </g>
      ))}
    </g>
  );
}

function Mouth({ state }: { state: GhostState }) {
  const p = { fill: 'none', stroke: '#2a1745', strokeWidth: 4.5, strokeLinecap: 'round' as const };
  switch (state) {
    case 'listening':
      return <ellipse cx="100" cy="124" rx="6" ry="7" fill="#2a1745" />;
    case 'processing':
      return <path d="M90 124 Q95 119 100 124 T110 124" {...p} />;
    case 'completed':
      return <path d="M82 117 Q100 143 118 117 Z" fill="#2a1745" stroke="#2a1745" strokeWidth="3" strokeLinejoin="round" />;
    case 'error':
      return <path d="M88 131 Q100 118 112 131" {...p} />;
    default:
      return <path d="M88 120 Q100 132 112 120" {...p} />;
  }
}

export function Ghost({ state, boo }: { state: GhostState; boo: boolean }) {
  return (
    <svg className={`ghost ghost-${state}${boo ? ' ghost-boo' : ''}`} viewBox="0 0 200 230" aria-label={`Ghost is ${state}`}>
      <defs>
        <radialGradient id="body" cx="40%" cy="30%" r="80%">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset=".65" stopColor="#ece6ff" />
          <stop offset="1" stopColor="#c9bcff" />
        </radialGradient>
        <filter id="glow" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="7" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      <ellipse className="shadow" cx="100" cy="214" rx="46" ry="7" fill="#000" opacity=".28" />

      {state === 'listening' && (
        <g className="waves" fill="none" stroke="#7fe8ff" strokeWidth="3" strokeLinecap="round">
          <circle className="wave w1" cx="100" cy="100" r="78" />
          <circle className="wave w2" cx="100" cy="100" r="78" />
        </g>
      )}

      <g className="float">
        <g className="sway">
          {/* arms */}
          <ellipse className="arm arm-l" cx="40" cy="128" rx="12" ry="8" fill="#e4dcff" transform="rotate(25 40 128)" />
          <ellipse className="arm arm-r" cx="160" cy="128" rx="12" ry="8" fill="#e4dcff" transform="rotate(-25 160 128)" />

          <path
            className="body"
            filter="url(#glow)"
            fill="url(#body)"
            d="M38 108 C38 52 66 22 100 22 C134 22 162 52 162 108 L162 178
               Q146 204 131 178 Q115 204 100 178 Q85 204 69 178 Q54 204 38 178 Z"
          />

          {/* hat-less spooky curl */}
          <path d="M96 24 Q92 10 104 8 Q110 10 106 17" fill="none" stroke="#c9bcff" strokeWidth="5" strokeLinecap="round" />

          <ellipse cx="62" cy="116" rx="9" ry="5.5" fill="#ff9bd2" opacity=".55" />
          <ellipse cx="138" cy="116" rx="9" ry="5.5" fill="#ff9bd2" opacity=".55" />

          <Eyes state={state} />
          <Mouth state={state} />

          {state === 'listening' && (
            <g>
              <path d="M34 92 Q34 40 100 40 Q166 40 166 92" fill="none" stroke="#6a4cff" strokeWidth="7" strokeLinecap="round" />
              <rect x="26" y="82" width="15" height="28" rx="7" fill="#6a4cff" />
              <rect x="159" y="82" width="15" height="28" rx="7" fill="#6a4cff" />
            </g>
          )}
          {state === 'error' && <path className="sweat" d="M150 62 q8 12 0 18 q-8 -6 0 -18z" fill="#7fe8ff" />}
        </g>

        {state === 'processing' && (
          <g className="orbit" fill="#ffd87a">
            <circle cx="100" cy="10" r="4" />
            <circle cx="100" cy="10" r="3" transform="rotate(120 100 110)" />
            <circle cx="100" cy="10" r="3.5" transform="rotate(240 100 110)" />
          </g>
        )}
        {state === 'completed' && (
          <g className="sparkles" fill="#ffd87a">
            <path className="sp s1" d="M24 50 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3z" />
            <path className="sp s2" d="M170 40 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3z" />
            <path className="sp s3" d="M176 140 l2 6 6 2 -6 2 -2 6 -2 -6 -6 -2 6 -2z" />
          </g>
        )}
      </g>
    </svg>
  );
}
