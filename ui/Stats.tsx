import { useState, useEffect } from "react";
import { Award, ChevronLeft, ChevronRight } from "lucide-react";
import { Data, api, progressLabel } from "./api";
import Cover from "./Cover";
import { bookTitle } from "./bookTitle";
const dateKey = (d: Date) =>
  [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
const duration = (n: number) =>
  Math.floor(n / 3600) + " 小时 " + (Math.floor(n / 60) % 60) + " 分";
function Curve({
  days,
  field,
  label,
}: {
  days: Data[];
  field: string;
  label: string;
}) {
  const max = days.at(-1)?.[field] || 1;
  const points = [
    "0,105",
    ...days.map((d, i) =>
      [(360 * (i + 1)) / days.length, 105 - (99 * d[field]) / max].join(","),
    ),
  ].join(" ");
  return (
    <div className="grow min-w-0">
      <b>{label}</b>
      <svg viewBox="0 0 360 114" width="100%" className="mt-4">
        {[6, 39, 72, 105].map((y) => (
          <line
            key={y}
            x1={0}
            x2={360}
            y1={y}
            y2={y}
            stroke="var(--line)"
            strokeDasharray="3 4"
          />
        ))}
        <polygon points={points + " 360,105"} fill="var(--tint)" />
        <polyline
          points={points}
          stroke="var(--main)"
          fill="none"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      </svg>
      <div className="flex justify-between">
        <small>{days[0]?.day || "暂无数据"}</small>
        <small>{days.at(-1)?.day}</small>
      </div>
    </div>
  );
}
export default function Stats({
  books,
  read,
}: {
  books: Data[];
  read: (b: Data) => void;
}) {
  const [period, set] = useState(0),
    [date, D] = useState(new Date()),
    [stats, S] = useState<Data>();
  const key = dateKey(date).slice(0, period === 1 ? 7 : 4);
  useEffect(() => {
    let ok = true;
    api(
      "get_statistics",
      period === 1 ? { month: key } : period === 2 ? { year: key } : {},
    ).then((r) => {
      if (ok) S(r);
    });
    return () => {
      ok = false;
    };
  }, [key, period]);
  if (!stats) return null;
  const table = new Map<string, Data>(stats.days.map((v: Data) => [v.day, v]));
  const end =
    period === 0
      ? new Date()
      : period === 1
        ? new Date(date.getFullYear(), date.getMonth() + 1, 0)
        : new Date(date.getFullYear(), 11, 31);
  const cells = Array.from(
    {
      length:
        period === 1
          ? end.getDate()
          : period === 2
            ? Math.round(
                (+end - +new Date(date.getFullYear(), 0, 1)) / 86400000,
              ) + 1
            : 364,
    },
    (_, i) => {
      const d = new Date(end);
      d.setDate(end.getDate() - i);
      return dateKey(d);
    },
  ).reverse();
  const change = (n: number) =>
    D(
      new Date(
        date.getFullYear() + (period === 2 ? n : 0),
        date.getMonth() + (period === 1 ? n : 0),
        1,
      ),
    );
  const current = books.find((b) => b.book_id === stats.current_book);
  return (
    <div className="shelf report">
      <div className="heading row">
        <h1 className="grow">阅读统计</h1>
        {period !== 0 && (
          <>
            <button onClick={() => change(-1)}>
              <ChevronLeft />
            </button>
            {key}
            <button onClick={() => change(1)}>
              <ChevronRight />
            </button>
          </>
        )}
        <div className="seg">
          {["总览", "月报", "年报"].map((t, i) => (
            <button
              key={t}
              className={period === i ? "on" : ""}
              onClick={() => {
                set(i);
                D(new Date());
              }}
            >
              {t}
            </button>
          ))}
        </div>
      </div>
      <div className="flex justify-between metrics">
        {[
          ["阅读字数", stats.chars.toLocaleString()],
          ["专注时长", duration(stats.seconds)],
          ["读完图书", stats.finished.length + " 本"],
          ["连续阅读", stats.streak + " 天"],
        ].map(([k, v]) => (
          <div key={k}>
            <small>{k}</small>
            <h3>{v}</h3>
          </div>
        ))}
      </div>
      <div className="row mb-4">
        <b className="grow">{period ? "阅读日历" : "过去 52 周"}</b>
        <small>少</small>
        {[0, 0.25, 0.45, 0.72, 1].map((a) => (
          <i
            key={a}
            style={{
              opacity: a || 1,
              background: a ? "var(--main)" : "var(--line)",
            }}
          />
        ))}
        <small>多</small>
      </div>
      <div className={"heat " + (period === 1 ? "month" : "")}>
        {cells.map((day, i) => {
          const row = table.get(day),
            n = row?.chars || 0,
            t = row?.seconds || 0;
          return (
            <i
              key={day}
              title={day + " · " + n + " 字 · " + duration(t)}
              style={{
                gridRow:
                  i === 0
                    ? String(
                        ((new Date(day + "T12:00:00").getDay() + 6) % 7) + 1,
                      )
                    : undefined,
                background: n + t ? "var(--main)" : "var(--line)",
                opacity: n + t ? Math.min(1, 0.2 + n / 5000 + t / 3600) : 1,
              }}
            />
          );
        })}
      </div>
      <div className="flex gap-12 my-8">
        <Curve days={stats.days} field="total_chars" label="累计阅读字数" />
        <Curve days={stats.days} field="total_seconds" label="累计阅读时长" />
      </div>
      {current && (
        <button className="stats-current" onClick={() => read(current)}>
          <span className="shrink-0">正在阅读</span>
          <b className="truncate" title={current.title}>
            {bookTitle(current)}
          </b>
          <span className="ml-auto">{progressLabel(current)}</span>
          <ChevronRight />
        </button>
      )}
      <div className="row flex-wrap mb-7">
        <b>阅读成就</b>
        {stats.achievements.map((n: string) => (
          <span className="row" key={n}>
            <Award size={17} />
            {n}
          </span>
        ))}
        {!stats.achievements.length && <small>开始阅读，点亮第一项成就</small>}
      </div>
      <h3>读完的书</h3>
      <div className="gridbooks mt-5">
        {books
          .filter((b) => stats.finished.includes(b.book_id))
          .map((b) => (
            <button
              className="block"
              title={b.title}
              key={b.book_id}
              onClick={() => read(b)}
            >
              <Cover b={b} />
            </button>
          ))}
      </div>
    </div>
  );
}
