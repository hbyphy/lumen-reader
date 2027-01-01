import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { api } from "./api";
import type { Detail, Part } from "./Epub";

const prefix =
  /^(?:[\[【〔［(（]\s*(?:注\s*)?[\d０-９一二三四五六七八九十]{1,5}\s*[\]】〕］)）]|[①-⑳])/u;
export function isNoteMarker(label: string) {
  return label.match(prefix)?.[0] === label;
}
function excerpt(content: string, label: string, start: number, parts: Part[]) {
  // Strip only actual return links, preserving prose and the original offsets.
  const chars = Array.from(content);
  for (const part of parts) {
    if (part.kind !== "link" && part.kind !== "note") continue;
    const from = Math.max(0, part.start - start);
    const to = part.end - start;
    const link = chars.slice(from, to).join("").trim();
    if (
      /^(?:[↩↵↑⤴⤶⇧\uFE0E\uFE0F]+|回到正文|返回(?:正文|原文|原处)?|back(?: to text)?)$/iu.test(
        link,
      )
    )
      chars.fill("", from, to);
  }
  const lines = chars.join("").replaceAll("\ufffc", "").trim().split(/\n+/);
  let first = lines.shift()!.trim();
  if (lines.length && /^(?:第 \d+ 节|注释|脚注|尾注)$/.test(first))
    first = lines.shift()!.trim();
  const marker = first.match(prefix)?.[0];
  if (marker) first = first.slice(marker.length).trimStart();
  else if (label && (first === label || first.startsWith(label + " ")))
    first = first.slice(label.length).trimStart();
  if (!first && lines[0] && !prefix.test(lines[0])) first = lines[0];
  return { label: marker || label, body: first || "请前往原文查看注释。" };
}
export default function Footnote({
  note,
  book,
  background,
  close,
  go,
}: {
  note: Extract<Detail, { kind: "note" }>;
  book: number;
  background: string;
  close: () => void;
  go: (at: number) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const reposition = useRef<() => void>(() => {});
  const [text, setText] = useState<{ label: string; body: string }>();
  useEffect(() => {
    let active = true;
    api("read_range", {
      book_id: book,
      start: note.target,
      max_characters: 1200,
      include_layout: true,
    })
      .then((r) => {
        if (active)
          setText(excerpt(r.content, note.label, r.start, r.layout ?? []));
      })
      .catch(() => {
        if (active)
          setText({ label: note.label, body: "暂时无法预览，请前往原文。" });
      });
    return () => {
      active = false;
    };
  }, [note, book]);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const anchor = note.anchor;
    const article = anchor.closest("article")!;
    const face = getComputedStyle(article);
    dialog.style.fontFamily = face.fontFamily;
    dialog.style.fontWeight = face.fontWeight;
    dialog.style.fontSize =
      Math.min(30, Math.max(16, parseFloat(face.fontSize))) + "px";
    dialog.style.color = face.color;
    dialog.style.setProperty("--note-paper", background);
    dialog.showModal();
    anchor.classList.add("showing-note");
    function position() {
      if (!anchor.isConnected) {
        close();
        return;
      }
      const a = (
        anchor.querySelector(".epub-note") || anchor
      ).getBoundingClientRect();
      const box = dialog.getBoundingClientRect();
      const center = a.left + a.width / 2,
        gap = 24,
        edge = 12;
      const top = a.top,
        below = window.innerHeight - a.bottom;
      const flip = below < box.height + gap + edge && top > below;
      const x = Math.max(
        edge,
        Math.min(center - box.width / 2, innerWidth - box.width - edge),
      );
      const y = flip ? top - box.height - gap : a.bottom + gap;
      dialog.style.left = x + "px";
      dialog.style.top =
        Math.max(edge, Math.min(y, innerHeight - box.height - edge)) + "px";
      dialog.style.setProperty(
        "--tip",
        Math.max(14, Math.min(box.width - 14, center - x)) + "px",
      );
      dialog.classList.toggle("above", flip);
    }
    reposition.current = position;
    position();
    const observer = new ResizeObserver(position);
    observer.observe(dialog);
    observer.observe(article);
    window.addEventListener("resize", position);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", position);
      anchor.classList.remove("showing-note");
      dialog.close();
    };
  }, [note, background]);
  useLayoutEffect(() => {
    reposition.current();
  }, [text]);
  return (
    <dialog
      ref={ref}
      className="note-bubble"
      aria-busy={!text}
      aria-label="脚注"
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <section>
        <p tabIndex={0}>
          {(text?.label || note.label) && (
            <span>{text?.label || note.label} </span>
          )}
          {text?.body || "…"}
        </p>
        <button
          className="primary"
          title="前往注释"
          aria-label="前往注释"
          onClick={() => go(note.target)}
        >
          <ArrowUpRight />
        </button>
      </section>
    </dialog>
  );
}
