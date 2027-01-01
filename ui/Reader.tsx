import { bookTitle } from "./bookTitle";
import { pageTurn, Turn } from "./pageTurn";
import Footnote from "./Footnote";
import { noteGroups } from "./endnotes";
import { richLine, headingStyle, Detail, EpubDetail, Part } from "./Epub";
import { flushSync } from "react-dom";
import { useState, useEffect, useRef, useLayoutEffect, useMemo } from "react";
import {
  Pin,
  Images,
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
  ChevronDown,
  Edit3,
} from "lucide-react";
import {
  controls,
  Data,
  api,
  localRead,
  win,
  defaults,
  readerColors,
  isDark,
} from "./api";
import ReaderSettings, { fontStyle } from "./ReaderSettings";
import { zoomKey, minSize, maxSize } from "./zoom";
const length = (v: string) => Array.from(v).length;
export function Opening({
  book,
  close,
  error,
  retry,
}: {
  book: Data;
  close: () => void;
  error: string;
  retry: () => void;
}) {
  return (
    <div className="book-opening">
      <strong>{bookTitle(book)}</strong>
      <span role="status">{error || "正在打开图书…"}</span>
      <div className="row">
        <button onClick={close}>返回书库</button>
        {error && (
          <button className="primary" onClick={retry}>
            重试
          </button>
        )}
      </div>
    </div>
  );
}

