import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
export const win = getCurrentWindow();
export type Data = Record<string, any>;
export const api = (op: string, args: Data = {}) =>
  invoke<Data>("run", { op, args });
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
  immersive: false,
  font: "Songti SC",
  size: 21,
  weight: 400,
  line: 1.95,
  spacing: 0.6,
  paragraph: 16,
  width: 680,
  indent: 2,
  margin: 42,
  theme: "paper",
};
export const themes: Record<string, string[]> = {
  light: ["#ffffff", "#282825"],
  paper: ["#f9f5eb", "#39332a"],
  sage: ["#e5efdf", "#2b3929"],
  dark: ["#222629", "#ced2d1"],
  oled: ["#000000", "#c2c2c2"],
};
export const controls = (hidden: boolean) =>
  invoke("window_controls", { hidden });
export const openWeb = (url: string) => invoke("open_web", { url });
