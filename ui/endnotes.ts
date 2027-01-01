import type { Part } from "./Epub";

export const notePrefix =
  /^(?:[\[【〔［(（]\s*(?:注\s*)?[\d０-９一二三四五六七八九十]{1,5}\s*[\]】〕］)）]|[①-⑳])/u;
export function isNoteMarker(label: string) {
  return label.match(notePrefix)?.[0] === label;
}
const heading =
  /^(?:(?:本章|章末)?(?:注释|注釋|脚注|尾注|译注|譯注|注解|注)|(?:end|foot)?notes|(?:附[录錄]|appendix)\s*[A-Z\d一二三四五六七八九十]*(?:[\s:：、·—-]+[^。！？，；!?]{1,36})?)[：:]?$/iu;

type Line = { t: string; start: number; title?: string };

// Keep rules on existing paragraphs, outside the Unicode offsets used for citations.
export function noteGroups(lines: Line[], layout: Part[]) {
  const dividers = new Set<number>();
  const entries = new Set<number>();
  const returns = new Set<number>();
  const targets = new Set<number>();
  for (const part of layout) {
    if (part.kind === "separator") dividers.add(part.start);
    if (part.kind === "endnote") entries.add(part.start);
    if (part.kind === "note" && part.target != null && part.target > part.start)
      targets.add(part.target);
    if (
      (part.kind === "link" || part.kind === "note") &&
      part.target != null &&
      part.target < part.start
    )
      returns.add(part.start);
  }

  const rows = lines.filter((line) => line.t.trim());
  let inNotes = false;
  for (const [i, { t, start, title }] of rows.entries()) {
    const text = t.trim();
    const marker = text.match(notePrefix)?.[0];
    const isHeading =
      heading.test(text) || (title && heading.test(title.trim()));
    // Old imports may have ordinary bracketed backlinks, or just a run of
    // numbered notes. Do not classify a lone in-text reference as a note list.
    const numbered =
      marker &&
      /^[\[【〔［]/.test(marker) &&
      /^[\[【〔［]/.test(rows[i + 1]?.t.trim() ?? "") &&
      notePrefix.test(rows[i + 1].t.trim());
    if (
      marker &&
      (returns.has(start) ||
        targets.has(start) ||
        inNotes ||
        numbered ||
        dividers.has(start))
    )
      entries.add(start);
    if (isHeading || (entries.has(start) && !inNotes)) dividers.add(start);
    inNotes = !!isHeading || entries.has(start);
  }
  return { entries, dividers };
}
