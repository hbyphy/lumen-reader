import { useEffect, useRef, useState } from "react";
import {
  UserRound,
  RefreshCw,
  BookOpen,
  ChevronDown,
  Download,
  FileJson,
  Globe,
  Import,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { api, type Data } from "./api";
import Sources, { type Source, type Trial } from "./Sources";
import {
  catalog,
  fields,
  type Edition,
  type Field,
  type Filters,
  type Group,
} from "./catalog";
import { DownloadProgress, pending, type useDownloads } from "./Downloads";
import "./online.css";

type Site = { site: string; enabled: boolean };
type Account = {
  status: "signed" | "guest" | "saved" | "unknown";
  persistent: boolean;
};
const Z = "zlibrary";
const tabs = ["搜书", "书源管理", "下载管理"] as const;
const icons = [Search, SlidersHorizontal, Download];
function SiteSettings({
  site,
  changed,
  manage,
  sources,
}: {
  site: Site;
  changed: (v: Site) => void;
  manage: () => void;
  sources: Source[];
}) {
  const [account, setAccount] = useState<Account>();
  const [confirm, ask] = useState(false);
  const [draft, edit] = useState(site.site);
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [checking, check] = useState(false);
  const request = useRef(0);
  useEffect(() => {
    const turn = ++request.current;
    setAccount(undefined);
    ask(false);
    check(false);
    if (site.enabled)
      api("source_zlibrary", { action: "status", site: site.site })
        .then((result) => {
          if (turn !== request.current) return;
          setAccount(result as Account);
          if (result.recheck) session("verify", true);
        })
        .catch(() => {
          /* Stateless HTTP platforms have no WebKit session. */
        });
    return () => {
      request.current++;
    };
  }, [site.site, site.enabled]);
  async function session(
    action: "account" | "logout" | "verify",
    silent = false,
  ) {
    const turn = ++request.current;
    check(action === "verify");
    fail("");
    wait(action !== "verify");
    ask(false);
    try {
      const result = await api("source_zlibrary", { action, site: site.site });
      if (turn === request.current) setAccount(result as Account);
    } catch (e) {
      if (!silent && turn === request.current) fail(String(e));
    } finally {
      if (turn === request.current) {
        wait(false);
        check(false);
      }
    }
  }
  async function save(enabled: boolean, address: string) {
    wait(true);
    fail("");
    try {
      const next = (await api("source_zlibrary", {
        action: "configure",
        site: address,
        enabled,
      })) as Site;
      edit(next.site);
      changed(next);
    } catch (e) {
      fail(String(e));
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <h4>电子书平台</h4>
      <section className="online-entry">
        <Globe />
        <div className="grow min-w-0">
          <div className="row">
            <strong>Z-Library</strong>
            <span className="grow" />
            <button
              role="switch"
              aria-label="启用 Z-Library"
              aria-checked={site.enabled}
              disabled={busy || !site.site || draft !== site.site}
              onClick={() => save(!site.enabled, site.site)}
            >
              {site.enabled ? "已启用" : "已停用"}
            </button>
          </div>
          <form
            className="row site-form"
            onSubmit={(e) => {
              e.preventDefault();
              save(
                !!draft.trim() && (site.enabled || !site.site),
                draft.trim(),
              );
            }}
          >
            <input
              aria-label="Z-Library 站点"
              className="grow"
              type="text"
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              placeholder="HTTPS 站点域名"
              value={draft}
              onChange={(e) => {
                edit(e.target.value);
                fail("");
              }}
            />
            <button
              disabled={busy || draft.trim() === site.site}
              className="primary"
            >
              {draft.trim() ? "保存" : "移除站点"}
            </button>
          </form>
          {error && <p role="alert">{error}</p>}
          {account && site.enabled && (
            <div className="site-account row flex-wrap">
              <UserRound />
              <div className="grow">
                <div className="row account-state" role="status">
                  {confirm ? (
                    "清除此站点在 Lumen 中的登录数据？"
                  ) : (
                    <>
                      <span>Z-Library 账号</span>
                      <span
                        className={account.status === "signed" ? "signed" : ""}
                      >
                        {checking
                          ? "正在确认…"
                          : {
                              signed: "已登录",
                              guest: "未登录",
                              saved: "上次已登录",
                              unknown: "状态待确认",
                            }[account.status]}
                      </span>
                      <button
                        title="刷新登录状态"
                        aria-label="刷新登录状态"
                        disabled={checking || busy || draft !== site.site}
                        onClick={() => session("verify")}
                      >
                        <RefreshCw />
                      </button>
                    </>
                  )}
                </div>
                {!confirm && !account.persistent && (
                  <small>登录仅在本次使用期间有效</small>
                )}
              </div>
              {confirm ? (
                <>
                  <button disabled={busy} onClick={() => ask(false)}>
                    取消
                  </button>
                  <button disabled={busy} onClick={() => session("logout")}>
                    确认退出
                  </button>
                </>
              ) : (
                <>
                  {account.status !== "guest" && (
                    <button
                      disabled={busy || draft !== site.site}
                      onClick={() => ask(true)}
                    >
                      {account.status === "signed" || account.status === "saved"
                        ? "退出登录"
                        : "清除登录数据"}
                    </button>
                  )}
                  <button
                    className="account-login"
                    disabled={busy || draft !== site.site}
                    onClick={() => session("account")}
                  >
                    {account.status === "signed" || account.status === "saved"
                      ? "管理账号"
                      : "登录账号"}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </section>
      <h4>自定义书源</h4>
      <section className="online-entry">
        <FileJson />
        <div className="grow">
          <strong>阅读 · Legado</strong>
          <small>
            {sources.length
              ? "已导入 " +
                sources.length +
                " 个，" +
                sources.filter((x) => x.enabled && !x.reason).length +
                " 个可尝试搜书"
              : "从 JSON 文件、剪贴板或链接导入文字书源"}
          </small>
        </div>
        <button title="导入与管理书源" onClick={manage}>
          {sources.length ? "管理书源" : "导入书源"}
          <Import />
        </button>
      </section>
    </>
  );
}

// The result set owns these thumbnails. Switching tabs or filters does not
// discard a pending image, and a new search can release the old set.
const thumbs = new WeakMap<Edition, string>();
const fetching = new WeakMap<Edition, Promise<string>>();
function fetchThumb(site: string, book: Edition) {
  const pending = fetching.get(book);
  if (pending) return pending;
  const task = api("source_zlibrary", { action: "cover", site, url: book.url })
    .then(async ({ thumbnail }) => {
      if (!thumbnail?.startsWith("data:image/jpeg;base64,/9j/")) return "";
      const img = new Image();
      img.src = thumbnail;
      await img.decode();
      thumbs.set(book, thumbnail);
      return thumbnail as string;
    })
    .finally(() => fetching.delete(book));
  fetching.set(book, task);
  return task;
}

// Keep edition URLs inside the catalog. The WebView never loads remote
// images directly, and only asks for thumbnails near the visible rows.
function OnlineCover({
  site,
  book,
  tags,
}: {
  site: string;
  book?: Edition;
  tags: string[];
}) {
  const node = useRef<HTMLSpanElement>(null);
  const [image, setImage] = useState(
    () => book?.thumbnail || (book && thumbs.get(book)),
  );
  const url = book?.has_cover ? book.url : "";
  useEffect(() => {
    const target = node.current;
    if (!target || !book || !url || !site || image !== undefined) return;
    let active = true;
    let retry: number | undefined;
    const load = async () => {
      const src = await fetchThumb(site, book).catch(() => "");
      if (!active) return;
      if (src) setImage(src);
      else if (retry === undefined) retry = window.setTimeout(load, 1300);
    };
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        void load();
      },
      { rootMargin: "220px 0px" },
    );
    observer.observe(target);
    return () => {
      active = false;
      observer.disconnect();
      clearTimeout(retry);
    };
  }, [site, book, url, image]);
  return (
    <span ref={node} className="online-spine" aria-hidden="true">
      {image ? (
        <img src={image} alt="" onError={() => setImage("")} />
      ) : tags.length === 1 ? (
        tags[0]
      ) : (
        <BookOpen />
      )}
    </span>
  );
}

export default function Online({
  visible: onScreen,
  manage,
  managing,
  downloads,
  books,
  read,
}: {
  visible: boolean;
  manage: () => void;
  managing: boolean;
  downloads: ReturnType<typeof useDownloads>;
  books: Data[];
  read: (b: Data) => void;
}) {
  const [tab, switchTo] = useState<(typeof tabs)[number]>("搜书");
  const [site, setSite] = useState<Site>();
  const [sources, setSources] = useState<Source[]>([]);
  const [error, fail] = useState("");
  const [query, type] = useState("");
  const [term, searched] = useState("");
  const [selected, setSelected] = useState<string[]>([Z]);
  const [filter, filterBy] = useState("");
  const [provider, selectProvider] = useState("");
  const [filters, apply] = useState<Filters>({});
  function scope(id: string) {
    selectProvider(id);
    apply({});
  }
  const [groups, show] = useState<Group[]>([]);
  const [trial, preview] = useState<Trial>();
  const ticket = useRef(0);
  function reset() {
    ++ticket.current;
    scope("");
    show([]);
    searched("");
    filterBy("");
  }
  // Keep the current query, results and filters when visiting the local shelf.
  const opened = onScreen || !!site;
  useEffect(() => {
    if (!onScreen) {
      switchTo("搜书");
      preview(undefined);
    }
  }, [onScreen]);
  useEffect(() => {
    if (!opened || managing) return;
    let active = true;
    api("source_list")
      .then((v) => {
        if (!active) return;
        setSite(v.zlibrary);
        setSources(v.items);
        fail("");
        setSelected((ids) =>
          ids.filter((id) =>
            id === Z
              ? v.zlibrary.enabled
              : v.items.some(
                  (x: Source) => x.id === id && x.enabled && !x.reason,
                ),
          ),
        );
        reset();
      })
      .catch((e) => {
        if (active) fail(String(e));
      });
    return () => {
      active = false;
      ticket.current++;
    };
  }, [managing, opened]);
  if (!onScreen) return null;

  const available = sources.filter((x) => x.enabled && !x.reason);
  const providers: Source[] = site?.enabled
    ? [
        {
          id: Z,
          name: "Z-Library",
          host: site.site.replace(/^https:\/\//, ""),
          enabled: true,
          group: "",
        },
        ...available,
      ]
    : available;
  const active = providers.filter((p) => selected.includes(p.id));
  const needle = filter.trim().toLowerCase();
  // Keep every destination visible even when filtering a large catalog.
  const visible =
    !needle && providers.length <= 80
      ? providers
      : [
          ...active,
          ...providers.filter(
            (p) =>
              !selected.includes(p.id) &&
              (!needle ||
                [p.name, p.host, p.group].some((v) =>
                  v?.toLowerCase().includes(needle),
                )),
          ),
        ];
  const canSearch =
    active.length > 0 &&
    !!query.trim() &&
    !(term === query.trim() && groups.some((g) => !g.error && !g.items));
  const count = downloads.rows.filter(pending).length;
  const option = (p: Source) => {
    const checked = selected.includes(p.id);
    return (
      <label key={p.id} className="online-provider">
        <input
          type="checkbox"
          aria-label={p.name}
          checked={checked}
          disabled={!checked && active.length >= 5}
          onChange={() =>
            setSelected(
              checked
                ? selected.filter((id) => p.id !== id)
                : [...selected, p.id],
            )
          }
        />
        <span>{p.name}</span>
        <small>{p.host}</small>
      </label>
    );
  };
  function search() {
    const keyword = query.trim();
    if (!canSearch) return;
    const turn = ++ticket.current;
    searched(keyword);
    scope("");
    show(active.map((source) => ({ source })));
    for (const source of active) querySource(source, keyword, turn);
  }
  function querySource(source: Source, keyword: string, turn: number) {
    const complete = (patch: Partial<Group>) => {
      if (ticket.current === turn)
        show((old) =>
          old.map((g) =>
            g.source.id === source.id ? { source, ...patch } : g,
          ),
        );
    };
    complete({});
    const work =
      source.id === Z
        ? api("source_zlibrary", {
            action: "search",
            keyword,
            site: site?.site,
          })
        : api("source_query", { action: "search", keyword, id: source.id });
    work
      .then((r) => complete({ items: r.items }))
      .catch((e) => complete({ error: String(e) }));
  }
  function receive() {
    switchTo("下载管理");
    downloads.pick();
  }
  function openButton(id?: number) {
    const local = id && books.find((b) => b.book_id === id);
    return local ? (
      <button className="primary" onClick={() => read(local)}>
        <BookOpen />
        开始阅读
      </button>
    ) : null;
  }
  const { rows, options } = catalog(groups, provider, filters);
  const waiting = groups.some(
    (g) => (!provider || g.source.id === provider) && !g.items && !g.error,
  );
  const filtered = Object.values(filters).some(Boolean);
  function versionAction(source: Source, b: Edition) {
    const row = downloads.rows.find((r) => r.id === b.url);
    const supported = b.format === "EPUB" || b.format === "TXT";
    if (row && pending(row)) return <DownloadProgress row={row} />;
    return source.id !== Z ? (
      <button
        className="online-trial"
        onClick={() => preview({ source, book: b })}
      >
        <BookOpen />
        目录与试读
      </button>
    ) : (
      openButton(row?.bookId || b.book_id) ||
        (row?.bookId && row.error ? <small>已入库</small> : null) ||
        (supported ? (
          <button
            className="primary"
            disabled={!!count}
            onClick={() => downloads.download(site!.site, b)}
          >
            <Download />
            {row?.error ? "重试" : "下载并入库"}
          </button>
        ) : (
          <small>暂不支持此格式</small>
        ))
    );
  }
  function edition(source: Source, b: Edition, i: number, multiple: boolean) {
    const row = downloads.rows.find((r) => r.id === b.url);
    return (
      <div className="edition-row" key={source.id + "-" + i}>
        <div className="grow min-w-0">
          <div className="row flex-wrap">
            <span className="edition-source">{source.name}</span>
            {b.format && <b>{b.format}</b>}
            {[b.language, b.size].filter(Boolean).join(" · ")}
          </div>
          {(b.publisher || b.year || b.isbn) && (
            <small>
              {[b.publisher, b.year, b.isbn && "ISBN " + b.isbn]
                .filter(Boolean)
                .join(" · ")}
            </small>
          )}
          {multiple && row?.error && <p role="alert">{row.error}</p>}
        </div>
        {multiple && versionAction(source, b)}
      </div>
    );
  }
  return (
    <div className="shelf online">
      <div className="row heading">
        <h1>在线书库</h1>
        <span className="grow" />
        <div className="seg">
          {tabs.map((name, i) => {
            const Icon = icons[i];
            return (
              <button
                key={name}
                className={tab === name ? "on" : ""}
                aria-pressed={tab === name}
                title={name}
                onClick={() => switchTo(name)}
              >
                <Icon />
                {name}
                {i === 2 && count > 0 ? " · " + count : ""}
              </button>
            );
          })}
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      {tab === "书源管理" && site && (
        <SiteSettings
          key={site.site}
          site={site}
          manage={manage}
          sources={sources}
          changed={(v) => {
            setSite(v);
            reset();
            setSelected((ids) =>
              v.enabled
                ? [Z, ...ids.filter((x) => x !== Z)].slice(0, 5)
                : ids.filter((x) => x !== Z),
            );
          }}
        />
      )}
      {tab === "下载管理" && (
        <>
          <div className="row flex-wrap">
            <button onClick={receive} className="primary">
              <Import />
              导入已下载的书
            </button>
            <span className="grow" />
            {downloads.rows.some((x) => !pending(x)) && (
              <button onClick={downloads.clear}>清除记录</button>
            )}
          </div>
          <h4>本次会话</h4>
          {!downloads.rows.length && (
            <p className="online-help">
              还没有下载记录。浏览器下载的图书可以拖入窗口，或点击上方按钮导入。
            </p>
          )}
          {downloads.rows.map((row) => (
            <div key={row.id} className="online-entry">
              <BookOpen />
              <div className="grow min-w-0">
                <strong>{row.name}</strong>
                {pending(row) ? (
                  <DownloadProgress row={row} />
                ) : (
                  <small>
                    {row.error ||
                      (row.duplicate ? "书库中已有这本书" : "已入库")}
                  </small>
                )}
              </div>
              {openButton(row.bookId)}
            </div>
          ))}
        </>
      )}
      {tab === "搜书" && site && (
        <>
          <form
            className="row online-search"
            onSubmit={(e) => {
              e.preventDefault();
              search();
            }}
          >
            <label className="find grow">
              <Search />
              <input
                aria-label="在线搜索"
                placeholder="输入书名或作者"
                type="search"
                maxLength={128}
                spellCheck={false}
                value={query}
                onChange={(e) => {
                  type(e.target.value);
                  if (!e.target.value) reset();
                }}
              />
            </label>
            <button className="primary" disabled={!canSearch}>
              搜索
            </button>
          </form>
          {!term ? (
            <section className="online-scope">
              <div className="row">
                <h4 className="grow">搜索范围</h4>
                {providers.length > 6 && (
                  <input
                    type="search"
                    placeholder="筛选书源"
                    value={filter}
                    onChange={(e) => filterBy(e.target.value)}
                  />
                )}
                {providers.length > 1 && (
                  <small>已选 {active.length} 个，最多 5 个</small>
                )}
              </div>
              {!providers.length && (
                <p>还没有可用书源，请在书源管理中启用或导入。</p>
              )}
              {visible.slice(0, 80).map(option)}
              {visible.length > 80 && (
                <small>仅显示前 80 个书源，请输入名称或域名筛选。</small>
              )}
              {!visible.length && needle && <small>没有匹配的书源</small>}
              <button
                className="online-add"
                title="导入与管理书源"
                onClick={manage}
              >
                <FileJson />
                导入与管理文字书源
              </button>
            </section>
          ) : (
            <>
              <div className="row online-query">
                <span className="grow">
                  “{term}” · {rows.length} 本{waiting ? " · 正在搜索…" : ""}
                </span>
                <button onClick={reset}>
                  <X />
                  更改范围
                </button>
              </div>
              <section className="online-results">
                <div className="row flex-wrap result-filters">
                  {groups.length > 1 && (
                    <div className="row flex-wrap source-tabs">
                      <button
                        aria-pressed={!provider}
                        onClick={() => scope("")}
                      >
                        全部
                      </button>
                      {groups.map(({ source, items, error }) => (
                        <button
                          key={source.id}
                          title={source.host}
                          aria-pressed={provider === source.id}
                          onClick={() => scope(source.id)}
                        >
                          {source.name}{" "}
                          <small>{items?.length ?? (error ? "!" : "…")}</small>
                        </button>
                      ))}
                    </div>
                  )}
                  <span className="grow" />
                  {(Object.keys(fields) as Field[]).map(
                    (key) =>
                      options[key].size > 0 && (
                        <select
                          key={key}
                          aria-label={fields[key]}
                          value={filters[key] || ""}
                          onChange={(e) =>
                            apply({ ...filters, [key]: e.target.value })
                          }
                        >
                          <option value="">全部{fields[key]}</option>
                          {[...options[key]].sort().map((value) => (
                            <option key={value}>{value}</option>
                          ))}
                        </select>
                      ),
                  )}
                  {filtered && (
                    <button onClick={() => apply({})}>清空筛选</button>
                  )}
                </div>
                {groups.map(
                  ({ source, error }) =>
                    error &&
                    (!provider || source.id === provider) && (
                      <div
                        className="row flex-wrap result-error"
                        key={source.id}
                        role="status"
                      >
                        <strong>{source.name}</strong>
                        <span className="grow">{error}</span>
                        <button
                          onClick={() =>
                            querySource(source, term, ticket.current)
                          }
                        >
                          重试
                        </button>
                        <button onClick={() => switchTo("书源管理")}>
                          书源管理
                        </button>
                      </div>
                    ),
                )}
                {!rows.length &&
                  !waiting &&
                  (filtered ||
                    groups.some(
                      (g) => (!provider || g.source.id === provider) && g.items,
                    )) && (
                    <div role="status">
                      {filtered ? "没有符合筛选条件的版本" : "未找到相关图书"}
                    </div>
                  )}
                {rows.map(([key, versions]) => {
                  const { book: b, source } = versions[0];
                  const multiple = versions.length > 1;
                  const cover =
                    versions.find((v) => v.book.thumbnail)?.book ||
                    versions.find((v) => v.source.id === Z && v.book.has_cover)
                      ?.book;
                  const activeRow =
                    multiple &&
                    downloads.active &&
                    versions.some((v) => v.book.url === downloads.active?.id)
                      ? downloads.active
                      : undefined;
                  const failure = downloads.rows.find(
                    (r) => r.id === b.url,
                  )?.error;
                  const tags = [
                    ...new Set(versions.map((v) => v.book.format || "试读")),
                  ];
                  const names = [
                    ...new Set(versions.map((v) => v.source.name)),
                  ];
                  return (
                    <article key={key} className="online-book">
                      <div className="row">
                        <OnlineCover
                          key={cover?.url || key}
                          site={site.site}
                          book={cover}
                          tags={tags}
                        />
                        <div className="grow min-w-0">
                          <strong>{b.name}</strong>
                          <small>
                            {[b.author, !multiple && b.year]
                              .filter(Boolean)
                              .join(" · ")}
                          </small>
                          <small>
                            {[
                              names.join("、"),
                              !multiple && b.language,
                              tags.join(" / "),
                              !multiple && b.size,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </small>
                        </div>
                        {!multiple && versionAction(source, b)}
                        {activeRow && <DownloadProgress row={activeRow} />}
                      </div>
                      {!multiple && failure && <p role="alert">{failure}</p>}
                      {(multiple || b.publisher || b.isbn) && (
                        <details className="online-edition">
                          <summary>
                            {multiple
                              ? versions.length + " 个版本"
                              : "出版信息"}{" "}
                            <ChevronDown />
                          </summary>
                          <div>
                            {versions.map(({ source, book }, i) =>
                              edition(source, book, i, multiple),
                            )}
                          </div>
                        </details>
                      )}
                    </article>
                  );
                })}
              </section>
            </>
          )}
        </>
      )}
      {trial && <Sources trial={trial} close={() => preview(undefined)} />}
    </div>
  );
}
