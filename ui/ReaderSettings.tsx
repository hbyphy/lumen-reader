import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { Data, defaults, fonts, fontWeights, themes } from "./api";
import { minSize, maxSize } from "./zoom";
import "./settings.css";

const labels: Record<string, string> = {
  "LXGW WenKai": "霞鹜文楷",
  "LXGW WenKai Mono": "霞鹜文楷 · 等宽",
  "Songti SC": "宋体",
  "Kaiti SC": "楷体",
  "PingFang SC": "苹方",
  STSong: "华文宋体",
  STKaiti: "华文楷体",
  STFangsong: "华文仿宋",
  "Hiragino Sans GB": "冬青黑体",
  "Heiti SC": "黑体",
};
const priorities = Object.keys(labels);
const weightNames: Record<number, string> = {
  100: "极细",
  200: "纤细",
  300: "细体",
  400: "常规",
  500: "中等",
  600: "半粗",
  700: "粗体",
  800: "特粗",
  900: "黑体",
};
const matchKey = (name: string) => name.toLowerCase().replace(/[\s·_-]/g, "");
const nameFor = (family: string) => labels[family] ?? family;
export const fontStyle = (family: string) => JSON.stringify(family) + ", serif";
type SettingsProps = {
  prefs: Data;
  change: (patch: Data) => void;
  resize: (step: number) => void;
  close: () => void;
};

function FontList({
  current,
  choose,
  back,
}: {
  current: string;
  choose: (name: string) => void;
  back: () => void;
}) {
  const [list, setList] = useState<string[]>();
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let active = true;
    const load = () =>
      fonts()
        .then((names) => {
          if (!active) return;
          const priority = (f: string) =>
            priorities.includes(f) ? priorities.indexOf(f) : priorities.length;
          setList(
            [...new Set(names)].sort(
              (a, b) =>
                priority(a) - priority(b) || a.localeCompare(b, "zh-CN"),
            ),
          );
        })
        .catch(() => {
          if (active) setList([]);
        });
    load();
    window.addEventListener("focus", load);
    return () => {
      active = false;
      window.removeEventListener("focus", load);
    };
  }, []);
  const results = useMemo(
    () =>
      list?.filter((name) =>
        matchKey(name + " " + nameFor(name)).includes(matchKey(query)),
      ) ?? [],
    [list, query],
  );
  useEffect(() => {
    setCursor(0);
    if (container.current) container.current.scrollTop = 0;
  }, [results]);
  const move = (i: number) => {
    const next = Math.max(0, Math.min(results.length - 1, i));
    setCursor(next);
    container.current?.children[next]?.scrollIntoView({ block: "nearest" });
  };
  return (
    <div className="font-browser">
      <div className="font-head">
        <button onClick={back} title="返回排版">
          <ChevronLeft />
          字体
        </button>
        <small>{list ? results.length + " 种字体" : "正在读取字体…"}</small>
      </div>
      <div className="font-search">
        <Search />
        <input
          autoFocus
          aria-label="搜索字体"
          placeholder="搜索中文名或英文名"
          value={query}
          role="combobox"
          aria-expanded="true"
          aria-controls="font-results"
          aria-activedescendant={results.length ? "font-" + cursor : undefined}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              move(cursor + (e.key === "ArrowDown" ? 1 : -1));
            } else if (e.key === "Enter" && results[cursor]) {
              e.preventDefault();
              choose(results[cursor]);
            }
          }}
        />
        {query && (
          <button
            title="清空搜索"
            onClick={(e) => {
              setQuery("");
              e.currentTarget.parentElement?.querySelector("input")?.focus();
            }}
          >
            <X />
          </button>
        )}
      </div>
      <div
        className="font-list"
        role="listbox"
        id="font-results"
        ref={container}
        aria-label="已安装字体"
      >
        {results.map((family, i) => (
          <button
            key={family}
            role="option"
            tabIndex={-1}
            id={"font-" + i}
            className={cursor === i ? "candidate" : ""}
            data-family={family}
            aria-selected={current === family}
            title={family}
            onMouseMove={() => setCursor(i)}
            onClick={() => choose(family)}
          >
            <span className="font-name">
              <span>{nameFor(family)}</span>
              {labels[family] && <small>{family}</small>}
            </span>
            <span
              className="font-specimen"
              style={{ fontFamily: fontStyle(family) }}
            >
              晴天 Wi 13
            </span>
            <span className="font-check">
              {family === current && <Check />}
            </span>
          </button>
        ))}
        {list && !results.length && (
          <p>
            {list.length
              ? "没有匹配的字体"
              : "未能读取系统字体，请重新打开字体列表"}
          </p>
        )}
      </div>
    </div>
  );
}

const ranges: Record<string, [string, number, number, number]> = {
  line: ["行距", 1.2, 2.8, 0.05],
  spacing: ["字距", 0, 6, 0.1],
  paragraph: ["段距", 0, 48, 1],
  width: ["页宽", 340, 1200, 10],
  margin: ["边距", 8, 120, 2],
  indent: ["缩进", 0, 4, 1],
};
const themesCN: Record<string, string> = {
  light: "白色",
  paper: "暖纸",
  sage: "浅绿",
  dark: "深色",
  oled: "纯黑",
};
const modes = ["scroll", "page", "double"];

