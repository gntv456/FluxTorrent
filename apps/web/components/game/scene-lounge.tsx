/**
 * 大厅卡面补充场景（2026-12-27）：统一「深色调剧场底 + 高光主体」语汇。
 * 补旧注册表缺失的 doudizhu / lottery（此前掉回白底小图标近乎隐形），
 * 并重绘对比偏弱的 bigsmall / fruit 卡面。
 */
type P = { className?: string };

const wrap = (children: React.ReactNode, className?: string) => (
  <svg
    viewBox="0 0 220 110"
    className={className}
    aria-hidden
    preserveAspectRatio="xMidYMid slice"
  >
    {children}
  </svg>
);

export function SceneBigsmallPro({ className }: P) {
  return wrap(
    <>
      <defs>
        <radialGradient id="bspro-bg" cx="50%" cy="42%" r="72%">
          <stop offset="0%" stopColor="#226b52" />
          <stop offset="100%" stopColor="#0b2e23" />
        </radialGradient>
        <linearGradient id="bspro-die" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#ded7c8" />
        </linearGradient>
      </defs>
      <rect width="220" height="110" fill="url(#bspro-bg)" />
      <ellipse
        cx="110"
        cy="62"
        rx="76"
        ry="36"
        fill="none"
        stroke="#e9c46a"
        strokeOpacity="0.38"
        strokeDasharray="4 3"
      />
      {[
        { x: 64, y: 30, r: -12, pips: [1, 4, 6] },
        { x: 96, y: 24, r: 0, pips: [0, 2, 4, 6] },
        { x: 128, y: 30, r: 12, pips: [2, 5] },
      ].map((d, i) => (
        <g key={i} transform={`rotate(${d.r} ${d.x + 16} ${d.y + 16})`}>
          <rect
            x={d.x}
            y={d.y}
            width="32"
            height="32"
            rx="7"
            fill="url(#bspro-die)"
            stroke="#c9b98c"
          />
          <g fill="#1e293b">
            {d.pips.map((p, k) => (
              <circle
                key={k}
                cx={d.x + (p % 3) * 8 + 6}
                cy={d.y + Math.floor(p / 3) * 9 + 7}
                r="2.5"
              />
            ))}
          </g>
        </g>
      ))}
      <circle
        cx="36"
        cy="82"
        r="11"
        fill="#c92f3b"
        stroke="#fff"
        strokeWidth="3"
      />
      <circle
        cx="184"
        cy="82"
        r="11"
        fill="#2864b8"
        stroke="#fff"
        strokeWidth="3"
      />
    </>,
    className,
  );
}

export function SceneFruitPro({ className }: P) {
  return wrap(
    <>
      <defs>
        <linearGradient id="frpro-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2a1c4d" />
          <stop offset="100%" stopColor="#120b26" />
        </linearGradient>
        <linearGradient id="frpro-cab" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#b02a3e" />
          <stop offset="100%" stopColor="#5c1220" />
        </linearGradient>
      </defs>
      <rect width="220" height="110" fill="url(#frpro-bg)" />
      <rect
        x="40"
        y="14"
        width="140"
        height="86"
        rx="14"
        fill="url(#frpro-cab)"
        stroke="#e9c46a"
        strokeWidth="2.5"
      />
      {Array.from({ length: 10 }, (_, i) => (
        <circle
          key={i}
          cx={52 + i * 12.8}
          cy="21"
          r="2.2"
          fill={i % 2 ? "#f8e3a1" : "#e9c46a"}
        />
      ))}
      <rect x="52" y="30" width="116" height="40" rx="7" fill="#0b1324" />
      <text x="80" y="57" textAnchor="middle" fontSize="24">
        🍒
      </text>
      <text x="110" y="57" textAnchor="middle" fontSize="24">
        🍊
      </text>
      <text x="140" y="57" textAnchor="middle" fontSize="24">
        🍋
      </text>
      {[66, 110, 154].map((x, i) => (
        <rect
          key={i}
          x={x - 14}
          y="76"
          width="28"
          height="16"
          rx="4"
          fill={i === 1 ? "#e9c46a" : "#2b1d42"}
          stroke="#e9c46a"
          strokeWidth="1"
        />
      ))}
    </>,
    className,
  );
}

export function SceneDoudizhu({ className }: P) {
  return wrap(
    <>
      <defs>
        <linearGradient id="ddz-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#3b235c" />
          <stop offset="100%" stopColor="#1b102e" />
        </linearGradient>
      </defs>
      <rect width="220" height="110" fill="url(#ddz-bg)" />
      <circle cx="110" cy="56" r="44" fill="#e9c46a" opacity="0.08" />
      {[
        { dx: -34, rot: -16, red: false, label: "K", suit: "♠" },
        { dx: 0, rot: 0, red: true, label: "Q", suit: "♥" },
        { dx: 34, rot: 16, red: true, label: "J", suit: "♦" },
      ].map((c, i) => (
        <g key={i} transform={`translate(${110 + c.dx} 56) rotate(${c.rot})`}>
          <rect
            x="-21"
            y="-30"
            width="42"
            height="60"
            rx="6"
            fill="#fffdf8"
            stroke="#d8c99e"
            strokeWidth="1.5"
          />
          <text
            x="-15"
            y="-12"
            fontSize="15"
            fontWeight="900"
            fill={c.red ? "#d9384a" : "#1e293b"}
          >
            {c.label}
          </text>
          <text
            x="0"
            y="12"
            textAnchor="middle"
            fontSize="24"
            fill={c.red ? "#d9384a" : "#1e293b"}
          >
            {c.suit}
          </text>
        </g>
      ))}
      <ellipse cx="110" cy="98" rx="66" ry="5" fill="#000" opacity="0.28" />
    </>,
    className,
  );
}

export function SceneLottery({ className }: P) {
  const balls = [
    { x: 74, y: 52, c: "#e0485c", n: "8" },
    { x: 106, y: 42, c: "#2b6de8", n: "3" },
    { x: 136, y: 58, c: "#e0485c", n: "15" },
    { x: 96, y: 76, c: "#f0b429", n: "27" },
    { x: 130, y: 82, c: "#2b6de8", n: "9" },
  ];
  return wrap(
    <>
      <defs>
        <radialGradient id="lot-bg" cx="50%" cy="40%" r="75%">
          <stop offset="0%" stopColor="#7a1f35" />
          <stop offset="100%" stopColor="#330c18" />
        </radialGradient>
      </defs>
      <rect width="220" height="110" fill="url(#lot-bg)" />
      <circle
        cx="108"
        cy="58"
        r="44"
        fill="#ffffff"
        fillOpacity="0.1"
        stroke="#f8e3a1"
        strokeWidth="2"
      />
      {balls.map((b, i) => (
        <g key={i}>
          <circle cx={b.x} cy={b.y} r="13" fill={b.c} />
          <circle
            cx={b.x - 4}
            cy={b.y - 4}
            r="3.5"
            fill="#fff"
            opacity="0.35"
          />
          <circle cx={b.x} cy={b.y} r="7.5" fill="#fff" opacity="0.92" />
          <text
            x={b.x}
            y={b.y + 3.5}
            textAnchor="middle"
            fontSize="9"
            fontWeight="900"
            fill={b.c}
          >
            {b.n}
          </text>
        </g>
      ))}
      <rect x="90" y="100" width="36" height="8" rx="2" fill="#e9c46a" />
      <circle
        cx="176"
        cy="34"
        r="10"
        fill="#f0b429"
        stroke="#f8e3a1"
        strokeWidth="2"
      />
    </>,
    className,
  );
}
