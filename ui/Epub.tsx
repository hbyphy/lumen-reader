import { zoomKey } from "./zoom";
import { isNoteMarker } from "./endnotes";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUpRight, X, ZoomIn, ZoomOut } from "lucide-react";
import { api, Data, openWeb } from "./api";

type Heading = {
  level: number;
  size?: number;
  weight?: number;
  align?: "left" | "right" | "center" | "start" | "end";
  color?: string;
  before?: number;
  after?: number;
  rule?: number;
  rule_color?: string;
  inset?: number;
};

// Only bounded, typed hints from the importer. Fall back to the reading
// theme's ink if a publisher's color would disappear against this paper.
function titleInk(color: string | undefined, paper: string) {
  if (!color || !/^#[0-9a-f]{6}$/i.test(color)) return;
  function luminance(hex: string) {
    const [r, g, b] = (hex.match(/[0-9a-f]{2}/gi) || []).map((part) => {
      const v = parseInt(part, 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return r * 0.2126 + g * 0.7152 + b * 0.0722 + 0.05;
  }
  const ratio = luminance(color) / luminance(paper);
  return Math.max(ratio, 1 / ratio) >= 3 ? color : undefined;
}
export function headingStyle(h: Heading, paper: string): React.CSSProperties {
  const em = (n?: number) => (n === undefined ? undefined : n + "em");
  return {
    fontSize: em(h.size ?? (h.level === 1 ? 1.3 : h.level === 2 ? 1.18 : 1.12)),
    fontWeight: h.weight,
    color: titleInk(h.color, paper),
    textAlign: h.align,
    borderLeft: h.rule
      ? em(h.rule) +
        " solid " +
        (titleInk(h.rule_color, paper) ?? "currentColor")
      : undefined,
    paddingLeft: em(h.inset ?? (h.rule ? 0.5 : undefined)),
    marginTop: em(h.before),
    marginBottom: em(h.after),
  };
}

export type Part = {
  heading?: Heading;
  id: number;
  start: number;
  end: number;
  kind: string;
  alt?: string;
  width?: number;
  height?: number;
  url?: string;
  target?: number;
};

export type Detail =
  | { kind: "image"; src: string; alt: string; link?: Part }
  | { kind: "note"; target: number; anchor: HTMLElement; label: string }
  | { kind: "external"; url: string };

type Action = (p: Part | Detail, anchor?: HTMLElement, label?: string) => void;

function Illustration({
  book,
  part,
  link,
  activate,
}: {
  book: number;
  part: Part;
  link?: Part;
  activate: Action;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [src, setSrc] = useState("");
  const [failed, setFailed] = useState(part.kind === "missing");
  const alt = part.alt || "书中插图";
  useEffect(() => {
    const button = ref.current;
    if (!button || failed) return;
    let stale = false;
    const root = button.closest("article")!;
    const rect = button.getBoundingClientRect(),
      viewport = root.getBoundingClientRect();
    const load = () => {
      api("get_illustration", { book_id: book, id: part.id })
        .then((r) => {
          if (!stale) setSrc(r.image);
        })
        .catch(() => {
          if (!stale) setFailed(true);
        });
    };
    // WebKit can defer observer callbacks in a covered window.
    let observer: IntersectionObserver | undefined;
    if (
      rect.right >= viewport.left &&
      rect.left <= viewport.right &&
      rect.top <= viewport.bottom &&
      rect.bottom >= viewport.top
    )
      load();
    else {
      observer = new IntersectionObserver(
        (entries) => {
          if (!entries.some((e) => e.isIntersecting)) return;
          observer?.disconnect();
          load();
        },
        { root, rootMargin: "100% 120%" },
      );
      observer.observe(button);
    }
    return () => {
      stale = true;
      observer?.disconnect();
    };
  }, [part.id, book, failed]);
  if (failed)
    return (
      <span
        className="epub-missing"
        role="img"
        aria-label={alt}
        data-label={alt + " · 暂无法显示"}
      />
    );
  const ratio = part.width! / part.height!;
  const inline = Math.max(part.width!, part.height!) <= 64;
  return (
    <button
      ref={ref}
      type="button"
      title={link?.kind === "note" ? "查看脚注" : alt + " · 放大"}
      className={"epub-image" + (inline ? " inline-picture" : "")}
      style={{
        aspectRatio: String(ratio),
        width: inline
          ? "1.2em"
          : "min(100%, " + part.width + "px, " + ratio * 62 + "vh)",
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (link?.kind === "note") activate(link, e.currentTarget, part.alt);
        else if (src) activate({ kind: "image", src, alt, link });
      }}
    >
      {src && (
        <img
          src={src}
          onError={() => setFailed(true)}
          alt={alt}
          draggable={false}
        />
      )}
    </button>
  );
}

// Render only typed annotations over the normalized text. Keep the original
// replacement character in the text range for selection / citation offsets.
export function richLine(
  text: string,
  start: number,
  book: number,
  layout: Part[],
  highlights: Data[],
  activate: Action,
  endnote = false,
) {
  const chars = Array.from(text);
  const end = start + chars.length;
  const parts = layout.filter(
    (p) =>
      (p.start < end && p.end > start) ||
      (p.start === p.end && p.start >= start && p.start <= end),
  );
  if (!parts.length && !highlights.length) return text;
  const cuts = Array.from(
    new Set([
      start,
      end,
      ...[...parts, ...highlights].flatMap((p) => [
        Math.max(start, p.start),
        Math.min(end, p.end),
      ]),
    ]),
  ).sort((a, b) => a - b);
  return cuts.map((v, i) => {
    const next = cuts[i + 1] ?? v;
    const active = parts.filter((p) => p.start <= v && p.end > v);
    const h = highlights.find((p) => p.start <= v && p.end > v);
    const pictures = parts.filter(
      (p) => (p.kind === "image" || p.kind === "missing") && p.start === v,
    );
    if (next === v && !pictures.length) return null;
    let link = active.find((p) =>
      ["link", "external", "note"].includes(p.kind),
    );
    const marker = link
      ? chars
          .slice(Math.max(0, link.start - start), link.end - start)
          .join("")
          .trim()
      : "";
    // Many older Chinese EPUBs use ordinary anchors with numbered labels.
    const backlink =
      endnote &&
      (link?.kind === "note" || link?.kind === "link") &&
      link.start === start &&
      link.target != null &&
      link.target < start;
    if (backlink && link) {
      link = { ...link, kind: "link" };
    } else if (
      link?.kind === "link" &&
      (isNoteMarker(marker) ||
        (active.some((p) => p.kind === "sup") &&
          /^[0-9０-９]{1,5}$/.test(marker)))
    ) {
      link = { ...link, kind: "note" };
    }
    const pictureLink =
      link ??
      parts.find(
        (p) =>
          p.start === v &&
          p.end === v &&
          ["link", "note", "external"].includes(p.kind),
      );
    const label = chars.slice(v - start, next - start).join("");
    const title =
      link?.kind === "external"
        ? link.url
        : link?.kind === "note"
          ? "查看脚注"
          : "跳转到书内位置";
    const content = (
      <span
        className={active
          .map((p) => "epub-" + (p.id === link?.id ? link.kind : p.kind))
          .join(" ")}
        style={h ? { backgroundColor: h.color, color: "#302e27" } : undefined}
      >
        {label}
      </span>
    );
    return (
      <span key={v}>
        {pictures.map((p) => (
          <Illustration
            key={p.id}
            part={p}
            book={book}
            link={pictureLink}
            activate={activate}
          />
        ))}
        {pictures.some((p) => p.end > v) ? (
          <span className="epub-marker">{label}</span>
        ) : link ? (
          <a
            role="link"
            tabIndex={0}
            title={link.kind === "note" ? undefined : title}
            aria-haspopup={link.kind === "note" ? "dialog" : undefined}
            className={
              "epub-anchor" +
              (backlink
                ? " note-back"
                : link.kind === "note"
                  ? " note-ref"
                  : "")
            }
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (!window.getSelection()?.toString())
                activate(link, e.currentTarget, marker);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                activate(link, e.currentTarget, marker);
              }
            }}
          >
            {content}
          </a>
        ) : (
          content
        )}
      </span>
    );
  });
}

export function EpubDetail({
  detail,
  close,
  activate,
}: {
  detail: Exclude<Detail, { kind: "note" }>;
  close: () => void;
  activate: Action;
}) {
  const [scale, setScale] = useState(1);
  const [ratio, setRatio] = useState(1);
  const viewport = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
    el.scrollTop = (el.scrollHeight - el.clientHeight) / 2;
  }, [scale, ratio]);
  const zoom = scale > 1;
  const toggleZoom = () => setScale(zoom ? 1 : 2);
  useEffect(() => {
    if (detail.kind !== "image") return;
    const key = (event: KeyboardEvent) => {
      const step = zoomKey(event);
      if (step === undefined) return;
      event.preventDefault();
      setScale((current) =>
        step === 0 ? 1 : Math.min(4, Math.max(1, current + step * 0.25)),
      );
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [detail.kind]);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-label={detail.kind === "image" ? "查看插图" : "外部链接"}
      className={"epub-detail " + (detail.kind === "image" ? "lightbox" : "")}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      {detail.kind === "image" ? (
        <>
          <div
            ref={viewport}
            className={"epub-zoom " + (zoom ? "zoomed" : "")}
            onClick={(e) => {
              if (e.currentTarget === e.target) close();
            }}
          >
            <img
              src={detail.src}
              alt={detail.alt}
              onLoad={(e) =>
                setRatio(
                  e.currentTarget.naturalWidth / e.currentTarget.naturalHeight,
                )
              }
              style={{
                width:
                  "min(" +
                  scale * 100 +
                  "%, calc((100vh - 90px) * " +
                  ratio * scale +
                  "))",
              }}
              onClick={toggleZoom}
            />
          </div>
          <div className="row">
            <span>{detail.alt}</span>
            {zoom && (
              <output aria-label="图片缩放">{Math.round(scale * 100)}%</output>
            )}
            {detail.link && (
              <button
                className="flex items-center gap-1 whitespace-nowrap"
                title="打开图片链接"
                onClick={() => activate(detail.link!)}
              >
                <ArrowUpRight />
                {detail.link.kind === "external" ? "查看外链" : "前往书内链接"}
              </button>
            )}
            <button title={zoom ? "还原" : "放大"} onClick={toggleZoom}>
              {zoom ? <ZoomOut /> : <ZoomIn />}
            </button>
            <button title="关闭插图" onClick={close}>
              <X />
            </button>
          </div>
        </>
      ) : (
        <section>
          <div className="row">
            <strong className="grow">打开外部链接？</strong>
            <button title="关闭" onClick={close}>
              <X />
            </button>
          </div>
          <p>{detail.url}</p>
          <div className="row justify-end">
            <button onClick={close}>取消</button>
            <button
              className="primary row"
              onClick={async () => {
                await openWeb(detail.url);
                close();
              }}
            >
              在浏览器打开
              <ArrowUpRight />
            </button>
          </div>
        </section>
      )}
    </dialog>
  );
}
