import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Clipboard,
  FileJson,
  Globe,
  Link2,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { api, choose, Data } from "./api";
import "./sources.css";

export type Source = {
  id: string;
  name: string;
  group: string;
  host: string;
  enabled: boolean;
  reason?: string;
  exists?: boolean;
  raw?: Data;
};
export type Entry = { name: string; author: string; url: string };
export type Trial = { source: Source; book: Entry };
const noPaths: string[] = [];
type Stage = "home" | "import" | "preview" | "search" | "toc" | "chapter";
const modes = ["本地文件", "粘贴 JSON", "网络导入"];
const headings: Record<Stage, string> = {
  home: "书源管理",
  import: "导入书源",
  preview: "确认导入",
  search: "书源搜书",
  toc: "目录",
  chapter: "试读",
};

export default function Sources({
  paths = noPaths,
  trial,
  close,
}: {
  paths?: string[];
  trial?: Trial;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const ticket = useRef(0);
  const [stage, go] = useState<Stage>(trial ? "toc" : "home");
  const [saved, setSaved] = useState<Source[]>([]);
  const [preview, setPreview] = useState<Source[]>([]);
  const [summary, report] = useState("");
  const [mode, setMode] = useState(0);
  const [paste, setPaste] = useState(""),
    [url, setUrl] = useState("");
  const [filter, setFilter] = useState(""),
    [scope, setScope] = useState("all"),
    [limit, setLimit] = useState(80);
  const [selected, pick] = useState(new Set<string>());
  const [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [notice, note] = useState("");
  const [confirm, ask] = useState(false);
  const [source, setSource] = useState<Source | undefined>(trial?.source);
  const [keyword, setKeyword] = useState("");
  const [books, results] = useState<Entry[]>([]),
    [book, setBook] = useState<Entry | undefined>(trial?.book);
  const [toc, chapters] = useState<Entry[]>([]),
    [index, position] = useState(0);
  const [content, text] = useState("");
  const importing = stage === "preview";
  const entries = importing ? preview : saved;
  const needle = filter.trim().toLowerCase();
  const visible = entries.filter(
    (v) =>
      (scope === "all" || (scope === "ready" ? !v.reason : !!v.reason)) &&
      (!needle ||
        [v.name, v.group, v.host || v.id].some((x) =>
          x.toLowerCase().includes(needle),
        )),
  );
  const all = visible.length > 0 && visible.every((v) => selected.has(v.id));
  const chosen = entries.filter((v) => selected.has(v.id));
  const updates = chosen.filter((v) => v.exists).length;
  function navigate(next: Stage) {
    ticket.current++;
    wait(false);
    fail("");
    note("");
    ask(false);
    pick(new Set());
    setFilter("");
    setScope("all");
    setLimit(80);
    go(next);
  }
  function back() {
    if (confirm) {
      ask(false);
      return;
    }
    if (
      stage === "home" ||
      (trial && stage === "toc") ||
      (stage === "import" && !saved.length)
    ) {
      close();
      return;
    }
    navigate(
      stage === "preview"
        ? "import"
        : stage === "toc"
          ? "search"
          : stage === "chapter"
            ? "toc"
            : "home",
    );
  }
  async function perform(work: () => Promise<() => void>) {
    const turn = ++ticket.current;
    fail("");
    note("");
    wait(true);
    try {
      const done = await work();
      if (turn === ticket.current) {
        wait(false);
        done();
      }
    } catch (e) {
      if (turn === ticket.current) {
        fail(String(e));
        wait(false);
      }
    }
  }
  const load = async () => (await api("source_list")).items as Source[];
  const inspect = async (input: Data) =>
    perform(async () => {
      const r = await api("source_preview", input);
      const rows = r.items as Source[];
      return () => {
        navigate("preview");
        setPreview(rows);
        pick(new Set(rows.filter((v) => !v.exists).map((v) => v.id)));
        const count = rows.filter((v) => v.exists).length;
        report(
          [
            rows.length + " 条",
            count && count + " 条已存在，勾选可更新",
            r.invalid && "跳过 " + r.invalid + " 条无效记录",
            r.duplicates && "已合并 " + r.duplicates + " 条重复项",
            r.files_failed && r.files_failed + " 个文件失败",
            ...r.warnings,
          ]
            .filter(Boolean)
            .join(" · "),
        );
      };
    });
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => {
      ticket.current++;
      el.close();
    };
  }, []);
  useEffect(() => {
    if (trial) {
      lookup("toc", trial.book);
      return;
    }
    perform(async () => {
      const list = await load();
      return () => {
        setSaved(list);
        navigate(paths.length || !list.length ? "import" : "home");
        if (paths.length) {
          setMode(0);
          inspect({ paths });
        }
      };
    });
  }, [paths, trial]);
  function change(action: "enable" | "disable" | "remove", ids: string[]) {
    perform(async () => {
      const r = await api("source_change", { action, ids });
      const items = await load();
      return () => {
        setSaved(items);
        pick(new Set());
        ask(false);
        note(
          { remove: "已移除", enable: "已启用", disable: "已停用" }[action] +
            " " +
            r.changed +
            " 个书源",
        );
      };
    });
  }
  function save() {
    perform(async () => {
      const r = await api("source_import", {
        items: chosen.map((v) => v.raw),
        replace: updates > 0,
      });
      const items = await load();
      return () => {
        setSaved(items);
        navigate("home");
        setPreview([]);
        setPaste("");
        setUrl("");
        note(
          "已导入 " +
            r.changed +
            " 个书源" +
            (updates ? "，含 " + updates + " 个更新" : ""),
        );
      };
    });
  }
  function select(ids: string[], checked: boolean) {
    const next = new Set(selected);
    ids.forEach((id) => (checked ? next.add(id) : next.delete(id)));
    pick(next);
    ask(false);
  }
  function lookup(action: "search" | "toc" | "chapter", target?: Entry, i = 0) {
    perform(async () => {
      const r = await api("source_query", {
        id: source!.id,
        action,
        keyword,
        url: target?.url,
      });
      return () => {
        navigate(action);
        if (action === "search") {
          results(r.items);
          if (!r.items.length) note("未找到图书，请更换关键词或检查规则");
        }
        if (action === "toc") {
          setBook(target);
          chapters(r.items);
          if (!r.items.length) note("未找到章节，请检查目录规则");
        }
        if (action === "chapter") {
          position(i);
          text(r.content);
        }
      };
    });
  }
  const browse = stage === "home" || importing;
  const canBack = stage !== "home" && (stage !== "import" || saved.length > 0);
  return (
    <dialog
      ref={dialog}
      className="source-dialog"
      aria-label={headings[stage]}
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        back();
      }}
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
    >
      <section className="source-panel">
        <div className="source-head row">
          {canBack ? (
            <button title="返回" onClick={back}>
              <ArrowLeft />
            </button>
          ) : (
            <Globe />
          )}
          <h3>{headings[stage]}</h3>
          {stage === "home" && <small>{saved.length} 个</small>}
          <span className="grow" />
          {stage === "home" && (
            <button
              disabled={busy}
              className="primary"
              onClick={() => navigate("import")}
            >
              <Plus />
              导入书源
            </button>
          )}
          <button title="关闭书源管理" onClick={close}>
            <X />
          </button>
        </div>
        {stage === "import" && (
          <>
            <div className="source-tabs seg">
              {[FileJson, Clipboard, Link2].map((Icon, i) => (
                <button
                  key={i}
                  disabled={busy}
                  className={mode === i ? "on" : ""}
                  onClick={() => {
                    fail("");
                    setMode(i);
                  }}
                >
                  <Icon />
                  {modes[i]}
                </button>
              ))}
            </div>
            <div className="source-input" key={mode}>
              {mode === 0 ? (
                <button
                  className="source-drop"
                  disabled={busy}
                  onClick={async () => {
                    const files = await choose("source");
                    if (files.length) inspect({ paths: files });
                  }}
                >
                  <FileJson />
                  <b>选择 JSON 文件</b>
                  <small>也可以把一个或多个文件拖进窗口</small>
                </button>
              ) : mode === 1 ? (
                <textarea
                  autoFocus
                  aria-label="书源 JSON"
                  spellCheck={false}
                  placeholder={
                    '粘贴单个书源或书源数组，例如\n[{"bookSourceName":"书源名称","bookSourceUrl":"https://example.org"}]'
                  }
                  value={paste}
                  onChange={(e) => setPaste(e.target.value)}
                />
              ) : (
                <label>
                  书源地址
                  <input
                    autoFocus
                    aria-label="书源地址"
                    placeholder="https://example.org/sources.json"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                  />
                  <small>
                    支持公开的 JSON
                    网址和阅读的书源导入链接。预览时将访问该网址。
                  </small>
                </label>
              )}
            </div>
            <small>
              支持「阅读」Legado
              书源。导入前可逐条选择，含脚本的规则只保存，不执行。
            </small>
            {mode !== 0 && (
              <div className="source-foot">
                <button
                  className="primary"
                  disabled={busy || !(mode === 1 ? paste : url).trim()}
                  onClick={() =>
                    inspect(mode === 1 ? { text: paste } : { url })
                  }
                >
                  预览书源
                  <ArrowRight />
                </button>
              </div>
            )}
          </>
        )}
        {browse && (
          <>
            {importing && <small className="source-summary">{summary}</small>}
            <div className="row source-tools">
              <label className="find grow">
                <Search />
                <input
                  type="search"
                  aria-label="筛选书源"
                  placeholder="名称、分组或网站"
                  value={filter}
                  onChange={(e) => {
                    setFilter(e.target.value);
                    setLimit(80);
                  }}
                />
              </label>
              <select
                value={scope}
                onChange={(e) => {
                  setScope(e.target.value);
                  setLimit(80);
                }}
                aria-label="规则类型"
              >
                <option value="all">全部书源</option>
                <option value="ready">可尝试搜书</option>
                <option value="stored">仅保存</option>
              </select>
            </div>
            <label className="source-check">
              <input
                type="checkbox"
                aria-label="全选当前结果"
                checked={all}
                disabled={!visible.length || busy}
                onChange={() =>
                  select(
                    visible.map((v) => v.id),
                    !all,
                  )
                }
              />
              全选当前结果（{visible.length}）
            </label>
            <div className="source-list scroll" key={stage + scope + filter}>
              {visible.slice(0, limit).map((v) => (
                <div key={v.id} className="source-row">
                  <label>
                    <input
                      type="checkbox"
                      checked={selected.has(v.id)}
                      aria-label={v.name}
                      disabled={busy}
                      onChange={(e) => select([v.id], e.target.checked)}
                    />
                    <span>
                      <b>{v.name}</b>
                      <small>
                        {[v.group, v.host || "非标准网址"]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                    </span>
                  </label>
                  {v.exists && <small>已存在</small>}
                  {v.reason ? (
                    <small className="source-reason" title={v.reason}>
                      仅保存 · {v.reason}
                    </small>
                  ) : importing ? (
                    <small>{v.enabled ? "可尝试搜书" : "已停用"}</small>
                  ) : (
                    <button
                      disabled={!v.enabled || busy}
                      onClick={() => {
                        setSource(v);
                        setKeyword("");
                        results([]);
                        navigate("search");
                      }}
                    >
                      <Search />
                      搜书
                    </button>
                  )}
                  {!importing && (
                    <button
                      className="source-switch"
                      role="switch"
                      title={v.enabled ? "停用" : "启用"}
                      aria-checked={v.enabled}
                      disabled={busy}
                      onClick={() =>
                        change(v.enabled ? "disable" : "enable", [v.id])
                      }
                    >
                      <i />
                    </button>
                  )}
                </div>
              ))}
              {!busy && !visible.length && (
                <p>{entries.length ? "没有匹配的书源" : "尚未导入书源"}</p>
              )}
              {limit < visible.length && (
                <button onClick={() => setLimit(limit + 80)}>显示更多</button>
              )}
            </div>
            <div className="source-foot">
              {confirm ? (
                <>
                  <span className="grow">
                    移除这 {chosen.length} 个书源？本地图书会保留。
                  </span>
                  <button onClick={() => ask(false)}>取消</button>
                  <button
                    className="remove-source"
                    disabled={busy}
                    onClick={() => change("remove", [...selected])}
                  >
                    确认移除
                  </button>
                </>
              ) : (
                <>
                  <small className="grow">
                    {chosen.length
                      ? "已选 " + chosen.length + " 个"
                      : importing
                        ? "请选择要导入的书源"
                        : "勾选后可批量管理"}
                  </small>
                  {importing ? (
                    <button
                      className="primary"
                      disabled={busy || !chosen.length}
                      onClick={save}
                    >
                      {updates
                        ? "导入并更新 " + updates + " 个已有书源"
                        : "导入所选"}
                    </button>
                  ) : chosen.length > 0 ? (
                    <>
                      <button
                        disabled={busy}
                        onClick={() => change("enable", [...selected])}
                      >
                        启用
                      </button>
                      <button
                        disabled={busy}
                        onClick={() => change("disable", [...selected])}
                      >
                        停用
                      </button>
                      <button
                        disabled={busy}
                        className="remove-source"
                        onClick={() => ask(true)}
                      >
                        <Trash2 />
                        移除
                      </button>
                    </>
                  ) : null}
                </>
              )}
            </div>
          </>
        )}
        {!browse && stage !== "import" && (
          <>
            <small className="source-summary">
              {source?.name} · {source?.host}
              {stage !== "search" && "　/　" + book?.name}
            </small>
            {stage === "search" && (
              <>
                <form
                  className="row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    lookup("search");
                  }}
                >
                  <input
                    className="grow"
                    autoFocus
                    type="search"
                    placeholder="输入书名或作者"
                    aria-label="搜索此书源"
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                  />
                  <button
                    className="primary"
                    disabled={busy || !keyword.trim()}
                  >
                    <Search />
                    搜索
                  </button>
                </form>
                <small>
                  关键词会发送到当前站点。仅请求首个结果页，兼容性取决于站点规则。
                </small>
              </>
            )}
            {stage === "chapter" ? (
              <>
                <article className="source-chapter scroll" key={index}>
                  <h3>{toc[index].name}</h3>
                  {content}
                </article>
                <div className="source-foot">
                  <button
                    disabled={busy || !index}
                    onClick={() => lookup("chapter", toc[index - 1], index - 1)}
                  >
                    <ChevronLeft />
                    上一章
                  </button>
                  <small className="grow text-center">
                    {index + 1} / {toc.length}
                  </small>
                  <button
                    disabled={busy || index >= toc.length - 1}
                    onClick={() => lookup("chapter", toc[index + 1], index + 1)}
                  >
                    下一章
                    <ChevronRight />
                  </button>
                </div>
              </>
            ) : (
              <div className="source-list scroll" key={stage + keyword}>
                {(stage === "search" ? books : toc)
                  .slice(0, limit)
                  .map((v, i) => (
                    <button
                      className="source-result"
                      disabled={busy}
                      key={i}
                      onClick={() =>
                        lookup(stage === "search" ? "toc" : "chapter", v, i)
                      }
                    >
                      <span className="grow">{v.name}</span>
                      <small>{v.author}</small>
                      <ChevronRight />
                    </button>
                  ))}
                {(stage === "search" ? books : toc).length > limit && (
                  <button onClick={() => setLimit(limit + 80)}>显示更多</button>
                )}
              </div>
            )}
          </>
        )}
        {(busy || error || notice) && (
          <div
            role="status"
            className={error ? "source-error" : "source-notice"}
          >
            {busy ? "正在处理…" : error || notice}
          </div>
        )}
      </section>
    </dialog>
  );
}
