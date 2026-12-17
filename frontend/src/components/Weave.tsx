import { useEffect, useId, useRef, useState } from 'react';

type Point = { x: number; y: number };
type Thread = Point[];

const width = 256;
const height = 112;
const warpCount = 10;
const weftCount = 24;

// Both sets of yarn follow the same folded surface, including at each crossing.
function surface(u: number, v: number): Point {
  const fold = Math.sin((u * 1.68 + 0.18) * Math.PI);
  return {
    x: 66 + 139 * u + (22 + 7 * fold) * v,
    y: 42 - 13 * u + 13 * fold + (39 - 7 * fold) * v
  };
}

function sample(steps: number, point: (fraction: number) => Point): Thread {
  return Array.from({ length: steps + 1 }, (_, i) => point(i / steps));
}

function warpThread(row: number): Thread {
  const v = row / (warpCount - 1);
  const start = surface(0, v);
  const end = surface(1, v);
  // Each loose end has its own length and curvature. They join at the selvage.
  const tailX = 4 + 9 * (1 + Math.cos(row * 1.7)) + 4 * v;
  const fringe = sample(20, t => {
    const slack = 1 - t;
    return {
      x: start.x - (start.x - tailX) * slack,
      y: start.y - 9 * slack + (v - 0.5) * 22 * slack
        - (13 + 3 * v) * Math.sin(1.8 * Math.PI * slack - 0.5 * v) * slack
    };
  });
  const body = sample(46, u => surface(u, v));
  const tip = sample(8, t => ({
    x: end.x + (9 + 14 * v + 2.5 * Math.sin(row * 2.5)) * t,
    y: end.y - 3 * t - 5 * Math.sin(t * Math.PI * 0.7) * (1 - v)
  }));
  return [...fringe, ...body.slice(1), ...tip.slice(1)];
}

const warps = Array.from({ length: warpCount }, (_, row) => warpThread(row));
const wefts: Thread[] = [];
const overpasses: Thread[] = [];
for (let col = 0; col < weftCount; col++) {
  const u = col / (weftCount - 1);
  wefts.push(sample(16, t => surface(u, t * 1.17 - 0.08)));
  for (let row = 0; row < warpCount; row++) {
    // A two-over, two-under twill reverses in the middle to form a chevron.
    const diagonal = Math.min(col, weftCount - 1 - col);
    if ((diagonal + row) % 4 < 2) {
      const v = row / (warpCount - 1);
      overpasses.push(sample(2, t => surface((col + (t - 0.5) * 0.76) / (weftCount - 1), v)));
    }
  }
}

function threadPath(threads: Thread[], cursor?: Point, lift = 0) {
  return threads.map(thread => thread.map(({ x, y }, index) => {
    if (cursor && lift) {
      const dx = cursor.x - x;
      const dy = cursor.y - y;
      const pull = lift * Math.exp(-(dx * dx / 2200 + dy * dy / 700));
      x += dx * 0.34 * pull;
      y += (dy * 0.52 - 12) * pull;
    }
    return (index ? 'L' : 'M') + x.toFixed(2) + ' ' + y.toFixed(2);
  }).join('')).join('');
}

function drawing(cursor?: Point, lift = 0) {
  return {
    warp: threadPath(warps, cursor, lift),
    weft: threadPath(wefts, cursor, lift),
    top: threadPath(overpasses, cursor, lift)
  };
}

const atRest = drawing();

export function Weave({ settleOnEntry = false }: { settleOnEntry?: boolean }) {
  const overUnder = useId();
  const illustration = useRef<SVGSVGElement>(null);
  const [paths, setPaths] = useState(atRest);

  useEffect(() => {
    const svg = illustration.current;
    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!svg || !motion) return;
    let frame = 0;
    let previousTime = 0;
    let lift = 0;
    let active = false;
    let cursor = { x: 0, y: 0 };
    let target = cursor;

    function draw(time: number) {
      const dt = previousTime ? Math.min(time - previousTime, 64) : 16;
      previousTime = time;
      const ease = 1 - Math.exp(-dt / (active ? 55 : 95));
      const targetLift = active ? 1 : 0;
      cursor = { x: cursor.x + (target.x - cursor.x) * ease, y: cursor.y + (target.y - cursor.y) * ease };
      lift += (targetLift - lift) * ease;
      const settled = Math.abs(targetLift - lift) < 0.002 && Math.hypot(target.x - cursor.x, target.y - cursor.y) < 0.15;
      setPaths(settled && !active ? atRest : drawing(cursor, lift));
      frame = settled ? 0 : requestAnimationFrame(draw);
    }

    function schedule() {
      if (frame) return;
      previousTime = 0;
      frame = requestAnimationFrame(draw);
    }

    function follow(event: PointerEvent) {
      if (event.pointerType === 'touch' || motion.matches) return;
      const box = svg.getBoundingClientRect();
      target = { x: (event.clientX - box.left) * width / box.width, y: (event.clientY - box.top) * height / box.height };
      if (!active && lift < 0.002) cursor = target;
      active = true;
      schedule();
    }

    function release() {
      if (!active) return;
      active = false;
      schedule();
    }

    function reset() {
      cancelAnimationFrame(frame);
      frame = 0;
      lift = 0;
      active = false;
      setPaths(atRest);
    }

    svg.addEventListener('pointermove', follow);
    svg.addEventListener('pointerleave', release);
    svg.addEventListener('pointercancel', release);
    motion.addEventListener?.('change', reset);
    if (settleOnEntry && !motion.matches && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      cursor = target = { x: 48, y: 66 };
      lift = 0.65;
      schedule();
    }
    return () => {
      cancelAnimationFrame(frame);
      svg.removeEventListener('pointermove', follow);
      svg.removeEventListener('pointerleave', release);
      svg.removeEventListener('pointercancel', release);
      motion.removeEventListener?.('change', reset);
    };
  }, [settleOnEntry]);

  return (
    <svg ref={illustration} className="weave-illustration" viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true" focusable="false" fill="none" strokeLinecap="round" strokeLinejoin="round">
      <defs>
        <mask id={overUnder} maskUnits="userSpaceOnUse" x="0" y="0" width={width} height={height}>
          <rect width={width} height={height} fill="white" />
          <path d={paths.top} stroke="black" strokeWidth="4" />
        </mask>
      </defs>
      <path d={paths.warp} className="warp" />
      <g mask={`url(#${overUnder})`}>
        <path d={paths.weft} stroke="var(--page)" strokeWidth="4.1" />
        <path d={paths.weft} className="weft" />
      </g>
    </svg>
  );
}