export default function Reader({
  book,
  close,
  rev,
  showImages,
  initialPrefs,
  hidden,
  hide,
}: {
  initialPrefs: Data;
  hidden: boolean;
  hide: (hidden: boolean) => void;
  showImages?: (pos: number, prefs: Data) => void;
  rev: number;
  book: Data;
  close: () => void;
}) {
  const [left, L] = useState(false),
    [setting, S] = useState(false),
    [prefs, P] = useState<Data>({ ...defaults, ...initialPrefs }),
    [toc, T] = useState<Data[]>([]),
    [chunk, C] = useState<Data>(),
    [pos, X] = useState(book.pos),
    [edit, E] = useState<Data>(),
    [size, R] = useState(0);
  const [query, Q] = useState(""),
    [results, H] = useState<Data[]>([]),
    [search, A] = useState(false);
  const [readError, setReadError] = useState("");
  const [marks, M] = useState<Data[]>([]),
    [right, B] = useState(false),
    [tab, U] = useState("note"),
    [draft, D] = useState<Data>(),
    [sel, Z] = useState<Data>(),
    [guard, G] = useState(book.guarded);
  const [seeking, seek] = useState<number>();
  const [detail, showDetail] = useState<Detail>();
  const [peek, setPeek] = useState(false);
  const quiet = hidden && !peek && !setting;
  const [feedback, setFeedback] = useState(false);
  const feedbackTimer = useRef(0);
  const [hoverAt, setHoverAt] = useState<number>();
  const previewAt = seeking ?? hoverAt;
  const previewChapter =
    previewAt == null
      ? null
      : toc.find((c) => c.start <= previewAt && c.end > previewAt);
  const sizeRef = useRef(defaults.size);
  sizeRef.current = prefs.size;
  function resize(step: number) {
    const value =
      step === 0
        ? defaults.size
        : Math.min(maxSize, Math.max(minSize, sizeRef.current + step));
    sizeRef.current = value;
    change({ size: value });
    window.clearTimeout(feedbackTimer.current);
    setFeedback(!setting);
    feedbackTimer.current = window.setTimeout(() => setFeedback(false), 1000);
  }
  useEffect(
    () => () => {
      window.clearTimeout(feedbackTimer.current);
    },
    [],
  );
  // Peek at the controls from either edge without changing the saved reading mode.
  useEffect(() => {
    if (!hidden || detail) {
      setPeek(false);
      return;
    }
    let timer = 0;
    function leave() {
      if (!timer)
        timer = window.setTimeout(() => {
          setPeek(false);
          timer = 0;
        }, 230);
    }
    function move(e: PointerEvent) {
      if (e.pointerType !== "mouse" || e.buttons || detail) return;
      const edge = Math.min(e.clientY, window.innerHeight - e.clientY);
      if (
        edge <= 14 ||
        (e.target as Element).closest?.(".chrome,.reader-settings")
      ) {
        clearTimeout(timer);
        timer = 0;
        if (edge <= 14) setPeek(true);
      } else leave();
    }
    window.addEventListener("pointermove", move);
    document.documentElement.addEventListener("pointerleave", leave);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", leave);
    };
  }, [hidden, detail]);
  const pinnedLeft = !!prefs.pin_toc && left;
  const pinnedRight = !!prefs.pin_notes && right && window.innerWidth > 990;
  const motion = useRef<Turn | null>(null);
  type Location = {
    pos: number;
    origin: number;
    mode: string;
    width: number;
    height: number;
    left: number;
    top: number;
  };
  const [trail, setTrail] = useState<Location[]>([]);
  const returning = useRef<Location | null>(null);
  const [target, setTarget] = useState<number>();
  const [layoutError, setLayoutError] = useState(false);
  const drag = useRef<{
    id: number;
    x: number;
    dir: number;
    bottom: boolean;
    amount: number;
    motion?: Turn;
  } | null>(null);
  const swallowClick = useRef(0);
  useEffect(() => {
    if (target === undefined) return;
    const timer = setTimeout(() => setTarget(undefined), 1800);
    return () => clearTimeout(timer);
  }, [target]);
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
  useLayoutEffect(() => {
    controls(quiet);
  }, [quiet]);
  function toggleSettings() {
    setFeedback(false);
    if (!setting) dismissFloating();
    S(!setting);
  }
  function focusMode() {
    setPeek(false);
    setHoverAt(undefined);
    S(false);
    dismissFloating();
    hide(!hidden);
  }
  function tap(e: React.MouseEvent<HTMLDivElement>) {
    if (
      setting ||
      draft ||
      sel ||
      detail ||
      Date.now() < swallowClick.current ||
      !!window.getSelection()?.toString()
    )
      return;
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
  function follow(to: number) {
    const el = ref.current!;
    const location = {
      pos: cur.current,
      origin: chunk!.start,
      mode: prefs.mode,
      width: el.clientWidth,
      height: el.clientHeight,
      left: el.scrollLeft,
      top: el.scrollTop,
    };
    setTrail((t) => [...t.slice(-29), location]);
    showDetail(undefined);
    setTarget(to);
    jump(to);
  }
  function back() {
    if (!trail.length) return;
    const to = trail[trail.length - 1];
    setTrail((t) => t.slice(0, -1));
    setTarget(to.pos);
    jump(to.pos, true, to);
  }
  function activate(part: Part | Detail, anchor?: HTMLElement, label = "") {
    window.clearTimeout(clickTimer.current);
    if ("src" in part) {
      showDetail(part);
      return;
    }
    if (part.kind === "external" && part.url)
      showDetail({ kind: "external", url: part.url });
    else if (part.kind === "note" && part.target != null) {
      if (anchor)
        showDetail({ kind: "note", target: part.target, anchor, label });
      else follow(part.target);
    } else if (part.kind === "link" && part.target != null) follow(part.target);
  }
  const layout: Part[] = chunk?.layout ?? [];
  function decorated(t: string, start: number) {
    const end = start + length(t);
    const hits = marks.filter(
      (m) => m.kind === "highlight" && m.start < end && m.end > start,
    );
    if (!hits.length && !layout.length) return t;
    return richLine(
      t,
      start,
      id,
      layout,
      hits,
      activate,
      notes.entries.has(start),
    );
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
  function jump(to: number, visit = true, restore?: Location) {
    const x = Math.max(0, Math.min(to, book.length - 1));
    motion.current?.stop(false);
    motion.current = null;
    settle.current = Date.now() + 200;
    const ticket = ++seq.current;
    setReadError("");
    cur.current = x;
    X(x);
    if (visit) {
      preview.current = false;
      save(0, true);
    }
    const args = {
      book_id: id,
      start: restore?.origin ?? Math.max(0, x - 6500),
      max_characters: 24000,
    };
    const read =
      book.format === "epub" && !layoutError
        ? localRead("read_range", { ...args, include_layout: true }).catch(
            (error) => {
              if (ticket !== seq.current) throw error;
              setLayoutError(true);
              return localRead("read_range", args);
            },
          )
        : localRead("read_range", args);
    read
      .then((r) => {
        if (ticket === seq.current) {
          returning.current = restore ?? null;
          C(r);
        }
      })
      .catch((error) => {
        if (ticket !== seq.current) return;
        if (chunk) throw error;
        setReadError("暂时无法读取正文");
      });
  }
  const preferenceQueue = useRef(Promise.resolve());
  const revision = useRef(0);
  const scrollAnchor = useRef<{ node: HTMLElement; fraction: number } | null>(
    null,
  );
  function change(p: Data) {
    // Preserve the visible part of a long paragraph while adjusting typography.
    if (
      !paged &&
      ref.current &&
      [
        "font",
        "weight",
        "size",
        "line",
        "spacing",
        "paragraph",
        "width",
        "margin",
        "bottom_margin",
        "indent",
      ].some((k) => k in p)
    ) {
      const top = ref.current.scrollTop;
      const node = elements().find((e) => e.offsetTop + e.offsetHeight > top);
      if (node)
        scrollAnchor.current = {
          node,
          fraction: (top - node.offsetTop) / Math.max(1, node.offsetHeight),
        };
    }
    revision.current++;
    P((old) => ({ ...old, ...p }));
    preferenceQueue.current = preferenceQueue.current
      .catch(() => {})
      .then(async () => {
        await api("set_reader_preferences", p);
      });
  }

  useEffect(() => {
    // Only a live CLI/MCP change should override this session's toolbar state.
    let remoteImmersive = initialPrefs.immersive;
    chapters();
    jump(book.pos, !preview.current);
    const poll = setInterval(async () => {
      const before = revision.current;
      await preferenceQueue.current;
      const v = await api("get_reader_preferences");
      if (before !== revision.current) return;
      if (v.preferences?.immersive !== remoteImmersive) {
        remoteImmersive = v.preferences?.immersive;
        hide(!!remoteImmersive);
      }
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
      motion.current?.stop(false);
      motion.current = null;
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
    const headings = new Map<number, Part["heading"]>();
    for (const part of (chunk?.layout || []) as Part[]) {
      if (part.heading) headings.set(part.start, part.heading);
    }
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
        heading: headings.get(v),
      }));
    });
  }, [chunk, toc]);
  const notes = useMemo(
    () => noteGroups(lines, chunk?.layout ?? []),
    [lines, chunk],
  );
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
    // Leave the last verso empty instead of overlapping the previous spread.
    el.classList.remove("pad-spread");
    if (
      double &&
      el.scrollWidth > el.clientWidth &&
      Math.round((2 * (el.scrollWidth + 40)) / (el.clientWidth + 40)) % 2 === 1
    )
      el.classList.add("pad-spread");
    const saved = returning.current;
    returning.current = null;
    if (
      saved &&
      saved.mode === prefs.mode &&
      saved.width === el.clientWidth &&
      saved.height === el.clientHeight
    ) {
      el.scrollLeft = saved.left;
      el.scrollTop = saved.top;
      return;
    }
    const anchor = scrollAnchor.current;
    scrollAnchor.current = null;
    if (!paged && anchor?.node.isConnected) {
      el.scrollTop =
        anchor.node.offsetTop + anchor.fraction * anchor.node.offsetHeight;
      return;
    }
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
  const aligned = useRef<{ top: number; left: number } | null>(null);
  // Toolbars and transient drawers never change the text viewport or its scroll anchor.
  useLayoutEffect(() => {
    motion.current?.stop(false);
    motion.current = null;
    align();
    const el = ref.current;
    aligned.current = el ? { top: el.scrollTop, left: el.scrollLeft } : null;
  }, [
    chunk,
    prefs.mode,
    prefs.size,
    prefs.width,
    prefs.margin,
    prefs.bottom_margin,
    prefs.font,
    prefs.weight,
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
    // WebKit may deliver the scroll event after the jump has settled. A target
    // near the end can be clamped to the last viewport without finishing the book.
    if (
      aligned.current?.top === el.scrollTop &&
      aligned.current.left === el.scrollLeft
    )
      return;
    aligned.current = null;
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
  function turn(
    dir: number,
    interactive = false,
    bottom = true,
  ): Turn | undefined {
    const el = ref.current;
    if (!el) return;
    motion.current?.stop();
    motion.current = null;
    settle.current = 0;
    const instant = reduced() || prefs.turn === "none";
    if (!paged) {
      const top = dir * (el.clientHeight - 52);
      if (instant) {
        el.scrollTop += top;
        scroll();
      } else el.scrollBy({ top, behavior: "smooth" });
      return;
    }
    const from = el.scrollLeft,
      step = el.clientWidth + 40;
    const to = Math.min(
      el.scrollWidth - el.clientWidth,
      Math.max(0, (Math.round(from / step) + dir) * step),
    );
    if (from === to) return;
    if (instant) {
      el.scrollLeft = to;
      scroll();
      return;
    }
    settle.current = Infinity;
    const anim = pageTurn(
      el,
      to,
      prefs.turn,
      double,
      background,
      (commit) => {
        motion.current = null;
        settle.current = commit ? 0 : Date.now() + 80;
        if (commit) scroll();
      },
      bottom,
    );
    motion.current = anim;
    if (!interactive) anim.play();
    return anim;
  }
  function grab(e: React.PointerEvent<HTMLDivElement>) {
    if (
      !paged ||
      prefs.turn !== "curl" ||
      reduced() ||
      e.button !== 0 ||
      !e.isPrimary ||
      setting ||
      sel ||
      motion.current
    )
      return;
    if ((e.target as Element).closest("a,button")) return;
    const box = ref.current!.getBoundingClientRect();
    const dir =
      e.clientX >= box.right - 10 ? 1 : e.clientX <= box.left + 10 ? -1 : 0;
    if (!dir) return;
    drag.current = {
      dir,
      id: e.pointerId,
      x: e.clientX,
      bottom: e.clientY > box.top + box.height / 2,
      amount: 0,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function pull(e: React.PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const distance = (d.x - e.clientX) * d.dir;
    if (!d.motion && distance < 6) return;
    if (!d.motion) d.motion = turn(d.dir, true, d.bottom);
    d.amount = Math.min(
      1,
      Math.max(0, distance / (ref.current!.clientWidth * 0.72)),
    );
    d.motion?.scrub(d.amount);
  }
  function release(e: React.PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (d.motion) {
      swallowClick.current = Date.now() + 250;
      d.motion.play(e.type === "pointerup" && d.amount >= 0.24);
    }
  }
  useEffect(() => {
    const el = ref.current;
    const swipe = (e: WheelEvent) => {
      if (detail || drag.current) return;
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
      if (detail || drag.current || e.defaultPrevented || e.isComposing) return;
      const editing = (e.target as Element).closest?.(
        "textarea,input:not([type=range]),[contenteditable=true]",
      );
      if (!draft && !edit && !editing) {
        const zoom = zoomKey(e);
        if (zoom !== undefined) {
          e.preventDefault();
          resize(zoom);
          return;
        }
        if (e.metaKey && !e.altKey && !e.ctrlKey && e.key === ",") {
          e.preventDefault();
          toggleSettings();
          return;
        }
      }
      if (e.key === "Escape" && setting) {
        e.preventDefault();
        S(false);
        return;
      }
      if (editing && e.key !== "Escape") return;
      if (
        trail.length &&
        ((e.metaKey && e.key === "[") || (e.altKey && e.key === "ArrowLeft"))
      ) {
        e.preventDefault();
        back();
        return;
      }
      if (
        e.key === " " &&
        (e.target as HTMLElement).matches?.("button:focus-visible")
      )
        return;
      if (
        e.key !== "Escape" &&
        (e.target as HTMLElement).matches?.("input,select,textarea")
      )
        return;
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
        if (draft) D(undefined);
        else if (edit) E(undefined);
        else if (sel) Z(undefined);
        else if ((left && !pinnedLeft) || (right && !pinnedRight))
          dismissFloating();
        else if (hidden) focusMode();
        else close();
      }
      if (e.metaKey && e.key === "f") {
        e.preventDefault();
        S(false);
        if (hidden) focusMode();
        L(true);
        A(true);
      }
      if (e.metaKey && e.key === "b") {
        e.preventDefault();
        S(false);
        A(false);
        toggleRail("left");
      }
    };
    window.addEventListener("keydown", f);
    return () => {
      el?.removeEventListener("wheel", swipe);
      window.removeEventListener("keydown", f);
    };
  });
  const { paper: background, ink } = readerColors(prefs);
  const footer = Math.min(prefs.bottom_margin, 54);
  return (
    <main
      className={"reader " + (hidden ? "immersed" : "")}
      data-occluded={occluded || undefined}
      data-dark={isDark(background) || undefined}
      onClickCapture={(e) => {
        if (
          setting &&
          !(e.target as Element).closest(
            ".reader-settings,[aria-controls=reader-settings]",
          )
        )
          S(false);
      }}
      style={
        {
          background,
          color: ink,
          "--reader-paper": background,
        } as React.CSSProperties
      }
    >
      <div className="chrome top-chrome">
        <div
          inert={!quiet}
          style={{ paddingLeft: pinnedLeft ? 258 : 32 }}
          className="running-head"
          data-tauri-drag-region=""
        >
          <button title="显示工具栏 · I" onClick={focusMode}>
            {ch?.title || bookTitle(book)}
          </button>
        </div>
        <header inert={quiet} data-tauri-drag-region="">
          <button onClick={close}>
            <ChevronLeft />
            书库
          </button>
          <button onClick={() => toggleRail("left")} title="目录">
            <PanelLeft />
          </button>
          <div className="reader-title" data-tauri-drag-region="">
            <button
              title={book.title + (ch ? " · " + ch.title : "")}
              aria-label="查看当前章节目录"
              onClick={() => {
                A(false);
                if (!left || !search) toggleRail("left");
              }}
            >
              <span>{bookTitle(book)}</span>
              {ch && (
                <>
                  <i>·</i>
                  <strong>{ch.title}</strong>
                </>
              )}
              <ChevronDown />
            </button>
          </div>
          {showImages && (
            <button
              title="漫画阅读"
              onClick={() => showImages(cur.current, prefs)}
            >
              <Images />
            </button>
          )}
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
          <button
            className={"type-trigger" + (setting ? " active" : "")}
            title="排版"
            aria-label="排版"
            aria-expanded={setting}
            aria-controls="reader-settings"
            onClick={toggleSettings}
          >
            Aa
          </button>
          <button
            title={hidden ? "保持显示工具栏 · I" : "收起工具栏 · I"}
            onClick={focusMode}
          >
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
          style={{ backgroundColor: background }}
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
          {!chunk && (
            <Opening
              book={book}
              close={close}
              error={readError}
              retry={() => jump(pos, false)}
            />
          )}
          <div
            className="grow min-h-0 flex justify-center reading-surface"
            onPointerDown={grab}
            onPointerMove={pull}
            onPointerUp={release}
            onPointerCancel={release}
            onLostPointerCapture={release}
            onClick={tap}
            style={{
              display: chunk ? undefined : "none",
              paddingTop: paged ? 6 : Math.min(prefs.margin, 38),
              paddingInline: prefs.margin,
              paddingBottom: prefs.bottom_margin - footer,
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
                fontFamily: fontStyle(prefs.font),
                fontWeight: prefs.weight,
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
                ({ t, start, title, heading }) =>
                  t && (
                    <div
                      key={start}
                      data-x={start}
                      className={[
                        paged && title ? "chapter-start" : "",
                        notes.dividers.has(start) ? "notes-start" : "",
                        target != null &&
                        target >= start &&
                        target <= start + length(t)
                          ? "link-arrival"
                          : "",
                      ].join(" ")}
                      style={{ marginBottom: prefs.paragraph }}
                    >
                      {(title || heading) && (
                        <h3
                          className={heading ? "book-heading" : undefined}
                          style={heading && headingStyle(heading, background)}
                        >
                          {title && t !== title ? title : decorated(t, start)}
                        </h3>
                      )}
                      {t !== title && (!heading || title) && (
                        <p
                          className={
                            t.trim() === "\ufffc" ? "epub-plate" : undefined
                          }
                        >
                          {decorated(t, start)}
                        </p>
                      )}
                    </div>
                  ),
              )}
            </article>
          </div>
          {feedback && !setting && (
            <output className="size-feedback" role="status">
              字号 {prefs.size} px
            </output>
          )}
          {previewAt != null && !quiet && (
            <div className="seek-preview">
              {previewChapter?.title}　
              {Math.floor((100 * previewAt) / book.length)}%
            </div>
          )}
          <div className="chrome bottom-chrome" style={{ height: footer }}>
            <div inert={!quiet} className="running-foot">
              <button title="显示工具栏 · I" onClick={focusMode}>
                {Math.floor((pos * 100) / book.length)}%
              </button>
            </div>
            <footer inert={quiet} className="navigation">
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
                onPointerMove={(e) => {
                  const box = e.currentTarget.getBoundingClientRect();
                  setHoverAt(
                    Math.round(
                      (book.length - 1) *
                        Math.max(
                          0,
                          Math.min(
                            1,
                            (e.clientX - box.left - 8) /
                              Math.max(1, box.width - 16),
                          ),
                        ),
                    ),
                  );
                }}
                onPointerLeave={() => setHoverAt(undefined)}
                onPointerCancel={() => {
                  setHoverAt(undefined);
                  seek(undefined);
                }}
                onChange={(e) => seek(+e.target.value)}
                onPointerUp={(e) => {
                  jump(+e.currentTarget.value);
                  setHoverAt(undefined);
                  seek(undefined);
                  e.currentTarget.blur();
                }}
                onKeyUp={(e) => {
                  if (seeking == null) return;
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
                title={hidden ? "保持显示工具栏 · I" : "收起工具栏 · I"}
                className="quiet"
                onClick={focusMode}
              >
                {hidden ? "常显" : "沉浸"}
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
          style={{ backgroundColor: background }}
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
      {detail?.kind === "note" ? (
        <Footnote
          note={detail}
          book={id}
          background={background}
          close={() => showDetail(undefined)}
          go={follow}
        />
      ) : (
        detail && (
          <EpubDetail
            detail={detail}
            close={() => showDetail(undefined)}
            activate={activate}
          />
        )
      )}
      {trail.length > 0 && !sel && !detail && (
        <button
          className="return-link row"
          title="返回跳转前的位置 · ⌘["
          onClick={back}
        >
          <ChevronLeft />
          返回原处
        </button>
      )}
      {layoutError && <div className="toast">此 EPUB 暂时使用纯文本显示</div>}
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
        <ReaderSettings
          prefs={prefs}
          change={change}
          resize={resize}
          close={() => S(false)}
        />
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
