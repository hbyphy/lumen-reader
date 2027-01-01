import { useState, useRef, useEffect, useLayoutEffect, useMemo } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Maximize,
  PanelTopClose,
  BookOpenText,
  RotateCcw,
  ImageOff,
} from "lucide-react";
import { api, Data, win, controls } from "./api";
import { bookTitle } from "./bookTitle";
import { zoomKey } from "./zoom";
import "./comic.css";

export type ComicPage = {
  id: number;
  start: number;
  width: number;
  height: number;
  missing: boolean;
};
type Mode = "single" | "double" | "strip";
const modes = { single: "单页", double: "双页", strip: "条漫" };
const clamp = (a: number, min: number, max: number) =>
  Math.max(min, Math.min(max, a));
const ratio = (p: ComicPage) =>
  p.width && p.height ? p.width / p.height : 0.72;
function spreads(pages: ComicPage[], paired: boolean) {
  const result: number[][] = [];
  for (let i = 0; i < pages.length;) {
    const pair =
      paired &&
      i > 0 &&
      i + 1 < pages.length &&
      ratio(pages[i]) < 1 &&
      ratio(pages[i + 1]) < 1;
    result.push(pair ? [i, i + 1] : [i]);
    i += pair ? 2 : 1;
  }
  return result;
}
function at(offsets: number[], y: number) {
  let left = 0,
    right = offsets.length - 1;
  while (left < right) {
    const mid = Math.ceil((left + right) / 2);
    if (offsets[mid] <= y) left = mid;
    else right = mid - 1;
  }
  return left;
}

// Limit outstanding IPC requests and retain only the visible pages and their
// immediate neighbours. A fast seek replaces the queue rather than draining it.
function usePictures(bookId: number, pages: ComicPage[], wanted: number[]) {
  const pool = useRef(new Map<number, HTMLImageElement | null>());
  const pending = useRef(new Set<number>());
  const [, redraw] = useState(0);
  const resume = useRef<() => void>(() => {});
  const needed = useRef(wanted);
  const mounted = useRef(false);
  const key = wanted.join(",");
  useEffect(() => {
    let active = true;
    const cache = pool.current,
      requests = pending.current;
    for (const i of cache.keys()) if (!wanted.includes(i)) cache.delete(i);
    const pump = () => {
      if (!active) return;
      for (const i of wanted) {
        if (requests.size >= 2) break;
        if (cache.has(i) || requests.has(i) || pages[i].missing) continue;
        requests.add(i);
        api("get_illustration", { book_id: bookId, id: pages[i].id })
          .then(async (v) => {
            const img = new Image();
            img.src = v.image;
            await img.decode();
            return img;
          })
          .catch(() => null)
          .then((img) => {
            requests.delete(i);
            if (needed.current.includes(i)) cache.set(i, img);
            if (mounted.current) redraw((v) => v + 1);
            resume.current();
          });
      }
    };
    resume.current = pump;
    needed.current = wanted;
    mounted.current = true;
    pump();
    return () => {
      active = false;
      mounted.current = false;
    };
  }, [bookId, pages, key]);
  return {
    cache: pool.current,
    retry: (i: number) => {
      pool.current.delete(i);
      redraw((v) => v + 1);
      resume.current();
    },
  };
}