export default function ReaderSettings({
  prefs,
  change,
  resize,
  close,
}: SettingsProps) {
  const [layout, setLayout] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  const [custom, setCustom] = useState(false);
  const [weights, setWeights] = useState<number[]>([]);
  const trigger = useRef<HTMLButtonElement>(null);
  const leaveList = () => {
    setBrowsing(false);
    requestAnimationFrame(() =>
      trigger.current?.focus({ preventScroll: true }),
    );
  };
  useEffect(() => {
    let stale = false;
    fontWeights(prefs.font)
      .then((w) => {
        if (!stale) setWeights(w);
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [prefs.font]);
  const row = (key: string) => {
    const [label, min, max, step] = ranges[key];
    return (
      <label className="setting-range" key={key}>
        {label}
        <input
          type="range"
          aria-label={label}
          min={min}
          max={max}
          step={step}
          value={prefs[key]}
          onChange={(e) => change({ [key]: +e.target.value })}
        />
        <output>{prefs[key]}</output>
      </label>
    );
  };
  const ink = prefs.color || themes[prefs.theme][1];
  const paper = prefs.background || themes[prefs.theme][0];
  return (
    <section
      className="reader-settings"
      id="reader-settings"
      role="dialog"
      aria-label="阅读排版"
      data-paper={prefs.theme}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
        e.preventDefault();
        e.stopPropagation();
        if (browsing) leaveList();
        else close();
      }}
    >
      {browsing ? (
        <FontList
          current={prefs.font}
          back={leaveList}
          choose={(font) => {
            if (font !== prefs.font) change({ font, weight: defaults.weight });
            leaveList();
          }}
        />
      ) : (
        <>
          <div className="settings-switch seg">
            {["文字", "版式"].map((text, i) => (
              <button
                key={text}
                aria-pressed={layout === !!i}
                className={layout === !!i ? "on" : ""}
                onClick={() => setLayout(!!i)}
              >
                {text}
              </button>
            ))}
          </div>
          <div className="settings-page" key={String(layout)}>
            {!layout ? (
              <>
                <button
                  className="font-choice"
                  title={prefs.font}
                  ref={trigger}
                  onClick={() => setBrowsing(true)}
                  aria-label={"选择字体，当前为" + nameFor(prefs.font)}
                >
                  <span
                    style={{
                      fontFamily: fontStyle(prefs.font),
                      fontWeight: prefs.weight,
                    }}
                  >
                    {nameFor(prefs.font)}
                  </span>
                  <ChevronRight />
                </button>
                {weights.length > 1 && (
                  <label className="weight-choice">
                    字重
                    <select
                      aria-label="字重"
                      value={prefs.weight}
                      onChange={(e) => change({ weight: +e.target.value })}
                    >
                      {!weights.includes(prefs.weight) && (
                        <option value={prefs.weight}>自动匹配</option>
                      )}
                      {weights.map((w) => (
                        <option key={w} value={w}>
                          {weightNames[w] ?? w}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <div className="size-steps">
                  <span>字号</span>
                  <button
                    title="减小字号 · ⌘−"
                    aria-label="减小字号"
                    disabled={prefs.size <= minSize}
                    onClick={() => resize(-1)}
                  >
                    <Minus />
                  </button>
                  <input
                    type="range"
                    aria-label="字号"
                    min={minSize}
                    max={maxSize}
                    value={prefs.size}
                    onChange={(e) => change({ size: +e.target.value })}
                  />
                  <button
                    title="增大字号 · ⌘+"
                    aria-label="增大字号"
                    disabled={prefs.size >= maxSize}
                    onClick={() => resize(1)}
                  >
                    <Plus />
                  </button>
                  <button
                    className="size-value"
                    title="恢复默认字号 · ⌘0"
                    aria-label="恢复默认字号"
                    onClick={() => resize(0)}
                  >
                    {prefs.size}
                    <small>px</small>
                  </button>
                </div>
                {["line", "spacing", "paragraph"].map(row)}
              </>
            ) : (
              <>
                <div className="seg settings-switch mode-choice">
                  {["滚动", "单页", "双页"].map((name, i) => (
                    <button
                      key={name}
                      className={prefs.mode === modes[i] ? "on" : ""}
                      onClick={() => change({ mode: modes[i] })}
                    >
                      {name}
                    </button>
                  ))}
                </div>
                <label className="turn-choice">
                  翻页效果
                  <select
                    aria-label="翻页效果"
                    value={prefs.turn}
                    onChange={(e) => change({ turn: e.target.value })}
                  >
                    <option value="curl">仿真卷页</option>
                    <option value="slide">左右滑动</option>
                    <option value="fade">淡入淡出</option>
                    <option value="none">无动画</option>
                  </select>
                </label>
                <small className="turn-help">
                  {prefs.mode === "scroll"
                    ? "翻页效果在单页或双页下生效"
                    : prefs.turn === "curl"
                      ? "从页边向内拖动，轻拖松手可取消"
                      : "使用方向键或点按书页两侧翻页"}
                </small>
                {["width", "margin", "indent"].map(row)}
              </>
            )}
          </div>
          <div className="settings-palette">
            {Object.entries(themes).map(([k, [bg, fg]]) => (
              <button
                key={k}
                title={themesCN[k]}
                style={{ background: bg, color: fg }}
                aria-pressed={
                  prefs.theme === k && !prefs.background && !prefs.color
                }
                onClick={() => {
                  change({ theme: k, background: "", color: "" });
                  setCustom(false);
                }}
              >
                文
              </button>
            ))}
            <button
              title="自定义颜色"
              aria-expanded={custom}
              onClick={() => setCustom(!custom)}
            >
              <SlidersHorizontal />
            </button>
          </div>
          {custom && (
            <div className="custom-colors">
              <label>
                背景
                <input
                  type="color"
                  value={paper}
                  onChange={(e) => change({ background: e.target.value })}
                />
              </label>
              <label>
                文字
                <input
                  type="color"
                  value={ink}
                  onChange={(e) => change({ color: e.target.value })}
                />
              </label>
            </div>
          )}
        </>
      )}
    </section>
  );
}
