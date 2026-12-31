// The live article is the destination. Only the bounded reading window is
// copied, and the temporary sheets never participate in pagination or input.
export type Turn = {
  scrub: (t: number) => void;
  play: (commit?: boolean) => void;
  stop: (commit?: boolean) => void;
};

export function pageTurn(
  el: HTMLElement,
  to: number,
  style: string,
  spread: boolean,
  paper: string,
  done: (commit: boolean) => void,
  bottom = true,
): Turn {
  const w = el.clientWidth,
    h = el.clientHeight,
    from = el.scrollLeft;
  const dir = to > from ? 1 : -1;
  const layer = document.createElement("div");
  layer.className = "turn-layer";
  layer.setAttribute("inert", "");
  layer.setAttribute("aria-hidden", "true");
  Object.assign(layer.style, {
    left: el.offsetLeft + "px",
    top: el.offsetTop + "px",
    width: w + "px",
    height: h + "px",
  });
  const sheet = (parent: HTMLElement, x: number) => {
    const copy = el.cloneNode(true) as HTMLElement;
    Object.assign(copy.style, {
      width: w + "px",
      height: h + "px",
      maxWidth: "none",
      background: paper,
    });
    parent.append(copy);
    copy.scrollLeft = x;
    return copy;
  };
  let paint = (t: number) => {
    el.scrollLeft = from + (to - from) * t;
  };
  if (style === "curl" || style === "fade") {
    el.parentElement!.append(layer);
    const old = sheet(layer, from);
    el.scrollLeft = to;
    if (style === "fade")
      paint = (t) => {
        old.style.opacity = String(1 - t);
      };
    else {
      const back = document.createElement("div"),
        shade = document.createElement("div");
      back.className = "paper-back";
      back.style.background = paper;
      shade.className = "paper-crease";
      layer.append(back, shade);
      const verso = sheet(back, spread ? to : from);
      if (spread) verso.style.transform = "scaleX(-1)";
      else verso.style.opacity = "0.085";
      paint = (t) => {
        // Reflect the free edge in a moving crease x = edge + slope * y.
        // In a spread the reverse face lands exactly on the other half.
        const arc = Math.sin(Math.PI * t);
        const c =
          dir > 0
            ? w * (1 - t * (spread ? 0.5 : 1))
            : w * t * (spread ? 0.5 : 1);
        const slope =
          dir * (bottom ? -1 : 1) * Math.min(0.145, (0.23 * w) / h) * arc;
        const edge = c - (slope * h) / 2;
        const cut = edge + "px 0," + (edge + slope * h) + "px 100%";
        const fixed = dir > 0 ? 0 : w,
          free = w - fixed;
        old.style.clipPath =
          "polygon(" + fixed + "px 0," + cut + "," + fixed + "px 100%)";
        back.style.clipPath =
          "polygon(" + free + "px 0," + cut + "," + free + "px 100%)";
        const m = 2 / (1 + slope * slope);
        back.style.transform =
          "matrix(" +
          [
            1 - m,
            m * slope,
            m * slope,
            m - 1,
            m * edge,
            -m * slope * edge,
          ].join(",") +
          ")";
        back.style.filter = "brightness(" + (1 - 0.1 * arc) + ")";
        shade.style.opacity = String(arc);
        shade.style.transform =
          "translateX(" +
          c +
          "px) rotate(" +
          -Math.atan(slope) +
          "rad) scaleX(" +
          dir +
          ")";
      };
    }
  }
  let frame = 0,
    progress = 0,
    finished = false;
  function scrub(t: number) {
    if (finished) return;
    progress = Math.max(0, Math.min(1, t));
    paint(progress);
  }
  function stop(commit = true) {
    if (finished) return;
    finished = true;
    cancelAnimationFrame(frame);
    document.removeEventListener("visibilitychange", finishHidden);
    layer.remove();
    el.scrollLeft = commit ? to : from;
  }
  function finish(commit: boolean) {
    if (finished) return;
    stop(commit);
    done(commit);
  }
  function finishHidden() {
    if (document.hidden) finish(true);
  }
  document.addEventListener("visibilitychange", finishHidden);
  function play(commit = true) {
    if (finished) return;
    const start = performance.now(),
      initial = progress,
      delta = Number(commit) - initial;
    const duration = Math.max(
      85,
      Math.abs(delta) * (style === "curl" ? 420 : style === "fade" ? 180 : 225),
    );
    function step(now: number) {
      if (finished) return;
      const t = Math.min(1, Math.max(0, (now - start) / duration));
      if (t >= 1) {
        finish(commit);
        return;
      }
      const ease =
        style === "curl" ? t * t * (3 - 2 * t) : 1 - Math.pow(1 - t, 3);
      scrub(initial + delta * ease);
      frame = requestAnimationFrame(step);
    }
    frame = requestAnimationFrame(step);
  }
  scrub(0);
  return { scrub, play, stop };
}
