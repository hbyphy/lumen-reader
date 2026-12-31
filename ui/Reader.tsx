import { flushSync } from "react-dom";
import { useState, useEffect, useRef, useLayoutEffect, useMemo } from "react";
import {
  Pin,
  X as CloseIcon,
  PanelTopClose,
  ChevronsLeft,
  ChevronsRight,
  ChevronLeft,
  Bookmark,
  MessageSquareText,
  Trash2,
  Pencil,
  ShieldCheck,
  ChevronRight,
  Search,
  PanelLeft,
  Maximize,
  Type,
  Edit3,
} from "lucide-react";
import { controls, Data, api, win, defaults, themes, fonts } from "./api";
const length = (v: string) => Array.from(v).length;
export default function Reader({
  book,
  close,
  rev,
}: {
  rev: number;
  book: Data;
  close: () => void;
}) {
  const [left, L] = useState(false),
    [setting, S] = useState(false),
    [prefs, P] = useState(defaults),
    [faces, F] = useState<string[]>([]),
    [toc, T] = useState<Data[]>([]),
    [chunk, C] = useState<Data>(),
    [pos, X] = useState(book.pos),
    [edit, E] = useState<Data>(),
    [size, R] = useState(0);
  const [query, Q] = useState(""),
    [results, H] = useState<Data[]>([]),
    [search, A] = useState(false);
  const [marks, M] = useState<Data[]>([]),
    [right, B] = useState(false),
    [tab, U] = useState("note"),
    [draft, D] = useState<Data>(),
    [sel, Z] = useState<Data>(),
    [guard, G] = useState(book.guarded);
  const [seeking, seek] = useState<number>();
  const hidden = !!prefs.immersive;
  const pinnedLeft = !!prefs.pin_toc && left;
  const pinnedRight = !!prefs.pin_notes && right && window.innerWidth > 990;
  const slide = useRef(0);
  // WebKit pauses CSS and frame callbacks when a window is completely covered.
  const [occluded, setOccluded] = useState(document.hidden);
  useEffect(() => {
    const sync = () => setOccluded(document.hidden);
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, []);
  const reduced = () =>
    document.hidden ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  function reflow(changeLayout: () => void) {
    const doc = document as Document & {
      startViewTransition?: (update: () => void) => { ready: Promise<void> };
    };
    if (!reduced() && doc.startViewTransition)
      // A second toggle can skip the animation. WebKit still commits the update.
      doc
        .startViewTransition(() => flushSync(changeLayout))
        .ready.catch(() => {});
    else changeLayout();
  }
  function toggleRail(side: "left" | "right") {
    const pin = side === "left" ? prefs.pin_toc : prefs.pin_notes;
    const toggle = () => (side === "left" ? L(!left) : B(!right));
    if (pin) reflow(toggle);
    else toggle();
  }
  const dismissFloating = () => {
    if (!pinnedLeft) L(false);
    if (!pinnedRight) B(false);
  };

  const wheel = useRef({ last: 0, sum: 0, fired: false });
  const clickTimer = useRef<number>(0);
  useEffect(() => {
    controls(hidden);
    return () => {
      if (hidden) controls(false);
    };
  }, [hidden]);
  function focusMode() {
    S(false);
    dismissFloating();
    change({ immersive: !hidden });
  }
  function tap(e: React.MouseEvent<HTMLDivElement>) {
    if (setting || draft || sel || !!window.getSelection()?.toString()) return;
    window.clearTimeout(clickTimer.current);
    if (e.detail > 1) return;
    const box = e.currentTarget.getBoundingClientRect(),
      ratio = (e.clientX - box.left) / box.width;
    clickTimer.current = window.setTimeout(() => {
      if (!!window.getSelection()?.toString()) return;
      if (
        ((left && !pinnedLeft) || (right && !pinnedRight)) &&
        (ratio < 0.3 || ratio > 0.7)
      ) {
        dismissFloating();
        return;
      }
      if (ratio < 0.3) turn(-1);
      else if (ratio > 0.7) turn(1);
      else focusMode();
    }, 150);
  }
  const preview = useRef(!!book.preview);
  const ref = useRef<HTMLElement>(null),
    cur = useRef(book.pos),
    seq = useRef(0),
    settle = useRef(0),
    dirty = useRef(false);
  const id = book.book_id,
    paged = prefs.mode !== "scroll",
    double = prefs.mode === "double";
  const call = (op: string, a: Data = {}) => api(op, { book_id: id, ...a });
  async function refresh() {
    const all = await Promise.all(
      ["list_notes", "list_highlights", "list_analysis", "list_bookmarks"].map(
        (op) => call(op, { limit: 50000 }),
      ),
    );
    M(all.flatMap((v) => v.items));
  }
  function select() {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) {
      Z(undefined);
      call("selection", { start: 0, end: 0 });
      return;
    }
    const r = selection.getRangeAt(0);
    const offset = (node: Node, n: number) => {
      const block = node.parentElement?.closest<HTMLElement>("[data-x]");
      if (!block) return -1;
      const range = document.createRange();
      range.selectNodeContents(node.parentElement!.closest("p,h3") || block);
      range.setEnd(node, n);
      return Number(block.dataset.x) + length(range.toString());
    };
    const start = offset(r.startContainer, r.startOffset),
      end = offset(r.endContainer, r.endOffset);
    if (start >= 0 && end > start && end <= book.length) {
      Z({ start, end });
      call("selection", { start, end });
    }
  }
  async function add(op: string, data: Data, kind: string) {
    await call(op, data);
    Z(undefined);
    D(undefined);
    if (hidden) focusMode();
    B(true);
    U(kind);
    refresh();
  }
  function decorated(t: string, start: number) {
    const end = start + length(t),
      hits = marks.filter(
        (m) => m.kind === "highlight" && m.start < end && m.end > start,
      );
    if (!hits.length) return t;
    const cuts = Array.from(
      new Set([
        start,
        end,
        ...hits.flatMap((m) => [
          Math.max(start, m.start),
          Math.min(end, m.end),
        ]),
      ]),
    ).sort((a, b) => a - b);
    return cuts.slice(0, -1).map((v, i) => {
      const h = hits.find((m) => m.start <= v && m.end > v);
      return (
        <span
          key={v}
          style={{
            backgroundColor: h?.color || undefined,
            color: h ? "#302e27" : undefined,
          }}
        >
          {Array.from(t)
            .slice(v - start, cuts[i + 1] - start)
            .join("")}
        </span>
      );
    });
  }
  const chapters = () =>
    call("list_chapters", { limit: 50000 }).then((r) =>
      T((old) =>
        old.length === r.items.length &&
        old.every(
          (c, i) =>
            c.start === r.items[i].start && c.title === r.items[i].title,
        )
          ? old
          : r.items,
      ),
    );
  const save = (seconds = 0, visit = false) => {
    dirty.current = false;
    if (preview.current) return;
    return call("set_reading_progress", { start: cur.current, seconds, visit });
  };
  function jump(to: number, visit = true) {
    const x = Math.max(0, Math.min(to, book.length - 1));
    cancelAnimationFrame(slide.current);
    settle.current = Date.now() + 200;
    const ticket = ++seq.current;
    cur.current = x;
    X(x);
    if (visit) {
      preview.current = false;
      save(0, true);
    }
    call("read_range", {
      start: Math.max(0, x - 6500),
      max_characters: 24000,
    }).then((r) => {
      if (ticket === seq.current) C(r);
    });
  }
  const preferenceQueue = useRef(Promise.resolve());
  const revision = useRef(0);
  function change(p: Data) {
    revision.current++;
    P((old) => ({ ...old, ...p }));
    preferenceQueue.current = preferenceQueue.current
      .catch(() => {})
      .then(async () => {
        await api("set_reader_preferences", p);
      });
  }

  useEffect(() => {
    api("get_reader_preferences").then((r) => {
      if (revision.current === 0) P({ ...defaults, ...r.preferences });
    });
    fonts().then(F);
    chapters();
    jump(book.pos, !preview.current);
    const poll = setInterval(async () => {
      const before = revision.current;
      await preferenceQueue.current;
      const v = await api("get_reader_preferences");
      if (before !== revision.current) return;
      P((old) =>
        JSON.stringify(old) ===
        JSON.stringify({ ...defaults, ...v.preferences })
          ? old
          : { ...defaults, ...v.preferences },
      );
    }, 2500);
    let width = window.innerWidth,
      height = window.innerHeight;
    const resize = () => {
      if (width === window.innerWidth && height === window.innerHeight) return;
      width = window.innerWidth;
      height = window.innerHeight;
      R((v) => v + 1);
    };
    window.addEventListener("resize", resize);
    let last = Date.now();
    const activity = () => {
      last = Date.now();
    };
    const watched = ["keydown", "mousedown", "scroll", "focus", "wheel"];
    watched.forEach((k) => window.addEventListener(k, activity, true));
    const timer = setInterval(() => {
      if (document.hasFocus() && !document.hidden && Date.now() - last < 180000)
        save(10);
      else if (dirty.current) save();
    }, 10000);
    const flush = () => {
      if (dirty.current) save();
    };
    window.addEventListener("blur", flush);
    return () => {
      call("selection", { start: 0, end: 0 });
      watched.forEach((k) => window.removeEventListener(k, activity, true));
      window.clearTimeout(clickTimer.current);
      cancelAnimationFrame(slide.current);
      clearInterval(poll);
      clearInterval(timer);
      flush();
      window.removeEventListener("blur", flush);
      window.removeEventListener("resize", resize);
    };
  }, [id]);
  useEffect(() => {
    if (rev) chapters();
    refresh();
  }, [rev]);
  const ch = toc.find((c) => c.start <= pos && c.end > pos) ?? toc.at(-1);
  const lines = useMemo(() => {
    let x = chunk?.start ?? 0;
    const map = new Map(toc.map((c) => [c.start, c.title]));
    const splits = toc
      .map((c) => c.start)
      .filter((n) => n > x && n < chunk?.end);
    return ((chunk?.content as string) || "").split("\n").flatMap((t) => {
      const a = Array.from(t),
        start = x;
      x += a.length + 1;
      const cuts = [
        start,
        ...splits.filter((n) => n > start && n < x - 1),
        x - 1,
      ];
      return cuts.slice(0, -1).map((v, i) => ({
        t: a.slice(v - start, cuts[i + 1] - start).join(""),
        start: v,
        title: map.get(v),
      }));
    });
  }, [chunk, toc]);
  function elements() {
    return Array.from(
      ref.current?.querySelectorAll<HTMLElement>("[data-x]") || [],
    );
  }
  function align() {
    const el = ref.current;
    if (!el || !chunk) return;
    const p = elements()
      .reverse()
      .find((e) => Number(e.dataset.x) <= cur.current);
    if (!p) return;
    settle.current = Date.now() + 120;
    let target = p.offsetLeft;
    if (paged && p.getClientRects().length > 1) {
      const node = p.querySelector("p");
      if (node) {
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        let remaining = cur.current - Number(p.dataset.x);
        while (walker.nextNode()) {
          const v = walker.currentNode as Text;
          if (remaining < length(v.data)) {
            const range = document.createRange();
            const off = Array.from(v.data).slice(0, remaining).join("").length;
            range.setStart(v, off);
            range.setEnd(v, off + 1);
            target =
              range.getBoundingClientRect().left -
              el.getBoundingClientRect().left +
              el.scrollLeft;
            break;
          }
          remaining -= length(v.data);
        }
      }
    }
    if (paged)
      el.scrollLeft = Math.max(
        0,
        Math.floor((target + 2) / (el.clientWidth + 40)) *
          (el.clientWidth + 40),
      );
    else el.scrollTop = p.offsetTop;
  }
  // Toolbars and transient drawers never change the text viewport or its scroll anchor.
  useLayoutEffect(() => {
    cancelAnimationFrame(slide.current);
    align();
  }, [
    chunk,
    prefs.mode,
    prefs.size,
    prefs.width,
    prefs.margin,
    prefs.font,
    prefs.line,
    prefs.spacing,
    prefs.paragraph,
    prefs.indent,
    toc,
    pinnedLeft,
    pinnedRight,
    size,
  ]);
  useEffect(() => {
    if (left && !search)
      document
        .querySelector(".reader .toc-drawer .active-chapter")
        ?.scrollIntoView({ block: "nearest" });
  }, [left, search, ch?.start]);
  function scroll() {
    const el = ref.current;
    if (!el || Date.now() < settle.current || !chunk) return;
    const r = el.getBoundingClientRect();
    const p = elements().find((e) => {
      return Array.from(e.getClientRects()).some((box) =>
        paged
          ? box.right > r.left + 2 && box.left < r.right
          : box.bottom > r.top + 3,
      );
    });
    if (!p) return;
    const end = paged
      ? el.scrollWidth - el.scrollLeft - el.clientWidth < 4
      : el.scrollHeight - el.scrollTop - el.clientHeight < 4;
    const first = paged ? el.scrollLeft < 2 : el.scrollTop < 2;
    let x = Number(p.dataset.x);
    if (paged && p.getClientRects().length > 1) {
      const node = p.querySelector("p");
      if (node) {
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        const test = document.createRange();
        while (walker.nextNode()) {
          const v = walker.currentNode as Text;
          let lo = 0,
            hi = v.length;
          while (lo < hi) {
            const mid = Math.floor((lo + hi) / 2);
            test.setStart(v, mid);
            test.setEnd(v, mid + 1);
            if (test.getBoundingClientRect().right <= r.left) lo = mid + 1;
            else hi = mid;
          }
          x += length(v.data.slice(0, lo));
          if (lo < v.length) break;
        }
      }
    }
    if (end && chunk.end === book.length) x = book.length;
    preview.current = false;
    cur.current = x;
    X(x);
    dirty.current = true;
    if ((end && chunk.has_more) || (first && chunk.start > 0)) jump(x, false);
  }
  useEffect(() => {
    if (!dirty.current) return;
    const t = setTimeout(() => save(), 600);
    return () => clearTimeout(t);
  }, [pos]);
  function turn(dir: number) {
    const el = ref.current;
    if (!el) return;
    settle.current = 0;
    if (!paged) {
      const top = dir * (el.clientHeight - 52);
      if (reduced()) {
        el.scrollTop += top;
        scroll();
      } else el.scrollBy({ top, behavior: "smooth" });
      return;
    }
    cancelAnimationFrame(slide.current);
    const from = el.scrollLeft,
      step = el.clientWidth + 40;
    const to = Math.min(
      el.scrollWidth - el.clientWidth,
      Math.max(0, (Math.round(from / step) + dir) * step),
    );
    if (from === to) return;
    if (reduced()) {
      el.scrollLeft = to;
      scroll();
      return;
    }
    const start = performance.now();
    settle.current = Infinity;
    function animate(time: number) {
      const t = Math.max(0, Math.min(1, (time - start) / 218));
      el!.scrollLeft = from + (to - from) * (1 - Math.pow(1 - t, 3));
      if (t < 1) slide.current = requestAnimationFrame(animate);
      else {
        settle.current = 0;
        scroll();
      }
    }
    slide.current = requestAnimationFrame(animate);
  }
  useEffect(() => {
    const el = ref.current;
    const swipe = (e: WheelEvent) => {
      if (e.ctrlKey || (!paged && Math.abs(e.deltaX) <= Math.abs(e.deltaY)))
        return;
      e.preventDefault();
      const w = wheel.current;
      const now = Date.now(),
        delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (now - w.last > 155 || w.sum * delta < 0) {
        w.sum = 0;
        w.fired = false;
      }
      w.last = now;
      w.sum += delta * (e.deltaMode === 1 ? 32 : 1);
      if (!w.fired && Math.abs(w.sum) > 36) {
        w.fired = true;
        turn(Math.sign(w.sum));
      }
    };
    el?.addEventListener("wheel", swipe, { passive: false });
    const f = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).matches?.("input,select,textarea")) return;
      if (
        e.key.toLowerCase() === "i" &&
        !e.metaKey &&
        !e.altKey &&
        !e.ctrlKey
      ) {
        focusMode();
        return;
      }
      if (e.key.toLowerCase() === "m" && !e.metaKey && !e.ctrlKey) {
        change({
          mode:
            prefs.mode === "scroll"
              ? "page"
              : paged && !double
                ? "double"
                : "scroll",
        });
        return;
      }
      if (
        ["ArrowRight", "ArrowLeft", " ", "PageDown", "PageUp"].includes(e.key)
      ) {
        e.preventDefault();
        turn(["ArrowLeft", "PageUp"].includes(e.key) || e.shiftKey ? -1 : 1);
      }
      if (e.key === "Escape") {
        if (setting) S(false);
        else if (draft) D(undefined);
        else if (edit) E(undefined);
        else if (sel) Z(undefined);
        else if ((left && !pinnedLeft) || (right && !pinnedRight))
          dismissFloating();
        else if (hidden) focusMode();
        else close();
      }
      if (e.metaKey && e.key === "f") {
        e.preventDefault();
        if (hidden) focusMode();
        L(true);
        A(true);
      }
      if (e.metaKey && e.key === "b") toggleRail("left");
    };
    window.addEventListener("keydown", f);
    return () => {
      el?.removeEventListener("wheel", swipe);
      window.removeEventListener("keydown", f);
    };
  });
  const [paper, ink] = themes[prefs.theme] || themes.paper;
  return (
    <main
      className={"reader " + (hidden ? "immersed" : "")}
      data-occluded={occluded || undefined}
      style={{
        background: prefs.background || paper,
        color: prefs.color || ink,
      }}
    >
      <div className="chrome top-chrome">
        <div
          inert={!hidden}
          style={{ paddingLeft: pinnedLeft ? 258 : 32 }}
          className="running-head"
          data-tauri-drag-region=""
        >
          <button title="显示工具栏 · I" onClick={focusMode}>
            {ch?.title || book.title}
          </button>
        </div>
        <header inert={hidden} data-tauri-drag-region="">
          <button onClick={close}>
            <ChevronLeft />
            书库
          </button>
          <button onClick={() => toggleRail("left")} title="目录">
            <PanelLeft />
          </button>
          <div
            className="grow truncate text-center text-sm"
            data-tauri-drag-region=""
          >
            {book.title}　·　{ch?.title}
          </div>
          <button
            title="搜索"
            onClick={() => {
              L(true);
              A(!search);
            }}
          >
            <Search />
          </button>
          <button
            title={
              guard
                ? "防剧透已开启，点击授权 AI 阅读全书"
                : "AI 可读全书，点击开启防剧透"
            }
            className={guard ? "active" : ""}
            onClick={async () => {
              await call("update_book", { guarded: !guard });
              G(!guard);
            }}
          >
            <ShieldCheck />
          </button>
          <button
            title="添加书签"
            onClick={() =>
              add(
                "create_bookmark",
                { start: pos, text: ch?.title || book.title },
                "bookmark",
              )
            }
          >
            <Bookmark />
          </button>
          <button title="批注与分析" onClick={() => toggleRail("right")}>
            <MessageSquareText />
          </button>
          <button title="排版" onClick={() => S(!setting)}>
            <Type />
          </button>
          <button title="收起工具栏 · I" onClick={focusMode}>
            <PanelTopClose />
          </button>
          <button
            title="全屏"
            onClick={async () => win.setFullscreen(!(await win.isFullscreen()))}
          >
            <Maximize />
          </button>
        </header>
      </div>
      <div className="relative flex grow min-h-0">
        <div
          inert={!left}
          className={
            "rail toc-drawer " +
            (left ? "shown " : "") +
            (pinnedLeft ? "pinned" : "")
          }
          style={{ backgroundColor: prefs.background || paper }}
        >
          <div className="row rail-title">
            <b className="grow">{search ? "书内搜索" : "章节目录"}</b>
            {!search && (
              <button title="修改章节" onClick={() => E({ ...ch })}>
                <Edit3 />
              </button>
            )}
            <button
              title={pinnedLeft ? "取消固定目录" : "固定目录"}
              className={pinnedLeft ? "active" : ""}
              onClick={() => reflow(() => change({ pin_toc: !prefs.pin_toc }))}
            >
              <Pin />
            </button>
            <button title="关闭目录" onClick={() => toggleRail("left")}>
              <CloseIcon />
            </button>
          </div>
          {search && left ? (
            <>
              <input
                autoFocus
                placeholder="书内搜索 · 回车"
                value={query}
                onChange={(e) => Q(e.target.value)}
                onKeyDown={async (e) => {
                  if (e.key === "Enter" && query)
                    H(
                      (
                        await call("search_book", {
                          query,
                          context: 22,
                          limit: 100,
                        })
                      ).items,
                    );
                }}
              />
              <button onClick={() => A(false)}>返回目录</button>
              {results.map((r) => (
                <button
                  key={r.start}
                  className="nav"
                  onClick={() => {
                    jump(r.start);
                    if (!pinnedLeft) L(false);
                  }}
                >
                  {r.content}
                </button>
              ))}
            </>
          ) : (
            <>
              {toc.map((c) => (
                <button
                  key={c.start}
                  onClick={() => {
                    jump(c.start);
                    if (!pinnedLeft) L(false);
                  }}
                  className={"nav " + (ch === c ? "active active-chapter" : "")}
                >
                  {c.title}
                </button>
              ))}
            </>
          )}
        </div>
        <div
          className="flex flex-col grow min-w-0 text-pane"
          onClick={() => S(false)}
        >
          <div
            className="grow min-h-0 flex justify-center reading-surface"
            onClick={tap}
            style={{
              padding:
                (paged ? 6 : Math.min(prefs.margin, 38)) +
                "px " +
                prefs.margin +
                "px 6px",
            }}
          >
            <article
              ref={ref}
              onMouseUp={select}
              onScroll={scroll}
              style={{
                position: "relative",
                width: "100%",
                maxWidth: prefs.width * (double ? 2 : 1),
                fontFamily: '"' + prefs.font + '",serif',
                fontSize: prefs.size,
                lineHeight: prefs.line,
                letterSpacing: prefs.spacing,
                textIndent: prefs.indent + "em",
                columnCount: paged ? (double ? 2 : 1) : undefined,
                columnFill: "auto",
                columnGap: 40,
                overflowX: "hidden",
                overflowY: paged ? "hidden" : "auto",
                scrollbarWidth: "none",
              }}
            >
              {lines.map(
                ({ t, start, title }) =>
                  t && (
                    <div
                      key={start}
                      data-x={start}
                      className={paged && title ? "chapter-start" : undefined}
                      style={{ marginBottom: prefs.paragraph }}
                    >
                      {title && (
                        <h3>{t === title ? decorated(t, start) : title}</h3>
                      )}
                      {t !== title && <p>{decorated(t, start)}</p>}
                    </div>
                  ),
              )}
            </article>
          </div>
          <div className="chrome bottom-chrome">
            <div inert={!hidden} className="running-foot">
              <button title="显示工具栏 · I" onClick={focusMode}>
                {Math.floor((pos * 100) / book.length)}%
              </button>
            </div>
            <footer inert={hidden} className="navigation">
              <div className="seg" title="阅读方式 · M 切换">
                {["滚动", "单页", "双页"].map((label, i) => (
                  <button
                    className={
                      prefs.mode === ["scroll", "page", "double"][i] ? "on" : ""
                    }
                    key={label}
                    onClick={() =>
                      change({ mode: ["scroll", "page", "double"][i] })
                    }
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button
                title="上一章"
                disabled={!ch || ch.chapter === 1}
                onClick={() => jump(toc[ch!.chapter - 2].start)}
              >
                <ChevronsLeft />
              </button>
              <button title="上一页" onClick={() => turn(-1)}>
                <ChevronLeft />
              </button>
              <input
                title="拖动跳转"
                aria-label="阅读进度"
                type="range"
                min={0}
                max={book.length - 1}
                value={seeking ?? pos}
                onChange={(e) => seek(+e.target.value)}
                onPointerUp={(e) => {
                  jump(+e.currentTarget.value);
                  seek(undefined);
                  e.currentTarget.blur();
                }}
                onKeyUp={(e) => {
                  jump(+e.currentTarget.value);
                  seek(undefined);
                }}
              />
              <span>{Math.floor(((seeking ?? pos) * 100) / book.length)}%</span>
              <button title="下一页" onClick={() => turn(1)}>
                <ChevronRight />
              </button>
              <button
                title="下一章"
                disabled={!ch || ch.chapter === toc.length}
                onClick={() => jump(toc[ch!.chapter].start)}
              >
                <ChevronsRight />
              </button>
              <button
                title="收起工具栏 · I"
                className="quiet"
                onClick={focusMode}
              >
                沉浸
              </button>
            </footer>
          </div>
        </div>
        <div
          inert={!right}
          className={
            "rail annotations " +
            (right ? "shown " : "") +
            (pinnedRight ? "pinned" : "")
          }
          style={{ backgroundColor: prefs.background || paper }}
        >
          <div className="row rail-title">
            <b className="grow">批注与分析</b>
            {window.innerWidth > 990 && (
              <button
                title={pinnedRight ? "取消固定批注" : "固定批注"}
                className={pinnedRight ? "active" : ""}
                onClick={() =>
                  reflow(() => change({ pin_notes: !prefs.pin_notes }))
                }
              >
                <Pin />
              </button>
            )}
            <button title="关闭批注" onClick={() => toggleRail("right")}>
              <CloseIcon />
            </button>
          </div>
          <div className="seg">
            {["note", "highlight", "bookmark", "analysis"].map((k, i) => (
              <button
                key={k}
                className={tab === k ? "on" : ""}
                onClick={() => U(k)}
              >
                {["笔记", "高亮", "书签", "分析"][i]}
              </button>
            ))}
          </div>
          {tab === "note" && (
            <button onClick={() => D({ start: pos, text: "" })}>
              添加批注
            </button>
          )}
          {marks
            .filter((m) => m.kind === tab)
            .map((m) => (
              <div key={m.id} className="annotation">
                <button
                  onClick={() => {
                    jump(m.start);
                    if (!pinnedRight) B(false);
                  }}
                >
                  <small>
                    {m.actor === "human" ? "我的标注" : m.actor}　·　{m.start}
                  </small>
                  {m.quote && (
                    <blockquote
                      style={{
                        borderColor:
                          m.kind === "highlight" ? m.color : undefined,
                      }}
                    >
                      {m.quote}
                    </blockquote>
                  )}
                  <p>{m.text}</p>
                  {m.model && (
                    <small>
                      {m.model} · {new Date(m.stamp).toLocaleDateString()}
                    </small>
                  )}
                </button>
                <div className="row justify-end">
                  {m.kind === "note" && (
                    <button title="修改" onClick={() => D(m)}>
                      <Pencil />
                    </button>
                  )}
                  <button
                    title="删除"
                    onClick={() => D({ ...m, remove: true })}
                  >
                    <Trash2 />
                  </button>
                </div>
              </div>
            ))}
          {!marks.some((m) => m.kind === tab) && (
            <small className="p-3">
              {tab === "analysis"
                ? "Agent 通过 save_analysis 添加的分析会显示在这里。"
                : "选中文字可添加高亮或笔记，点击顶部书签可记录当前位置。"}
            </small>
          )}
        </div>
      </div>
      {sel && (
        <div className="selection row" onMouseDown={(e) => e.preventDefault()}>
          {["#f9df89", "#b6dfbf", "#a9d7f5", "#f7bcb6"].map((color) => (
            <button
              key={color}
              title="高亮"
              style={{ backgroundColor: color }}
              onClick={() =>
                add("create_highlight", { ...sel, color }, "highlight")
              }
            />
          ))}
          <button onClick={() => D({ ...sel, text: "" })}>写笔记</button>
          <button onClick={() => Z(undefined)}>关闭</button>
        </div>
      )}
      {draft && (
        <div className="shade" onMouseDown={() => D(undefined)}>
          <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
            <h3>{draft.remove ? "确认删除此标注？" : "批注"}</h3>
            {!draft.remove && (
              <textarea
                rows={6}
                autoFocus
                value={draft.text}
                onChange={(e) => D({ ...draft, text: e.target.value })}
              />
            )}
            <button
              className="primary"
              onClick={() =>
                add(
                  draft.remove
                    ? "delete_mark"
                    : draft.id
                      ? "update_note"
                      : "create_note",
                  { ...draft, confirm: true },
                  draft.kind || "note",
                )
              }
            >
              {draft.remove ? "确认删除" : "保存"}
            </button>
            <button onClick={() => D(undefined)}>取消</button>
          </div>
        </div>
      )}
      {setting && (
        <div className="popover">
          <div className="seg">
            {["连续", "分页", "双页"].map((t, i) => (
              <button
                className={
                  "grow " +
                  (prefs.mode === ["scroll", "page", "double"][i] ? "on" : "")
                }
                key={t}
                onClick={() =>
                  change({ mode: ["scroll", "page", "double"][i] })
                }
              >
                {t}
              </button>
            ))}
          </div>
          <label>
            字体
            <select
              value={prefs.font}
              onChange={(e) => change({ font: e.target.value })}
            >
              {Array.from(
                new Set([
                  "Songti SC",
                  "PingFang SC",
                  "Kaiti SC",
                  "LXGW WenKai",
                  ...faces,
                ]),
              ).map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </label>
          {Object.entries({
            size: ["字号", 14, 42, 1],
            line: ["行距", 1.2, 2.8, 0.05],
            spacing: ["字间距", 0, 6, 0.1],
            paragraph: ["段间距", 0, 48, 1],
            width: ["页宽", 340, 1200, 10],
            indent: ["缩进", 0, 4, 1],
            margin: ["边距", 8, 120, 2],
          }).map(([k, [label, min, max, step]]) => (
            <label key={k}>
              {label}
              <input
                type="range"
                min={min}
                max={max}
                step={step}
                value={prefs[k]}
                onChange={(e) => change({ [k]: +e.target.value })}
              />
              <output>{prefs[k]}</output>
            </label>
          ))}
          <div className="row justify-between">
            {Object.keys(themes).map((k, i) => (
              <button
                key={k}
                title={["白色", "暖纸", "浅绿", "深色", "OLED"][i]}
                style={{
                  background: themes[k][0],
                  color: themes[k][1],
                  border: "1px solid #8885",
                  borderRadius: "50%",
                  height: 36,
                  width: 36,
                  outline: prefs.theme === k ? "2px solid var(--main)" : "",
                }}
                onClick={() => change({ theme: k, background: "", color: "" })}
              >
                文
              </button>
            ))}
          </div>
          <div className="row justify-between">
            {["background", "color"].map((k, i) => (
              <label key={k}>
                {i ? "文字" : "背景"}
                <input
                  type="color"
                  value={prefs[k] || themes[prefs.theme][i]}
                  onChange={(e) => change({ [k]: e.target.value })}
                />
              </label>
            ))}
          </div>
        </div>
      )}
      {edit && (
        <div className="shade" onClick={() => E(undefined)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>修正目录</h3>
            <label>
              起始字符
              <input
                type="number"
                value={edit.start}
                onChange={(e) => E({ ...edit, start: +e.target.value })}
              />
            </label>
            <input
              value={edit.title}
              onChange={(e) => E({ ...edit, title: e.target.value })}
            />
            <small>更换位置可新建章节，清空标题可并入上一章。</small>
            <button
              className="primary"
              onClick={async () => {
                await call("edit_chapter", {
                  title: edit.title,
                  start: edit.start,
                });
                chapters();
                E(undefined);
              }}
            >
              保存
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
