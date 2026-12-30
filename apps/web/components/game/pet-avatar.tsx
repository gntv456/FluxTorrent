"use client";

import { useId } from "react";

type Mood = "hungry" | "happy" | "max";
type ArtProps = { stage: number; mood: Mood; id: string };

function arc(dir: -1 | 1, gap: number, y: number) {
  const c = 80 + dir * gap;
  return `M ${c - 6} ${y + 2} Q ${c} ${y - 5} ${c + 6} ${y + 2}`;
}

/** 统一五官表情：hungry 馋嘴圆眼 / happy 弯月笑眼 / max 星光眼 */
function Eyes({ mood, y, gap = 22 }: { mood: Mood; y: number; gap?: number }) {
  const smile = mood === "happy" || mood === "max";
  return (
    <g>
      {smile ? (
        <g fill="none" stroke="#2c2230" strokeWidth="3.2" strokeLinecap="round">
          <path d={arc(-1, gap, y)} />
          <path d={arc(1, gap, y)} />
        </g>
      ) : (
        <g fill="#2c2230">
          <ellipse cx={80 - gap} cy={y} rx="4.6" ry="5.4" />
          <ellipse cx={80 + gap} cy={y} rx="4.6" ry="5.4" />
          <circle cx={80 - gap - 1.5} cy={y - 2} r="1.6" fill="#fff" />
          <circle cx={80 + gap - 1.5} cy={y - 2} r="1.6" fill="#fff" />
        </g>
      )}
      {[-1, 1].map((s) => (
        <ellipse
          key={s}
          cx={80 + s * (gap + 7)}
          cy={y + 9}
          rx="7"
          ry="4"
          fill="#f48ca0"
          opacity="0.55"
        />
      ))}
      {mood === "hungry" ? (
        <ellipse cx="80" cy={y + 11} rx="4" ry="3.2" fill="#7a2e3d" />
      ) : (
        <path
          d={`M 74 ${y + 9} Q 80 ${y + 15} 86 ${y + 9}`}
          fill="none"
          stroke="#2c2230"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
      )}
    </g>
  );
}

function Crown({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x}, ${y})`}>
      <path
        d="M -14 8 L -17 -6 L -7 0 L 0 -10 L 7 0 L 17 -6 L 14 8 Z"
        fill="#f3c74f"
        stroke="#b8861f"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <circle cx="0" cy="2" r="2.4" fill="#e0485c" />
    </g>
  );
}

function SlimeArt({ stage, mood, id }: ArtProps) {
  return (
    <g>
      <ellipse cx="80" cy="88" rx="46" ry="38" fill={`url(#${id}-s)`} />
      <path
        d="M 36 92 C 34 58, 52 40, 80 40 C 108 40, 126 58, 124 92 Z"
        fill={`url(#${id}-s)`}
      />
      <ellipse
        cx="61"
        cy="58"
        rx="13"
        ry="7"
        fill="#fff"
        opacity="0.6"
        transform="rotate(-22 61 58)"
      />
      <circle cx="50" cy="72" r="3.2" fill="#fff" opacity="0.55" />
      {stage === 0 && (
        <g transform="translate(80 42)">
          <path d="M 0 2 Q -2 -10 8 -14 Q 10 -3 0 2" fill="#3fae6a" />
          <path
            d="M 0 2 Q 3 -8 -6 -11"
            stroke="#2b874e"
            strokeWidth="2"
            fill="none"
          />
        </g>
      )}
      {stage === 1 && (
        <g transform="translate(80 41)">
          <path
            d="M 0 4 C -14 -4 -14 -14 0 -10 C 4 -4 2 0 0 4"
            fill="#3fae6a"
          />
          <path
            d="M 0 4 C 14 -4 14 -14 0 -10 C -4 -4 -2 0 0 4"
            fill="#56c882"
          />
        </g>
      )}
      {stage === 2 && <Crown x={80} y={40} />}
      <Eyes mood={mood} y={82} gap={18} />
    </g>
  );
}

function CatArt({ stage, mood, id }: ArtProps) {
  return (
    <g>
      <path d="M 40 60 L 42 28 L 66 44 Z" fill="#e88b34" />
      <path d="M 120 60 L 118 28 L 94 44 Z" fill="#e88b34" />
      <path d="M 44 55 L 46 36 L 60 46 Z" fill="#f6a8a8" />
      <path d="M 116 55 L 114 36 L 100 46 Z" fill="#f6a8a8" />
      <ellipse cx="80" cy="80" rx="45" ry="39" fill={`url(#${id}-c)`} />
      <ellipse cx="80" cy="96" rx="20" ry="14" fill="#fff4e2" opacity="0.85" />
      <path
        d="M 70 47 L 73 55 M 80 45 L 80 54 M 90 47 L 87 55"
        stroke="#c46a1d"
        strokeWidth="3"
        strokeLinecap="round"
        fill="none"
      />
      <Eyes mood={mood} y={79} gap={19} />
      <path d="M 77 91 L 83 91 L 80 95 Z" fill="#d45c70" />
      {stage >= 1 && (
        <g>
          <path
            d="M 45 108 Q 80 122 115 108"
            stroke="#d84343"
            strokeWidth="5"
            fill="none"
            strokeLinecap="round"
          />
          <circle
            cx="80"
            cy="117"
            r={stage >= 2 ? 7 : 5.5}
            fill="#f3c74f"
            stroke="#b8861f"
            strokeWidth="1.2"
          />
        </g>
      )}
    </g>
  );
}

