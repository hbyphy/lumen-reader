import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import palette from "./themes.json";
export const win = getCurrentWindow();
export type Data = Record<string, any>;
export const api = (op: string, args: Data = {}) =>
  invoke<Data>("run", { op, args });

// Bound local reads only. Expiring a wait doesn't cancel native work, so
// never use this to time out or repeat an import, a write or a download.
export function localRead(
  op: "get_cover" | "get_comic_pages" | "get_reader_preferences" | "read_range",
  args: Data,
  ms = 6000,
) {
  let timer: number;
  const deadline = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(Error("读取超时")), ms);
  });
  return Promise.race([api(op, args), deadline]).finally(() =>
    clearTimeout(timer),
  );
}
export const choose = (kind: string) => invoke<string[]>("choose", { kind });
export const fonts = () => invoke<string[]>("fonts");
export const fontWeights = (family: string) =>
  invoke<number[]>("font_weights", { family });
// A CBZ page occupies one image placeholder and one newline in the text index.
export const comicPage = (b: Data, pos: number) =>
  Math.min(b.length / 2, Math.floor(pos / 2) + 1);
export function progressLabel(b: Data) {
  if (b.status === "finished") return "100%";
  if (b.format === "cbz")
    return (b.recent ? comicPage(b, b.pos) : 0) + " / " + b.length / 2 + " 页";
  return Math.floor((b.pos * 100) / b.length) + "%";
}
export const statuses: Record<string, string> = {
  unread: "待读",
  reading: "在读",
  finished: "已读",
  paused: "搁置",
};
export const defaults: Data = {
  mode: "scroll",
  turn: "curl",
  font: "Songti SC",
  size: 21,
  weight: 400,
  line: 1.95,
  spacing: 0.6,
  paragraph: 16,
  width: 680,
  indent: 2,
  margin: 42,
  bottom_margin: 38,
  theme: "paper",
};
export const themes: Record<string, typeof palette.paper> = palette;
export function readerColors(prefs: Data) {
  const theme = themes[prefs.theme] ?? themes.paper;
  return {
    paper: (prefs.background || theme.paper) as string,
    ink: (prefs.color || theme.ink) as string,
  };
}
export function isDark(paper: string) {
  const [r, g, b] = (paper.match(/[\da-f]{2}/gi) || []).map((v) =>
    parseInt(v, 16),
  );
  return r * 0.3 + g * 0.6 + b * 0.1 < 125;
}
export const controls = (hidden: boolean) =>
  invoke("window_controls", { hidden });
export const openWeb = (url: string) => invoke("open_web", { url });
