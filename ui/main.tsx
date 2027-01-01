import React, { useState, useEffect, useLayoutEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import Stats from "./Stats";
import Home from "./Home";
import {
  ChartSpline,
  Globe,
  Archive,
  ShieldCheck,
  Library,
  Heart,
  House,
  BookOpen,
  CheckCheck,
  Bookmark,
  Pause,
  PanelLeft,
  Settings,
  Plus,
  Search,
  LayoutGrid,
  List,
  FolderPlus,
  Images,
  Ellipsis,
  Star,
  X,
  Folder,
  Check,
} from "lucide-react";
import { api, choose, win, Data, progressLabel, statuses } from "./api";
import Cover, { forgetCover } from "./Cover";
import { bookTitle, suggestedTitle, shortAuthor } from "./bookTitle";
import Reader from "./ReadingView";
import Sources from "./Sources";
import Online from "./Online";
import { DownloadProgress, useDownloads } from "./Downloads";
import LibrarySettings, {
  libraryAppearance,
  libraryPreferences,
  useLibraryPreferences,
  type LibraryPrefs,
} from "./LibrarySettings";
import "./style.css";
const logo = new URL("./lumen.png", import.meta.url).href;
const nav = [
  ["home", "主页", House],
  ["all", "全部图书", Library],
  ["favorite", "我的收藏", Heart],
  ["reading", "在读", BookOpen],
  ["unread", "待读", Bookmark],
  ["finished", "已读", CheckCheck],
  ["paused", "搁置", Pause],
] as const;
function App({ initial }: { initial: LibraryPrefs }) {
  const [books, set] = useState<Data[]>([]),
    [settings, showSettings] = useState(false),
    [q, filter] = useState(""),
    [reading, open] = useState<Data>(),
    [edit, show] = useState<Data>(),
    [picked, pick] = useState<number[]>([]),
    [multi, mode] = useState(false),
    [msg, note] = useState(""),
    [busy, wait] = useState(false);
  const [library, changeLibrary] = useLibraryPreferences(initial, note);
  const { side, list, sort, shelf: key } = library;
  const go = (shelf: string) => changeLibrary({ shelf });
  const [sourcePaths, manageSources] = useState<string[]>();
  const [shelves, shelfList] = useState<Data[]>([]),
    [rule, shelfEdit] = useState<Data>(),
    [members, bookIds] = useState<{ key: string; ids: Set<number> }>();
  const libraryScroll = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    libraryScroll.current?.scrollTo(0, 0);
  }, [key]);
  const [backup, backupPanel] = useState(false),
    [restore, restorePath] = useState("");
  const [hits, H] = useState<Data[]>(),
    [rev, V] = useState(0);
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      const e = await api("events");
      if (stop) return;
      if (e.rev !== rev && e.rev) {
        V(e.rev);
        load();
      }
      if (
        e.jump?.stamp > Number(sessionStorage.jump || 0) &&
        Date.now() - e.jump.stamp < 30000
      ) {
        sessionStorage.jump = e.jump.stamp;
        const b = await api("get_book", { book_id: e.jump.book_id });
        showSettings(false);
        open({ ...b, pos: e.jump.start, preview: true });
      }
    };
    tick();
    const handle = setInterval(tick, 1300);
    return () => {
      stop = true;
      clearInterval(handle);
    };
  }, [rev]);
  useEffect(() => {
    api("list_shelves", { limit: 50000 }).then((r) => shelfList(r.items));
  }, [rev]);
  useEffect(() => {
    const r = shelves.find((v) => key === "s:" + v.name);
    if (!r) return;
    let active = true;
    api("list_books", { ...r, limit: 50000 }).then((v) => {
      if (active)
        bookIds({ key, ids: new Set(v.items.map((b: Data) => b.book_id)) });
    });
    return () => {
      active = false;
    };
  }, [shelves, key, books]);
  // A slow pre-import snapshot must not replace a newer list after a download.
  const lastLoad = useRef(0);
  const load = async () => {
    const turn = ++lastLoad.current;
    const v = await api("list_books", { limit: 50000 });
    if (turn === lastLoad.current) set(v.items);
  };
  const downloads = useDownloads((book) => {
    if (book?.book_id) {
      // Don't allow an older in-flight snapshot to remove the new book.
      ++lastLoad.current;
      set((old) =>
        old.some((item) => item.book_id === book.book_id)
          ? old
          : [book, ...old],
      );
    }
    void load().catch(() => note("已入库，书库列表暂未刷新"));
  });
  const update = async (b: Data, v: Data) => {
    await api("update_book", { book_id: b.book_id, ...v });
    if ("cover_path" in v) forgetCover(b.book_id);
    await load();
  };
  const [folders, offer] = useState<string[]>([]);
  async function imports(paths: string[], comic = false) {
    const configs = paths.filter((p) => /\.json$/i.test(p));
    if (configs.length) manageSources(configs);
    paths = paths.filter((p) => !/\.json$/i.test(p));
    if (!paths.length) return;
    wait(true);
    const empty: string[] = [];
    let reason = "";
    let n = 0,
      d = 0,
      f = 0;
    try {
      for (const path of paths) {
        try {
          const r = await api("import_book", { path, comic_folder: comic });
          if (r.items?.length === 0) empty.push(path);
          for (const v of r.items || [r]) {
            if (v.error) f++;
            else if (v.duplicate) d++;
            else n++;
          }
        } catch (error) {
          reason = String(error);
          f++;
        }
      }
      await load();
      if (empty.length) offer(empty);
      if (n || d || f)
        note(
          paths.length === 1 && reason
            ? reason
            : "已导入 " +
                n +
                " 本" +
                (d ? " · 重复 " + d : "") +
                (f ? " · 失败 " + f : ""),
        );
      go("all");
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    load();
    const drop = win.onDragDropEvent((e) => {
      if (e.payload.type === "drop") imports(e.payload.paths);
    });
    const err = (e: PromiseRejectionEvent) => {
      note(String(e.reason));
      e.preventDefault();
    };
    window.addEventListener("unhandledrejection", err);
    const focus = () => load();
    window.addEventListener("focus", focus);
    return () => {
      drop.then((f) => f());
      window.removeEventListener("focus", focus);
      window.removeEventListener("unhandledrejection", err);
    };
  }, []);
  useEffect(() => {
    if (msg) {
      const t = setTimeout(() => note(""), 4200);
      return () => clearTimeout(t);
    }
  }, [msg]);
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (
        document.querySelector(".source-dialog[open],.library-settings[open]")
      )
        return;
      if (
        !reading &&
        e.metaKey &&
        !e.altKey &&
        !e.ctrlKey &&
        e.key === "," &&
        !e.isComposing
      ) {
        e.preventDefault();
        if (!document.querySelector(".shade")) showSettings(true);
        return;
      }
      if (e.metaKey && e.key === "o") choose("file").then(imports);
      if (e.metaKey && e.key === "f") {
        e.preventDefault();
        document.querySelector<HTMLInputElement>(".find input")?.focus();
      }
      if (e.key === "Escape") show(undefined);
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [reading]);
  const match = (b: Data, k: string) =>
    k === "all" ||
    (k.startsWith("s:") && members?.key === k && members.ids.has(b.book_id)) ||
    (k === "favorite"
      ? b.favorite
      : k.startsWith("c:")
        ? b.category === k.slice(2)
        : b.status === k);
  const needle = q.trim().toLowerCase();
  const rows = books
    .filter(
      (b) =>
        match(b, key) &&
        (!needle ||
          [b.title, bookTitle(b), b.tags, b.author, b.category].some((field) =>
            field.toLowerCase().includes(needle),
          )),
    )
    .sort((a, b) =>
      sort === "title"
        ? bookTitle(a).localeCompare(bookTitle(b), "zh")
        : b[sort] - a[sort],
    );
  const title = nav.find((n) => n[0] === key)?.[1] || key.slice(2);
  const read = (b: Data) =>
    multi
      ? pick(
          picked.includes(b.book_id)
            ? picked.filter((i) => i !== b.book_id)
            : [...picked, b.book_id],
        )
      : open(b);
  const reset = () => {
    mode(false);
    pick([]);
  };
  const navigate = (k: string) => {
    go(k);
    filter("");
    reset();
  };
  return (
    <div className="app" {...(reading ? {} : libraryAppearance(library))}>
      {reading ? (
        <Reader
          key={reading.book_id + "-" + reading.pos}
          openImmersive={library.openImmersive}
          rev={rev}
          book={reading}
          close={() => {
            open(undefined);
            load();
          }}
        />
      ) : (
        <>
          {side && (
            <aside className="sidebar">
              <div data-tauri-drag-region="" className="h-12 shrink-0" />
              <h2>
                <img
                  src={logo}
                  alt=""
                  width={36}
                  height={36}
                  draggable={false}
                />
                Lumen
              </h2>
              <div className="scroll grow">
                {nav.map(([k, label, Icon], i) => (
                  <React.Fragment key={k}>
                    {i === 3 && (
                      <>
                        <button
                          className={
                            "nav " + (key === "online" ? "active" : "")
                          }
                          title="在线书库"
                          onClick={() => navigate("online")}
                        >
                          <Globe />
                          在线书库
                          {downloads.active && key !== "online" && (
                            <DownloadProgress row={downloads.active} compact />
                          )}
                        </button>
                        <h5>阅读状态</h5>
                      </>
                    )}
                    <button
                      data-shelf={k}
                      className={"nav " + (key === k ? "active" : "")}
                      onClick={() => navigate(k)}
                    >
                      <Icon />
                      {label}
                      {k !== "home" && (
                        <small>
                          {books.filter((b) => match(b, k)).length || ""}
                        </small>
                      )}
                    </button>
                  </React.Fragment>
                ))}
                <div className="row justify-between mt-5 mb-1 pl-3">
                  <small>智能书架</small>
                  <button
                    title="添加智能书架"
                    onClick={() => shelfEdit({ name: "", rating: 0 })}
                  >
                    <Plus />
                  </button>
                </div>
                {shelves.map((r) => (
                  <button
                    key={r.name}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      shelfEdit(r);
                    }}
                    className={"nav " + (key === "s:" + r.name ? "active" : "")}
                    onClick={() => navigate("s:" + r.name)}
                  >
                    <Library />
                    {r.name}
                  </button>
                ))}
                {books.some((b) => b.category) && <h5>分类</h5>}
                {Array.from(
                  new Set(books.map((b) => b.category).filter(Boolean)),
                ).map((c) => (
                  <button
                    key={c}
                    className={"nav " + (key === "c:" + c ? "active" : "")}
                    onClick={() => navigate("c:" + c)}
                  >
                    <Folder />
                    {c}
                  </button>
                ))}
              </div>
              <button
                className={"nav " + (key === "stats" ? "active" : "")}
                onClick={() => navigate("stats")}
              >
                <ChartSpline />
                阅读统计
              </button>
              <button className="nav" onClick={() => backupPanel(true)}>
                <Archive />
                备份与恢复
              </button>
              <button
                className="nav"
                onClick={() => choose("folder").then(imports)}
              >
                <FolderPlus />
                导入文件夹
              </button>
              <button
                className="nav"
                title="将文件夹内的图片合成一本漫画"
                disabled={busy}
                onClick={() =>
                  choose("folder").then((paths) => imports(paths, true))
                }
              >
                <Images />
                漫画文件夹
              </button>
            </aside>
          )}
          <main>
            <header
              data-tauri-drag-region=""
              style={{ paddingLeft: side ? 24 : 88 }}
            >
              <button
                title="侧边栏"
                aria-expanded={side}
                onClick={() => changeLibrary({ side: !side })}
              >
                <PanelLeft />
              </button>
              <button
                title="书库设置 · ⌘,"
                aria-label="书库设置"
                aria-haspopup="dialog"
                onClick={() => showSettings(true)}
              >
                <Settings />
              </button>
              {!side && key !== "home" && (
                <button title="主页" onClick={() => navigate("home")}>
                  <House />
                </button>
              )}
              <div className="grow h-full" data-tauri-drag-region="" />
              {key === "online" ? (
                <button onClick={() => navigate("all")} title="返回本地书库">
                  <Library />
                  本地书库
                </button>
              ) : (
                <>
                  {!side && (
                    <button title="在线书库" onClick={() => navigate("online")}>
                      <Globe />
                      {downloads.active && (
                        <DownloadProgress row={downloads.active} compact />
                      )}
                    </button>
                  )}
                  <label className="find">
                    <Search />
                    <input
                      placeholder="书名、标签 · 回车搜全文"
                      onKeyDown={async (e) => {
                        if (e.key === "Enter" && q.trim())
                          H(
                            (
                              await api("search_library", {
                                query: q,
                                limit: 100,
                              })
                            ).items,
                          );
                      }}
                      value={q}
                      onChange={(e) => {
                        if (key === "home") go("all");
                        filter(e.target.value);
                      }}
                    />
                  </label>
                  {key === "home" ? (
                    <button title="全部图书" onClick={() => navigate("all")}>
                      <Library />
                      全部图书
                    </button>
                  ) : (
                    <div className="seg">
                      <button
                        title="网格"
                        className={!list ? "on" : ""}
                        onClick={() => changeLibrary({ list: false })}
                      >
                        <LayoutGrid />
                      </button>
                      <button
                        title="列表"
                        className={list ? "on" : ""}
                        onClick={() => changeLibrary({ list: true })}
                      >
                        <List />
                      </button>
                    </div>
                  )}
                </>
              )}
              <button
                className="primary"
                disabled={busy}
                onClick={() => choose("file").then(imports)}
              >
                <Plus />
                {busy ? "正在导入…" : "导入图书"}
              </button>
            </header>
            <section className="scroll grow" ref={libraryScroll}>
              <Online
                visible={key === "online"}
                manage={() => manageSources([])}
                managing={!!sourcePaths}
                downloads={downloads}
                read={read}
                books={books}
              />
              {key === "online" ? null : key === "home" ? (
                <Home
                  books={books}
                  read={read}
                  info={show}
                  library={() => navigate("all")}
                />
              ) : key === "stats" ? (
                <Stats books={books} read={read} />
              ) : (
                <div className="shelf">
                  <div className="row heading">
                    <h1>{title}</h1>
                    <small>{rows.length} 本</small>
                    <span className="grow" />
                    {multi && (
                      <button onClick={() => pick(rows.map((b) => b.book_id))}>
                        全选
                      </button>
                    )}
                    {multi && (
                      <button
                        disabled={!picked.length}
                        onClick={() => show({})}
                      >
                        编辑 {picked.length} 本
                      </button>
                    )}
                    <button onClick={() => (multi ? reset() : mode(true))}>
                      {multi ? "完成" : "选择"}
                    </button>
                    <select
                      value={sort}
                      onChange={(e) => changeLibrary({ sort: e.target.value })}
                    >
                      <option value="book_id">添加时间</option>
                      <option value="recent">上次打开时间</option>
                      <option value="title">书名</option>
                      <option value="rating">评分</option>
                    </select>
                  </div>
                  {!rows.length &&
                    !(key.startsWith("s:") && members?.key !== key) && (
                      <div className="empty">
                        <BookOpen size={46} strokeWidth={1.2} />
                        <h3>
                          {books.length
                            ? "没有符合条件的图书"
                            : "从第一本书开始"}
                        </h3>
                        <p>拖放 TXT、EPUB、Markdown、CBZ 或图片文件夹到这里</p>
                        <button
                          className="primary"
                          onClick={() => choose("file").then(imports)}
                        >
                          选择图书
                        </button>
                      </div>
                    )}
                  <div className={list ? "rows" : "gridbooks"}>
                    {rows.map((b) => (
                      <div
                        key={b.book_id}
                        data-book-id={b.book_id}
                        className={
                          "book " + (picked.includes(b.book_id) ? "chosen" : "")
                        }
                        onContextMenu={(e) => {
                          e.preventDefault();
                          show(b);
                        }}
                        onClick={() => read(b)}
                      >
                        <div
                          className="jacket"
                          title={[
                            b.display_title !== b.title && b.display_title,
                            b.title,
                            b.author,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                          role="img"
                          aria-label={[bookTitle(b), b.author]
                            .filter(Boolean)
                            .join(" · ")}
                        >
                          <Cover b={b} />
                          {multi && (
                            <span className="tick">
                              {picked.includes(b.book_id) && <Check />}
                            </span>
                          )}
                        </div>
                        {list ? (
                          <>
                            <div className="caption">
                              <b title={b.title}>{bookTitle(b)}</b>
                              <small title={b.author}>
                                {shortAuthor(b.author)}
                              </small>
                            </div>
                            <small>{b.format.toUpperCase()}</small>
                            <small>
                              {statuses[b.status]} · {progressLabel(b)}
                            </small>
                          </>
                        ) : b.recent || b.pos || b.status === "finished" ? (
                          <small className="read-percent" title="阅读进度">
                            {progressLabel(b)}
                          </small>
                        ) : (
                          <small className="new-book" aria-label="尚未打开">
                            NEW
                          </small>
                        )}
                        <button
                          className="more"
                          title="图书信息"
                          aria-label={bookTitle(b) + " · 图书信息"}
                          onClick={(e) => {
                            e.stopPropagation();
                            show(b);
                          }}
                        >
                          <Ellipsis />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </main>
          {settings && (
            <LibrarySettings
              prefs={library}
              change={changeLibrary}
              close={() => showSettings(false)}
            />
          )}
        </>
      )}
      {rule && (
        <div className="shade" onMouseDown={() => shelfEdit(undefined)}>
          <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
            <h3>智能书架</h3>
            {["name", "tags", "category", "author"].map((k, i) => (
              <label key={k}>
                {["名称", "标签", "分类", "作者"][i]}
                <input
                  value={rule[k] || ""}
                  onChange={(e) => shelfEdit({ ...rule, [k]: e.target.value })}
                />
              </label>
            ))}
            <label>
              最低星级
              <input
                type="number"
                min="0"
                max="5"
                value={rule.rating || 0}
                onChange={(e) =>
                  shelfEdit({ ...rule, rating: +e.target.value })
                }
              />
            </label>
            <label>
              阅读状态
              <select
                value={rule.status || ""}
                onChange={(e) => shelfEdit({ ...rule, status: e.target.value })}
              >
                <option value="">全部</option>
                {Object.entries(statuses).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="primary"
              disabled={!rule.name.trim()}
              onClick={async () => {
                await api(
                  "save_shelf",
                  Object.fromEntries(
                    Object.entries(rule).filter(([, v]) => v !== ""),
                  ),
                );
                shelfEdit(undefined);
                shelfList((await api("list_shelves")).items);
                navigate("s:" + rule.name);
              }}
            >
              保存规则
            </button>
            {shelves.some((r) => r.name === rule.name) && (
              <button
                onClick={async () => {
                  await api("delete_shelf", { name: rule.name });
                  shelfEdit(undefined);
                  navigate("all");
                }}
              >
                移除规则，保留图书
              </button>
            )}
          </div>
        </div>
      )}
      {backup && (
        <div
          className="shade"
          onMouseDown={() => {
            backupPanel(false);
            restorePath("");
          }}
        >
          <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
            <div className="row">
              <h3 className="grow">备份与恢复</h3>
              <button
                onClick={() => {
                  backupPanel(false);
                  restorePath("");
                }}
              >
                <X />
              </button>
            </div>
            <p>
              快照包含原件、阅读记录、批注和分析数据库。请单独备份在 Obsidian
              编辑的文件。
            </p>
            {restore ? (
              <>
                <small>
                  恢复将替换当前书库，并在本地保留恢复前的快照。仅选择你信任的备份。
                </small>
                <p className="break-all">{restore}</p>
                <button
                  className="primary"
                  onClick={async () => {
                    await api("restore_library", {
                      path: restore,
                      confirm: true,
                    });
                    location.reload();
                  }}
                >
                  确认恢复此备份
                </button>
              </>
            ) : (
              <>
                <button
                  className="primary"
                  onClick={async () => {
                    const [path] = await choose("save");
                    if (path) {
                      await api("backup_library", { path });
                      note("备份已保存");
                      backupPanel(false);
                    }
                  }}
                >
                  新建备份
                </button>
                <button
                  onClick={async () => {
                    const [path] = await choose("restore");
                    if (path) restorePath(path);
                  }}
                >
                  从备份恢复…
                </button>
              </>
            )}
          </div>
        </div>
      )}
      {hits && (
        <div className="shade" onMouseDown={() => H(undefined)}>
          <div
            className="modal results"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="row">
              <h3 className="grow">全文搜索 · {q}</h3>
              <button onClick={() => H(undefined)}>
                <X />
              </button>
            </div>
            {!hits.length && <small>没有找到相关段落</small>}
            {hits.map((h) => {
              const b = books.find((b) => b.book_id === h.book_id);
              return (
                <button
                  key={h.book_id + "-" + h.start}
                  onClick={() => {
                    open({ ...b, pos: h.start });
                    H(undefined);
                  }}
                >
                  <b title={b?.title}>
                    {b && bookTitle(b)}　{h.chapter_title}
                  </b>
                  <p>{h.content}</p>
                </button>
              );
            })}
          </div>
        </div>
      )}
      {edit && (
        <div className="shade" onMouseDown={() => show(undefined)}>
          <div
            className="modal book-info"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="row">
              <h3 className="grow">
                {edit.book_id
                  ? "图书信息"
                  : "批量编辑 · " + picked.length + " 本"}
              </h3>
              <button onClick={() => show(undefined)}>
                <X />
              </button>
            </div>
            {edit.book_id && (
              <>
                <div className="identity">
                  <button
                    className="edit-cover"
                    title="更换封面"
                    onClick={async () => {
                      const [p] = await choose("image");
                      if (p) show({ ...edit, cover_path: p });
                    }}
                  >
                    <Cover
                      b={books.find((b) => b.book_id === edit.book_id) ?? edit}
                    />
                    <span>{edit.cover_path ? "已选择" : "换封面"}</span>
                  </button>
                  <div className="name-fields">
                    <div className="row">
                      <label htmlFor="display-title">显示名</label>
                      <span className="grow" />
                      {edit.display_title ? (
                        <button
                          onClick={() => show({ ...edit, display_title: "" })}
                        >
                          恢复自动
                        </button>
                      ) : suggestedTitle(edit.title) !== edit.title ? (
                        <button
                          onClick={() =>
                            show({ ...edit, display_title: edit.title })
                          }
                        >
                          使用全名
                        </button>
                      ) : null}
                    </div>
                    <input
                      id="display-title"
                      value={edit.display_title ?? ""}
                      placeholder={suggestedTitle(edit.title)}
                      onChange={(e) =>
                        show({ ...edit, display_title: e.target.value })
                      }
                    />
                    <small>
                      {edit.display_title?.trim()
                        ? "自定义显示名，保留完整书名"
                        : "自动显示，可输入自定义书名"}
                    </small>
                  </div>
                </div>
                <details className="full-name">
                  <summary title={edit.title}>
                    完整书名<span>{edit.title}</span>
                  </summary>
                  <textarea
                    aria-label="完整书名"
                    rows={3}
                    value={edit.title}
                    onChange={(e) => show({ ...edit, title: e.target.value })}
                  />
                </details>
              </>
            )}
            {(edit.book_id
              ? ["author", "category", "tags"]
              : ["category", "tags"]
            ).map((k) => (
              <label key={k}>
                {{ author: "作者", category: "分类", tags: "标签" }[k]}
                <input
                  value={edit[k] ?? ""}
                  placeholder={k === "tags" ? "用逗号分隔" : ""}
                  onChange={(e) => show({ ...edit, [k]: e.target.value })}
                />
              </label>
            ))}
            <label>
              状态
              <select
                value={edit.status || ""}
                onChange={(e) => show({ ...edit, status: e.target.value })}
              >
                {!edit.book_id && (
                  <option disabled value="">
                    保持原样
                  </option>
                )}
                {Object.entries(statuses).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <div className="row">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  onClick={() =>
                    show({ ...edit, rating: n === edit.rating ? 0 : n })
                  }
                >
                  <Star
                    color="#ba8d42"
                    fill={edit.rating >= n ? "#ba8d42" : "none"}
                  />
                </button>
              ))}
              <button
                onClick={() => show({ ...edit, favorite: !edit.favorite })}
              >
                <Heart
                  color="#c45a52"
                  fill={edit.favorite ? "#c45a52" : "none"}
                />
                收藏
              </button>
            </div>
            {edit.book_id && (
              <>
                <button
                  className={edit.guarded ? "active" : ""}
                  onClick={() => show({ ...edit, guarded: !edit.guarded })}
                >
                  <ShieldCheck />
                  {edit.guarded
                    ? "防剧透已开启 · AI 仅可读到进度"
                    : "AI 可读全书 · 点击开启防剧透"}
                </button>
                <button
                  onClick={async () => {
                    const r = await api("export_markdown", {
                      book_id: edit.book_id,
                    });
                    note("已导出到 " + r.path);
                    show(undefined);
                  }}
                >
                  导出 Markdown 工作区
                </button>
              </>
            )}
            <button
              className="primary"
              disabled={!!edit.book_id && !edit.title.trim()}
              onClick={async () => {
                const original = books.find((b) => b.book_id === edit.book_id);
                const v = Object.fromEntries(
                  Object.entries(edit).filter(
                    ([k, value]) =>
                      value !== original?.[k] &&
                      [
                        "title",
                        "display_title",
                        "author",
                        "category",
                        "tags",
                        "status",
                        "favorite",
                        "rating",
                        "cover_path",
                        "guarded",
                      ].includes(k),
                  ),
                );
                for (const id of edit.book_id ? [edit.book_id] : picked)
                  await update({ book_id: id }, v);
                show(undefined);
                reset();
              }}
            >
              保存
            </button>
            {edit.book_id && (
              <button
                style={{ color: "#bd5545" }}
                onClick={async () => {
                  if (!edit.removing) {
                    show({ ...edit, removing: true });
                    return;
                  }
                  await api("delete_book", {
                    book_id: edit.book_id,
                    confirm: true,
                  });
                  forgetCover(edit.book_id);
                  show(undefined);
                  load();
                }}
              >
                {edit.removing
                  ? "确认移除图书、批注及进度？原始文件保留"
                  : "从书库移除"}
              </button>
            )}
          </div>
        </div>
      )}
      {!!folders.length && (
        <div className="shade" onMouseDown={() => offer([])}>
          <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
            <h3>作为漫画导入？</h3>
            <p>
              {folders.length === 1
                ? "「" + folders[0].split("/").pop() + "」里"
                : "有 " + folders.length + " 个文件夹里"}
              没有找到图书文件。可以按文件名顺序读取其中的图片（含子文件夹），每个文件夹合成一本漫画。
            </p>
            <div className="row justify-end">
              <button onClick={() => offer([])}>取消</button>
              <button
                className="primary"
                onClick={() => {
                  offer([]);
                  imports(folders, true);
                }}
              >
                导入漫画
              </button>
            </div>
          </div>
        </div>
      )}
      {sourcePaths && (
        <Sources paths={sourcePaths} close={() => manageSources(undefined)} />
      )}
      {msg && <div className="toast">{msg}</div>}
    </div>
  );
}
// Resolve the layout before mounting so a collapsed sidebar never flashes open.
api("get_library_preferences")
  .catch(() => null)
  .then((saved) => {
    const initial = libraryPreferences(saved);
    if (
      !nav.some(([key]) => key === initial.shelf) &&
      initial.shelf !== "stats" &&
      initial.shelf !== "online" &&
      !/^[sc]:.+/.test(initial.shelf)
    )
      initial.shelf = "all";
    createRoot(document.getElementById("root")!).render(
      <App initial={initial} />,
    );
  });