function BunnyArt({ stage, mood, id }: ArtProps) {
  return (
    <g>
      {[-10, 10].map((deg, i) => {
        const cx = i === 0 ? 59 : 101;
        return (
          <g key={deg}>
            <ellipse
              cx={cx}
              cy="36"
              rx="12"
              ry="27"
              fill="#f8e8ec"
              stroke="#e8c6d0"
              strokeWidth="1.5"
              transform={`rotate(${deg} ${cx} 36)`}
            />
            <ellipse
              cx={cx}
              cy="38"
              rx="6.5"
              ry="19"
              fill="#f4b4c4"
              transform={`rotate(${deg} ${cx} 38)`}
            />
          </g>
        );
      })}
      <ellipse cx="80" cy="84" rx="43" ry="37" fill={`url(#${id}-b)`} />
      <Eyes mood={mood} y={83} gap={18} />
      <ellipse cx="80" cy="92" rx="3.4" ry="2.4" fill="#ec7f9a" />
      {stage >= 1 && (
        <g transform="translate(80 120)">
          <path
            d="M -10 -4 L -14 -10 M 0 -4 L 0 -11 M 10 -4 L 14 -10"
            stroke="#4fa964"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <ellipse
            cx="0"
            cy="2"
            rx="14"
            ry="6"
            fill={stage >= 2 ? "#f3c74f" : "#f28b82"}
          />
        </g>
      )}
    </g>
  );
}

function DrakeArt({ stage, mood, id }: ArtProps) {
  return (
    <g>
      {stage >= 1 && (
        <g fill="#7d8ff0" opacity="0.92">
          <path d="M 38 82 L 14 58 L 20 96 Z" />
          <path d="M 122 82 L 146 58 L 140 96 Z" />
        </g>
      )}
      <path
        d="M 56 52 L 46 28 L 68 42 Z"
        fill={stage >= 2 ? "#f3c74f" : "#f4e3b2"}
        stroke="#c8a96a"
        strokeWidth="1.2"
      />
      <path
        d="M 104 52 L 114 28 L 92 42 Z"
        fill={stage >= 2 ? "#f3c74f" : "#f4e3b2"}
        stroke="#c8a96a"
        strokeWidth="1.2"
      />
      <ellipse cx="80" cy="82" rx="45" ry="38" fill={`url(#${id}-d)`} />
      <ellipse cx="80" cy="99" rx="22" ry="15" fill="#dbe6ff" opacity="0.85" />
      <Eyes mood={mood} y={80} gap={19} />
      <circle cx="75" cy="91" r="1.8" fill="#38448c" />
      <circle cx="85" cy="91" r="1.8" fill="#38448c" />
      {stage >= 2 && <Crown x={80} y={46} />}
    </g>
  );
}

const GRADS: [string, string, string][] = [
  ["s", "#8cf0d2", "#32b998"],
  ["c", "#fcc56e", "#e88a30"],
  ["b", "#fff8fa", "#f0d3dc"],
  ["d", "#9fb6ff", "#6276e0"],
];

/** 宠物专属 SVG 立绘：4 物种 × 3 成长档（Lv1-3 / 4-6 / 7-10）× 3 情绪。
 *  替代原 emoji 链（「史莱姆」Lv.1 是鸡蛋、Lv.8 变老鹰的观感错位）。 */
export function PetAvatar({
  species,
  level,
  mood,
  className = "",
}: {
  species: string;
  level: number;
  mood: Mood;
  className?: string;
}) {
  const raw = useId().replace(/[^a-zA-Z0-9]/g, "");
  const stage = level >= 7 ? 2 : level >= 4 ? 1 : 0;
  const scale = stage === 0 ? 0.88 : stage === 1 ? 0.98 : 1.08;
  return (
    <svg
      viewBox="0 0 160 150"
      className={className}
      style={{ width: "100%", height: "100%", overflow: "visible" }}
      aria-hidden
    >
      <defs>
        {GRADS.map(([k, a, b]) => (
          <linearGradient key={k} id={`${raw}-${k}`} x2="0" y2="1">
            <stop offset="0%" stopColor={a} />
            <stop offset="100%" stopColor={b} />
          </linearGradient>
        ))}
      </defs>
      <ellipse cx="80" cy="132" rx="44" ry="8" fill="#1a2c24" opacity="0.18" />
      <g transform={`translate(80 86) scale(${scale}) translate(-80 -86)`}>
        {species === "cat" ? (
          <CatArt stage={stage} mood={mood} id={raw} />
        ) : species === "bunny" ? (
          <BunnyArt stage={stage} mood={mood} id={raw} />
        ) : species === "drake" ? (
          <DrakeArt stage={stage} mood={mood} id={raw} />
        ) : (
          <SlimeArt stage={stage} mood={mood} id={raw} />
        )}
      </g>
    </svg>
  );
}