export default function ComicReader({
  book,
  pos,
  pages,
  view,
  close,
  onText,
}: {
  book: Data;
  pos: number;
  pages: ComicPage[];
  view: Data;
  close: () => void;
  onText?: (pos: number, view: Data) => void;
}) {
  const id = book.book_id;
  const max = pages.length - 1;
  const [mode, setMode] = useState<Mode>(() =>
    view.mode === "double" || view.mode === "strip" || view.mode === "single"
      ? view.mode
      : pages.filter((p) => ratio(p) < 0.42).length > pages.length / 2
        ? "strip"
        : "single",
  );
  const [rtl, direction] = useState(!!view.rtl);
  const [zoom, scale] = useState(1);
  const zoomLevel = useRef(zoom);
  zoomLevel.current = zoom;
  const [quiet, hide] = useState(false);
  const [index, focus] = useState(() =>
    at(
      pages.map((p) => p.start),
      pos,
    ),
  );
  const [size, resize] = useState({ w: 0, h: 0 });
  const [failure, fail] = useState("");
  const stage = useRef<HTMLDivElement>(null);
  const fraction = useRef(
    view.offset === pos ? clamp(Number(view.fraction) || 0, 0, 1) : 0,
  );
  const strip = mode === "strip";
  const reverse = rtl && !strip;
  const sets = useMemo(() => spreads(pages, mode === "double"), [pages, mode]);
  const group = useMemo(
    () => sets.findIndex((s) => s.includes(index)),
    [sets, index],
  );
  const shown = sets[group];
  const first = shown[0],
    last = shown[shown.length - 1];
  const started = useRef(!book.preview);
  const { w, h } = size;
  const width = Math.max(1, Math.min(w, 1000) * zoom);
  const offsets = useMemo(() => {
    const list = [0];
    for (const p of pages)
      list.push(list[list.length - 1] + Math.max(1, width / ratio(p)));
    return list;
  }, [width, pages]);
  const [visible, setVisible] = useState([index, index]);
  const measure = () => {
    const el = stage.current;
    if (!el || !strip || !w) return;
    const y = Math.max(0, el.scrollTop);
    const a = Math.min(max, at(offsets, y + 1));
    const b = Math.min(max, at(offsets, y + el.clientHeight));
    setVisible((old) => (old[0] === a && old[1] === b ? old : [a, b]));
    focus(a);
    fraction.current = clamp(
      (y - offsets[a]) / (offsets[a + 1] - offsets[a]),
      0,
      1,
    );
  };
  const visiblePages = strip
    ? Array.from(
        { length: visible[1] - visible[0] + 1 },
        (_, i) => i + visible[0],
      )
    : shown;
  const needed = [...visiblePages];
  const neighbours = strip
    ? [visible[1] + 1, visible[0] - 1]
    : [...(sets[group + 1] || []), ...(sets[group - 1] || [])];
  let pixels = needed.reduce(
    (sum, i) => sum + pages[i].width * pages[i].height,
    0,
  );
  for (const n of neighbours) {
    if (n < 0 || n > max) continue;
    pixels += pages[n].width * pages[n].height;
    if (pixels > 48000000) break;
    needed.push(n);
  }
  const { cache, retry } = usePictures(id, pages, needed);
  const unit =
    Math.max(
      1,
      Math.min(
        h - 24,
        (w - 30) / shown.reduce((sum, i) => sum + ratio(pages[i]), 0),
      ),
    ) * zoom;
  const sheetWidth = shown.reduce((sum, i) => sum + ratio(pages[i]) * unit, 0);
  // Allow even a short landscape finale to align with the top of the viewport.
  const totalHeight = strip
    ? Math.max(offsets[max + 1], offsets[max] + h)
    : Math.max(h, unit);
  const totalWidth = Math.max(w, strip ? width : sheetWidth);

  useLayoutEffect(() => {
    const el = stage.current!;
    const update = () => resize({ w: el.clientWidth, h: el.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (!w || !h) return;
    const el = stage.current!;
    el.scrollLeft = (totalWidth - w) / 2;
    if (strip) {
      el.scrollTop =
        offsets[index] +
        (offsets[index + 1] - offsets[index]) * fraction.current;
      measure();
    } else {
      el.scrollTop = (totalHeight - h) / 2;
    }
  }, [w, h, mode, zoom, strip ? null : group]);
  useEffect(() => {
    controls(quiet);
    return () => {
      if (quiet) controls(false);
    };
  }, [quiet]);

  const mark = () => ({
    mode,
    rtl,
    offset: pages[index].start,
    fraction: strip ? fraction.current : 0,
  });
  const chain = useRef(Promise.resolve());
  const dirty = useRef(false);
  const saving = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const save = (visit = false, seconds = 0) => {
    clearTimeout(saving.current);
    dirty.current = false;
    if (!started.current) return chain.current;
    const v = mark();
    chain.current = chain.current
      .then(async () => {
        await api("set_reading_progress", {
          book_id: id,
          start: v.offset,
          visit,
          seconds,
          comic_view: v,
        });
        fail("");
      })
      .catch((e) => fail("进度保存失败 · " + String(e)));
    return chain.current;
  };
  const latest = useRef(save);
  latest.current = save;
  const defer = () => {
    dirty.current = true;
    clearTimeout(saving.current);
    saving.current = setTimeout(() => latest.current(), 260);
  };
  useEffect(() => {
    defer();
  }, [index, mode, rtl]);
  useEffect(() => {
    save(true);
    const flush = () => {
      if (dirty.current) latest.current();
    };
    let last = Date.now();
    const activity = () => {
      last = Date.now();
    };
    const events = ["keydown", "pointerdown", "scroll", "focus", "wheel"];
    events.forEach((name) => window.addEventListener(name, activity, true));
    const timer = setInterval(() => {
      if (!document.hidden && document.hasFocus() && Date.now() - last < 180000)
        latest.current(false, 10);
    }, 10000);
    window.addEventListener("blur", flush);
    return () => {
      clearInterval(timer);
      events.forEach((name) =>
        window.removeEventListener(name, activity, true),
      );
      window.removeEventListener("blur", flush);
      flush();
      clearTimeout(clickTimer.current);
    };
  }, []);
  async function leave(toText = false) {
    await save();
    if (toText && onText) onText(pages[index].start, mark());
    else close();
  }
  function jump(i: number) {
    const to = clamp(i, 0, max);
    started.current = true;
    fraction.current = 0;
    focus(to);
    if (strip) {
      stage.current!.scrollTop = offsets[to];
      measure();
      defer();
    } else scale(1);
  }
  function turn(d: number) {
    const next = sets[group + d];
    if (next) jump(next[0]);
  }
  function select(m: Mode) {
    if (m === mode) return;
    started.current = true;
    fraction.current = 0;
    setVisible([index, index]);
    setMode(m);
    scale(1);
  }
  function changeZoom(step: number) {
    scale((z) =>
      step === 0 ? 1 : clamp(Math.round((z + step * 0.25) * 100) / 100, 0.5, 4),
    );
  }
  const drag = useRef<{
    x: number;
    y: number;
    left: number;
    top: number;
    active: boolean;
  } | null>(null);
  const clickTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const wheel = useRef({ date: 0, dist: 0, locked: false });
  useEffect(() => {
    const el = stage.current!;
    const key = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        document.querySelector("dialog[open]")
      )
        return;
      const delta = zoomKey(e);
      if (delta !== undefined) changeZoom(delta);
      else if (e.altKey || e.metaKey || e.ctrlKey) return;
      else if (e.key === "Escape") {
        if (zoom !== 1) scale(1);
        else if (quiet) hide(false);
        else leave();
      } else if (e.key.toLowerCase() === "i") hide(!quiet);
      else if (e.key.toLowerCase() === "m")
        select(
          mode === "single" ? "double" : mode === "double" ? "strip" : "single",
        );
      else if (e.key === "Home") jump(0);
      else if (e.key === "End") jump(max);
      else if (e.key === "ArrowRight" || e.key === "ArrowLeft")
        turn((e.key === "ArrowRight" ? 1 : -1) * (reverse ? -1 : 1));
      else if (
        ["ArrowDown", "ArrowUp", "PageDown", "PageUp", " "].includes(e.key)
      ) {
        const d = e.key.endsWith("Up") || e.shiftKey ? -1 : 1;
        started.current = true;
        if (strip || zoom > 1)
          el.scrollBy({ top: d * (e.key.startsWith("Arrow") ? 90 : h * 0.88) });
        else turn(d);
      } else return;
      e.preventDefault();
    };
    const scroll = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        scale((z) => clamp(z * Math.exp(-e.deltaY * 0.008), 0.5, 4));
        return;
      }
      if (strip || zoom > 1) {
        started.current = true;
        return;
      }
      e.preventDefault();
      const now = performance.now(),
        v = wheel.current;
      if (now - v.date > 140) {
        v.dist = 0;
        v.locked = false;
      }
      v.date = now;
      if (v.locked) return;
      v.dist +=
        (Math.abs(e.deltaX) > Math.abs(e.deltaY)
          ? e.deltaX * (reverse ? -1 : 1)
          : e.deltaY) * (e.deltaMode ? 36 : 1);
      if (Math.abs(v.dist) > 32) {
        turn(Math.sign(v.dist));
        v.locked = true;
      }
    };
    window.addEventListener("keydown", key);
    el.addEventListener("wheel", scroll, { passive: false });
    return () => {
      window.removeEventListener("keydown", key);
      el.removeEventListener("wheel", scroll);
    };
  });
  useEffect(() => {
    const el = stage.current!;
    let base = 1;
    const begin = (e: Event) => {
      e.preventDefault();
      base = zoomLevel.current;
    };
    const pinch = (e: Event) => {
      e.preventDefault();
      scale(clamp(base * (e as Event & { scale: number }).scale, 0.5, 4));
    };
    el.addEventListener("gesturestart", begin);
    el.addEventListener("gesturechange", pinch);
    return () => {
      el.removeEventListener("gesturestart", begin);
      el.removeEventListener("gesturechange", pinch);
    };
  }, []);

  function page(i: number) {
    const p = pages[i],
      img = cache.get(i);
    const size = strip
      ? {
          width,
          top: offsets[i],
          left: (totalWidth - width) / 2,
          height: offsets[i + 1] - offsets[i],
        }
      : { width: unit * ratio(p), height: unit };
    return (
      <div className="comic-page" key={p.id} data-page={i + 1} style={size}>
        {img ? (
          <img draggable={false} src={img.src} alt={"第 " + (i + 1) + " 页"} />
        ) : p.missing || img === null ? (
          <div className="comic-missing">
            <ImageOff />第 {i + 1} 页无法显示
            {!p.missing && (
              <button onClick={() => retry(i)}>
                <RotateCcw />
                重试
              </button>
            )}
          </div>
        ) : (
          <span className="comic-pending">{i + 1}</span>
        )}
      </div>
    );
  }
  const prev = reverse ? 1 : -1;
  function arrow(d: number) {
    return (
      <button
        disabled={!sets[group + d]}
        title={d > 0 ? "下一页" : "上一页"}
        onClick={() => turn(d)}
      >
        {d === prev ? <ChevronLeft /> : <ChevronRight />}
      </button>
    );
  }
  return (
    <main className={"comic" + (quiet ? " quiet" : "")} data-mode={mode}>
      <header inert={quiet} data-tauri-drag-region="">
        <button title="返回书库" onClick={() => leave()}>
          <ChevronLeft />
          书库
        </button>
        {onText && (
          <button title="图文阅读" onClick={() => leave(true)}>
            <BookOpenText />
          </button>
        )}
        <strong
          className="comic-title"
          title={book.title}
          data-tauri-drag-region=""
        >
          {bookTitle(book)}
        </strong>
        <div className="comic-zoom">
          <button
            title="缩小 · ⌘−"
            disabled={zoom <= 0.5}
            onClick={() => changeZoom(-1)}
          >
            <ZoomOut />
          </button>
          <button title="恢复适应大小 · ⌘0" onClick={() => scale(1)}>
            {Math.round(zoom * 100)}%
          </button>
          <button
            title="放大 · ⌘+"
            disabled={zoom >= 4}
            onClick={() => changeZoom(1)}
          >
            <ZoomIn />
          </button>
        </div>
        <button title="收起工具栏 · I" onClick={() => hide(true)}>
          <PanelTopClose />
        </button>
        <button
          title="全屏"
          onClick={async () => win.setFullscreen(!(await win.isFullscreen()))}
        >
          <Maximize />
        </button>
      </header>
      <div
        ref={stage}
        className={"comic-stage" + (zoom > 1 ? " magnified" : "")}
        onScroll={() => {
          if (strip) {
            measure();
            defer();
          }
        }}
        onPointerDown={(e) => {
          if (e.button !== 0 || (e.target as Element).closest("button")) return;
          clearTimeout(clickTimer.current);
          started.current = true;
          const el = e.currentTarget;
          drag.current = {
            x: e.clientX,
            y: e.clientY,
            top: el.scrollTop,
            left: el.scrollLeft,
            active: false,
          };
          el.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const x = e.clientX - d.x,
            y = e.clientY - d.y;
          if (Math.hypot(x, y) > 5) d.active = true;
          if (d.active) {
            e.currentTarget.scrollLeft = d.left - x;
            e.currentTarget.scrollTop = d.top - y;
          }
        }}
        onPointerCancel={() => (drag.current = null)}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null;
          if (!d) return;
          const dx = e.clientX - d.x;
          if (d.active) {
            if (!strip && zoom <= 1 && Math.abs(dx) > 55)
              turn(dx > 0 ? prev : -prev);
            return;
          }
          if (!strip && zoom <= 1 && e.clientX < w * 0.3) turn(prev);
          else if (!strip && zoom <= 1 && e.clientX > w * 0.7) turn(-prev);
          else clickTimer.current = setTimeout(() => hide((q) => !q), 220);
        }}
        onDoubleClick={(e) => {
          if (!(e.target as Element).closest("button")) {
            clearTimeout(clickTimer.current);
            scale((z) => (z === 1 ? 2 : 1));
          }
        }}
      >
        <div
          className={strip ? "comic-strip" : "comic-sheet"}
          style={{
            width: totalWidth,
            height: totalHeight,
            flexDirection: reverse ? "row-reverse" : "row",
          }}
        >
          {visiblePages.map(page)}
        </div>
      </div>
      <div className="comic-nav" inert={quiet}>
        <div className="seg">
          {(Object.keys(modes) as Mode[]).map((m) => (
            <button
              key={m}
              aria-pressed={m === mode}
              className={m === mode ? "on" : ""}
              onClick={() => select(m)}
            >
              {modes[m]}
            </button>
          ))}
        </div>
        {!strip && (
          <button
            title={rtl ? "切换为从左到右" : "切换为从右到左"}
            className="comic-dir"
            onClick={() => direction(!rtl)}
          >
            {rtl ? <ArrowLeft /> : <ArrowRight />}
            {rtl ? "右至左" : "左至右"}
          </button>
        )}
        {arrow(prev)}
        <input
          type="range"
          aria-label="漫画页码"
          dir={reverse ? "rtl" : "ltr"}
          min={1}
          max={pages.length}
          value={index + 1}
          onChange={(e) => jump(+e.target.value - 1)}
        />
        <span className="comic-number">
          {first + 1}
          {last !== first ? "–" + (last + 1) : ""} / {pages.length}
        </span>
        {arrow(-prev)}
      </div>
      {failure && <div className="toast">{failure}</div>}
    </main>
  );
}
