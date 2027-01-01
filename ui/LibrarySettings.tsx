import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Check, RotateCcw, X } from "lucide-react";
import { api, isDark, themes, type Data } from "./api";
import Palette from "./Palette";

const defaults = {
  theme: "system",
  systemFont: false,
  covers: "medium",
  side: true,
  openImmersive: true,
  list: false,
  sort: "book_id",
  shelf: "all",
};
export type LibraryPrefs = typeof defaults;
type Change = (patch: Partial<LibraryPrefs>) => void;

export function libraryPreferences(saved: Data | null): LibraryPrefs {
  const prefs = { ...defaults };
  if (!saved) return prefs;
  for (const k of ["side", "list", "systemFont", "openImmersive"] as const)
    if (typeof saved[k] === "boolean") prefs[k] = saved[k];
  if (Object.hasOwn(themes, saved.theme)) prefs.theme = saved.theme;
  if (["small", "medium", "large"].includes(saved.covers))
    prefs.covers = saved.covers;
  if (["book_id", "recent", "title", "rating"].includes(saved.sort))
    prefs.sort = saved.sort;
  if (typeof saved.shelf === "string")
    prefs.shelf = saved.shelf === "recent" ? "home" : saved.shelf;
  return prefs;
}

export function useLibraryPreferences(
  initial: LibraryPrefs,
  onError: (msg: string) => void,
) {
  const [prefs, setPrefs] = useState(initial);
  const current = useRef(initial);
  const writing = useRef(Promise.resolve());
  const change: Change = (patch) => {
    const next = { ...current.current, ...patch };
    current.current = next;
    setPrefs(next);
    // IPC runs on multiple threads. Preserve the last click even after rapid toggles.
    writing.current = writing.current
      .then(async () => {
        if (next === current.current)
          await api("set_library_preferences", next);
      })
      .catch(() => onError("书库设置未能保存，请重试"));
  };
  return [prefs, change] as const;
}

export function libraryAppearance(prefs: LibraryPrefs) {
  const theme = themes[prefs.theme];
  return {
    "data-shelf-tone": theme
      ? isDark(theme.paper)
        ? "dark"
        : "light"
      : undefined,
    "data-covers": prefs.covers,
    style: {
      "--paper": theme?.paper,
      "--ink": theme?.ink,
      "--ui-font": prefs.systemFont
        ? 'system-ui, "PingFang SC", sans-serif'
        : undefined,
      fontFamily: "var(--ui-font)",
      color: "var(--ink)",
      background: "var(--paper)",
    } as CSSProperties,
  };
}

export default function LibrarySettings({
  prefs,
  change,
  close,
}: {
  prefs: LibraryPrefs;
  change: Change;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      className="library-settings"
      aria-labelledby="library-heading"
      ref={dialog}
      onCancel={close}
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
    >
      <div className="library-panel">
        <div className="row justify-between">
          <h3 id="library-heading">书库设置</h3>
          <button
            title="关闭书库设置"
            aria-label="关闭书库设置"
            onClick={close}
          >
            <X />
          </button>
        </div>
        <p>书库与正文的外观分开保存。阅读排版在书中的 Aa 里调整。</p>
        <div className="row justify-between palette-heading">
          书库配色
          <button
            className={prefs.theme === "system" ? "active" : ""}
            aria-pressed={prefs.theme === "system"}
            onClick={() => change({ theme: "system" })}
          >
            {prefs.theme === "system" && <Check />}跟随系统
          </button>
        </div>
        <Palette selected={prefs.theme} choose={(theme) => change({ theme })} />
        <div className="library-options">
          <div className="row justify-between">
            界面字体
            <div className="seg" role="group" aria-label="界面字体">
              {["霞鹜文楷", "系统字体"].map((font, i) => (
                <button
                  key={font}
                  aria-pressed={prefs.systemFont === !!i}
                  className={prefs.systemFont === !!i ? "on" : ""}
                  onClick={() => change({ systemFont: !!i })}
                >
                  {font}
                </button>
              ))}
            </div>
          </div>
          <div className="row justify-between">
            网格封面大小
            <div className="seg" role="group" aria-label="网格封面大小">
              {Object.entries({ small: "小", medium: "中", large: "大" }).map(
                ([covers, name]) => (
                  <button
                    key={covers}
                    aria-pressed={prefs.covers === covers}
                    className={prefs.covers === covers ? "on" : ""}
                    onClick={() => change({ covers })}
                  >
                    {name}
                  </button>
                ),
              )}
            </div>
          </div>
          <div className="row justify-between">
            打开图书时自动沉浸
            <button
              role="switch"
              className="launch-switch"
              aria-label="打开图书时自动沉浸"
              aria-checked={prefs.openImmersive}
              onClick={() => change({ openImmersive: !prefs.openImmersive })}
            />
          </div>
        </div>
        <div className="row justify-between">
          <button
            title="恢复默认外观"
            onClick={() =>
              change({
                theme: defaults.theme,
                systemFont: defaults.systemFont,
                covers: defaults.covers,
              })
            }
          >
            <RotateCcw />
            恢复默认外观
          </button>
          <button className="primary" onClick={close}>
            完成
          </button>
        </div>
      </div>
    </dialog>
  );
}
