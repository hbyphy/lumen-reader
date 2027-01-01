// Run only in a generated development library.
import { suggestedTitle, shortAuthor } from "../ui/bookTitle";
import { pageTurn } from "../ui/pageTurn";
import { catalog } from "../ui/catalog";
import { api } from "../ui/api";
import { downloadEdition } from "../ui/Downloads";
import { noteGroups } from "../ui/endnotes";
window.addEventListener("error", (e) => report(e.message));
const find = (s) => document.querySelector(s);
const pause = (t) => new Promise((r) => setTimeout(r, t));
async function run() {
  const card = '[data-book-id="6"]';
  for (let i = 0; i < 60 && !find(card); i++) await pause(70);
  if (
    !find(card) ||
    find(".resume") ||
    find(".shelf").innerText.includes("继续阅读")
  )
    throw Error("Unexpected library banner or missing generated book");
  async function until(check, message) {
    for (let i = 0; i < 75; i++) {
      if (check()) return;
      await pause(50);
    }
    throw Error(message);
  }
  const artwork = () => find(card + " .cover img");
  if (!sessionStorage.checkLibrary) {
    // Force overflow even when the test window is tall.
    const sidebar = find(".sidebar");
    const scroll = find(".sidebar > .scroll");
    sidebar.style.height = "620px";
    const edge = sidebar.getBoundingClientRect().left + sidebar.clientWidth;
    const shelfRow = find(".sidebar [data-shelf=all]").getBoundingClientRect();
    const fixed = find(".sidebar > .nav").getBoundingClientRect();
    if (
      scroll.scrollHeight <= scroll.clientHeight ||
      Math.abs(scroll.getBoundingClientRect().right - edge) > 0.5 ||
      scroll.scrollWidth > scroll.clientWidth ||
      shelfRow.left !== fixed.left ||
      shelfRow.right !== fixed.right
    )
      throw Error("Sidebar scrollbar or menu inset");
    sidebar.style.removeProperty("height");
    if (!getComputedStyle(find(".book")).fontFamily.includes("LXGW WenKai"))
      throw Error("Missing window font");
    find('[title="侧边栏"]').click();
    find('[title="列表"]').click();
    const menu = find(".heading select");
    menu.value = "title";
    menu.dispatchEvent(new Event("change", { bubbles: true }));
    await pause(100);
    find('[aria-label="书库设置"]').click();
    await until(
      () => find(".library-settings[open]"),
      "Settings with collapsed sidebar",
    );
    find('[data-theme="mist"]').click();
    find('[aria-label="界面字体"] button:last-child').click();
    find('[aria-label="网格封面大小"] button:last-child').click();
    find(".library-settings .primary").click();
    for (let i = 0; i < 50; i++) {
      await pause(50);
      const saved = await api("get_library_preferences");
      if (
        saved?.covers === "large" &&
        saved?.systemFont &&
        saved?.theme === "mist"
      )
        break;
    }
    sessionStorage.checkLibrary = "1";
    location.reload();
    return new Promise(() => {});
  }
  delete sessionStorage.checkLibrary;
  if (
    find(".sidebar") ||
    !find(".rows") ||
    find(".heading select").value !== "title" ||
    !find('.app[data-covers="large"]') ||
    getComputedStyle(find(".caption")).fontFamily.includes("LXGW WenKai")
  )
    throw Error("Did not restore library state");
  window.dispatchEvent(
    new KeyboardEvent("keydown", { key: ",", metaKey: true, cancelable: true }),
  );
  await until(() => find(".library-settings[open]"), "Cmd comma in library");
  if (
    !find('[data-theme="mist"][aria-pressed=true]') ||
    (await api("get_reader_preferences")).preferences?.theme === "mist"
  )
    throw Error("Library theme leaked into reading");
  find('[title="恢复默认外观"]').click();
  find('[data-theme="jade"]').click();
  find(".library-settings .primary").click();
  find('[title="侧边栏"]').click();
  find('[title="网格"]').click();
  await until(() => find(".sidebar") && find(".gridbooks"), "Restore grid");
  const rules = noteGroups(
    [
      "正文[1]",
      "",
      "[1] 第一条",
      "[2] 第二条",
      "正文",
      "附录一 年表",
      "正文中的附录",
      "注释",
      "〔1〕译注",
      "（1）列举",
      "正文",
      "[4] 另一条注",
    ].map((t, start) => ({ t, start })),
    [{ id: 1, start: 11, end: 14, kind: "link", target: 0 }],
  );
  if ([...rules.dividers].join() !== "2,5,7,11" || !rules.entries.has(11))
    throw Error("Incorrect endnote group");
  import.meta.hot?.send("test:result", {
    text: "Restored sidebar, view, sort and independent library appearance after reload",
  });
  await until(() => artwork()?.naturalWidth, "Missing test cover");
  // Lose the original completion, but allow local edition lookup after
  // commit. The transfer must complete without another download or list.
  let starts = 0;
  let finish;
  const edition = { name: "样书", url: "/book/21/sample", format: "EPUB" };
  const phases = [];
  const transfer = downloadEdition(
    (op, args) => {
      if (op === "get_book") return api(op, args);
      if (args.action === "download") {
        starts++;
        args.progress.onmessage({ phase: "importing" });
        return new Promise((resolve) => (finish = resolve));
      }
      if (args.action === "editions" && args.items[0].url === edition.url)
        return Promise.resolve({ items: [{ book_id: 6 }] });
      throw Error("Unexpected lookup");
    },
    "https://library.invalid",
    edition,
    (sample) => phases.push(sample.phase),
  );
  const receipt = await Promise.race([transfer, pause(5000)]);
  if (
    receipt?.book?.book_id !== 6 ||
    starts !== 1 ||
    phases.join() !== "importing"
  )
    throw Error("Lost import completion or repeated download");
  finish({ book_id: 6 });
  const art = artwork();
  let frames = 0;
  const shelf = (name) => find('.sidebar [data-shelf="' + name + '"]');
  const nav = [shelf("all"), shelf("reading"), shelf("favorite")];
  for (let i = 0; i < 24; i++) {
    const reading = i % 2 === 0;
    nav[reading ? 1 : 0].click();
    // WebKit suspends animation frames when the test window is occluded.
    if (
      await Promise.race([
        new Promise((resolve) => requestAnimationFrame(() => resolve(true))),
        pause(100),
      ])
    )
      frames++;
    if (
      artwork() !== art ||
      !art.complete ||
      !art.naturalWidth ||
      find(card + " .cover svg")
    )
      throw Error("Cover remounted on switch " + i);
    if (
      find(".heading h1").textContent !== (reading ? "在读" : "全部图书") ||
      find(".sidebar .active") !== nav[reading ? 1 : 0]
    )
      throw Error("Mixed shelf on frame " + i);
  }
  import.meta.hot?.send("test:result", {
    text: "Checked 24 switches (" + frames + " animation frames)",
  });
  shelf("home").click();
  await until(() => find(".home-grid"), "Home");
  const opened = [...document.querySelectorAll(".home-card")];
  if (
    !find(".home-continue .home-open") ||
    opened.length !== 3 ||
    new Set(opened.map((c) => c.dataset.bookId)).size !== 3 ||
    /最近阅读|阅读历史|阅读目标/.test(find(".app").textContent) ||
    !artwork() ||
    artwork().src !== art.src
  )
    throw Error("Home shelves or artwork");
  nav[2].click();
  await until(() => !find(card), "Filter out the book");
  nav[0].click();
  await until(() => find(card), "Restore the book");
  if (!artwork() || artwork().src !== art.src || find(card + " .cover svg"))
    throw Error("Lost cover after a filter removed the card");
  const versions = [
    {
      source: { id: "z" },
      items: [
        {
          name: "灯 塔",
          author: "Lin",
          format: "EPUB",
          language: "中文",
          publisher: "海风",
        },
        {
          name: "灯 塔",
          author: "Lin",
          format: "PDF",
          language: "英文",
          publisher: "月光",
        },
        { name: "灯 塔", author: "周", format: "EPUB", language: "中文" },
      ],
    },
    {
      source: { id: "text" },
      items: [
        { name: "灯　塔", author: "lin", url: "/1" },
        { name: "灯 塔", author: "", url: "/2" },
        { name: "灯 塔", author: "", url: "/3" },
      ],
    },
    { source: { id: "other" }, error: "Timeout" },
  ];
  const all = catalog(versions, "", {});
  if (
    all.rows.length !== 4 ||
    all.rows[0][1].length !== 3 ||
    all.options.language.size !== 2 ||
    catalog(versions, "z", { format: "EPUB" }).rows.length !== 2 ||
    catalog(versions, "", { language: "中文", publisher: "海风" }).rows
      .length !== 1 ||
    catalog(versions, "text", {}).rows.length !== 3
  )
    throw Error("Search results merged unrelated editions or lost filters");
  const online = '[title="在线书库"]';
  const sources = '[title="导入与管理书源"]';
  const zSite = '[aria-label="Z-Library 站点"]';
  const zToggle = '[aria-label="启用 Z-Library"]';
  find(online).click();
  await until(
    () => find(".online-provider input")?.checked,
    "Open online library",
  );
  if (
    find(".online-results") ||
    find(".book") ||
    find(".online .account-login") ||
    find(".online .online-link") ||
    find(".online .online-help")
  )
    throw Error("Unexpected initial search");
  find('.online [title="书源管理"]').click();
  await until(() => find(zSite), "Z-Library settings");
  await until(
    () => find(".site-account .account-login:enabled"),
    "Account login belongs to source settings",
  );
  if (
    !find('[aria-label="刷新登录状态"]:enabled') ||
    !find(".account-state")?.innerText.includes("状态待确认")
  )
    throw Error("Missing honest initial account status or refresh");
  await type(zSite, "https://example.org/login?token=test");
  if (!find(".account-login:disabled"))
    throw Error("Account login on edited address");
  find(".site-form button").click();
  await until(() => find('.online [role="alert"]'), "Reject credential URLs");
  await type(zSite, "example.org");
  find(".site-form button").click();
  await until(
    () => find(zSite)?.value === "https://example.org",
    "Set Z-Library site",
  );
  find(zToggle).click();
  await until(
    () => find(zToggle)?.getAttribute("aria-checked") === "false",
    "Disable Z-Library",
  );
  if (find(".site-account"))
    throw Error("Account visible for disabled provider");
  const sourceInput = 'textarea[aria-label="书源 JSON"]';
  const submit = ".source-foot .primary";
  const close = '[title="关闭书源管理"]';
  find(sources).click();
  await until(() => find(".source-tabs button:enabled"), "Open book sources");
  find(".source-tabs button:nth-child(2)").click();
  await until(() => find(sourceInput), "Paste sources tab");
  await type(
    sourceInput,
    JSON.stringify([
      { bookSourceName: "灯塔书局", bookSourceUrl: "https://example.org" },
    ]),
  );
  find(submit).click();
  await until(() => find(".source-row input")?.checked, "Source preview");
  find(submit).click();
  await until(() => find(".source-switch:enabled"), "Source import");
  find(".source-switch").click();
  const disabled = () => find('.source-switch[aria-checked="false"]:enabled');
  await until(disabled, "Disable source");
  find(close).click();
  await until(() => !find(close), "Close book sources");
  find(sources).click();
  await until(disabled, "Saved source settings");
  find(close).click();
  await until(() => !find(close), "Close saved sources");
  find('.online [title="搜书"]').click();
  await until(
    () => find(".online-search button:disabled") && !find(".online-provider"),
    "Disabled providers excluded",
  );
  find('.online [title="下载管理"]').click();
  await until(() => find(".online .online-help"), "Session downloads");
  find('[title="侧边栏"]').click();
  await until(() => !find(".sidebar"), "Collapse sidebar in online library");
  find('[title="返回本地书库"]').click();
  await until(() => find(online) && find(card), "Back from online library");
  if (artwork()?.src !== art.src)
    throw Error("Lost cover returning from online");
  find(online).click();
  await until(
    () => find(".online-scope"),
    "Online library with collapsed sidebar",
  );
  find('.online [title="书源管理"]').click();
  await until(
    () =>
      find(zSite)?.value === "https://example.org" &&
      find(zToggle)?.getAttribute("aria-checked") === "false",
    "Persist Z-Library config",
  );
  await type(zSite, "");
  find(".site-form button").click();
  await until(
    () => find(zToggle)?.disabled && find(".site-form button")?.disabled,
    "Remove Z-Library site",
  );
  if ((await api("source_list")).zlibrary.site !== "")
    throw Error("Site removal was not saved");
  await type(zSite, "example.org");
  find(".site-form button").click();
  await until(
    () => find(zToggle)?.getAttribute("aria-checked") === "true",
    "Re-add Z-Library site",
  );
  find('[title="侧边栏"]').click();
  await until(() => find(".sidebar"), "Return sidebar");
  shelf("all").click();
  await until(() => find(card), "Back to grid");
  const openComic = async (n) => {
    const sel = '[data-book-id="' + n + '"]';
    await until(() => find(sel), "Missing comic");
    find(sel).click();
    await until(
      () => find(".comic-page img")?.naturalWidth,
      "Comic did not open",
    );
    if (!find(".comic.quiet") || !find(".comic header").inert)
      throw Error("Comic toolbar visible on open");
    await comicKey("i");
  };
  const press = async (s) => {
    const el = find(s);
    if (!el) throw Error("Missing " + s);
    el.click();
    await pause(140);
  };
  const comicKey = async (key, metaKey = false) => {
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key, metaKey, cancelable: true }),
    );
    await pause(120);
  };
  const comicClose = '.comic [title="返回书库"]';
  await openComic(10);
  await press(".comic-nav .seg button:nth-child(2)");
  if (find(".comic-number").textContent !== "1 / 6")
    throw Error("Cover should stand alone");
  await press('.comic-nav [title="下一页"]');
  await until(
    () => find('[data-page="3"] img')?.naturalWidth,
    "Missing page pair",
  );
  const x = (n) => find('[data-page="' + n + '"]').getBoundingClientRect().left;
  if (x(2) >= x(3)) throw Error("Left-to-right order");
  await press(".comic-dir");
  if (x(2) <= x(3)) throw Error("Manga page order");
  await comicKey("ArrowLeft");
  if (find(".comic-number").textContent !== "4 / 6")
    throw Error("Double-width page");
  await comicKey("+", true);
  if (!find(".comic-stage.magnified")) throw Error("Comic zoom");
  await comicKey("0", true);
  await comicKey("i");
  if (!find(".comic.quiet")) throw Error("Comic immersion");
  await comicKey("i");
  await press(".comic-nav .seg button:nth-child(3)");
  await comicKey("End");
  await until(() => find('[data-page="6"] img')?.naturalWidth, "Strip end");
  const strip = find(".comic-stage");
  strip.scrollTop += 216;
  await pause(250);
  const scrollTop = strip.scrollTop;
  await press(comicClose);
  await until(
    () => find('[data-book-id="10"] .read-percent')?.textContent === "6 / 6 页",
    "Comic progress should show pages",
  );
  await openComic(10);
  if (
    !find(".comic-strip") ||
    Math.abs(scrollTop - find(".comic-stage").scrollTop) > 2
  )
    throw Error("Strip position lost");
  await press(comicClose);
  await openComic(11);
  if (!find(".comic-dir").textContent.includes("右至左"))
    throw Error("EPUB direction");
  await press('[title="图文阅读"]');
  await until(() => find('[title="漫画阅读"]'), "EPUB text switch");
  await press('[title="漫画阅读"]');
  await until(() => find(comicClose), "Switch back to comic");
  await press(".comic-nav .seg button:nth-child(3)");
  await comicKey("End");
  if (find(".comic-number").textContent !== "2 / 2")
    throw Error("Short last page is unreachable");
  await comicKey("ArrowLeft");
  if (find(".comic-number").textContent !== "1 / 2")
    throw Error("Cannot return from short last page");
  await press(comicClose);
  await until(() => find(card), "Return to library");
  import.meta.hot?.send("test:result", {
    text: "Comic pages, RTL, zoom, strip resume and EPUB mode passed",
  });
  await press('[title="列表"]');
  const label = () => find(card + " .caption b");
  const name = label().textContent;
  const full =
    name + "【海岸书局出品！读者联袂推荐，豆瓣评分9.7！】（套装上下册）";
  for (const suffix of [
    "（上册）",
    "【第二卷】",
    "：潮水与洋流",
    " (Revised Edition)",
  ]) {
    if (suggestedTitle(name + suffix) !== name + suffix)
      throw Error("Volume or subtitle lost");
  }
  if (
    suggestedTitle(full) !== name ||
    shortAuthor("林泊舟 (Lin Bozhou)") !== "林泊舟"
  )
    throw Error("Unexpected shelf name");
  async function type(selector, value) {
    const el = find(selector);
    Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(el),
      "value",
    ).set.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    await pause(140);
  }
  async function save() {
    find(".book-info .primary").click();
    for (let n = 0; n < 50 && find(".book-info"); n++) await pause(60);
    await pause(200);
  }
  find(card + " .more").click();
  await pause(150);
  find(".full-name summary").click();
  await type(".full-name textarea", full);
  await save();
  if (label().textContent !== name || label().title !== full)
    throw Error("Automatic label");
  find(card + " .more").click();
  await pause(150);
  find(".name-fields button").click();
  await pause(150);
  if (find("#display-title").value !== full) throw Error("Show full title");
  await type("#display-title", "海岸短篇");
  await save();
  for (const term of ["海岸短篇", "联袂推荐"]) {
    await type(".find input", term);
    if (label()?.textContent !== "海岸短篇" || label().title !== full)
      throw Error("Shelf title search");
  }
  await type(".find input", "");
  find(card + " .more").click();
  await pause(150);
  find(".name-fields button").click();
  await pause(150);
  if (find("#display-title").value !== "") throw Error("Reset field");
  await save();
  if (label().textContent !== name || label().title !== full)
    throw Error("Reset automatic label");
  find('[title="网格"]').click();
  await until(() => artwork()?.naturalWidth, "Return to cover grid");
  const cards = [...document.querySelectorAll(".gridbooks .book")];
  if (
    find(".gridbooks .caption") ||
    !find(".gridbooks .new-book") ||
    !find(card + " .jacket").title.includes(full) ||
    !find(card + " .jacket")
      .getAttribute("aria-label")
      .includes(name)
  )
    throw Error("Grid should have accessible covers without captions");
  const baselines = new Map();
  for (const el of cards) {
    const top = Math.round(el.getBoundingClientRect().top);
    const rect = (selector) =>
      el.querySelector(selector).getBoundingClientRect();
    const cover = rect(".cover");
    const badge = rect(".read-percent,.new-book");
    const values = [
      cover.bottom,
      badge.top + badge.height / 2,
      rect(".more").top,
    ];
    if (
      baselines.has(top) &&
      values.some((n, i) => Math.abs(n - baselines.get(top)[i]) > 1)
    )
      throw Error("Misaligned grid row");
    baselines.set(top, values);
    const image = el.querySelector(".cover img");
    if (
      image?.naturalHeight &&
      Math.abs(
        cover.width - (cover.height * image.naturalWidth) / image.naturalHeight,
      ) > 1
    )
      throw Error("Cropped cover");
  }
  if (baselines.size === cards.length) throw Error("No multi-book row tested");
  import.meta.hot?.send("test:result", {
    text: "Aligned jacket, progress and menu across mixed cover sizes",
  });
  await api("set_reader_preferences", { immersive: false });
  let toolbarFlashed = false;
  const watch = new MutationObserver(() => {
    if (find(".reader header:not([inert]), .reader footer:not([inert])"))
      toolbarFlashed = true;
  });
  watch.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["inert"],
  });
  // On macOS, a busy WebKit fetch queue must not hold up local reads.
  const originalFetch = window.fetch;
  try {
    if (navigator.platform.startsWith("Mac"))
      window.fetch = async (url, init) => {
        if (String(url).startsWith("ipc:")) await pause(6000);
        return originalFetch(url, init);
      };
    find(card).click();
    await until(() => find(".reader article [data-x]"), "First open stalled");
    await pause(600);
  } finally {
    window.fetch = originalFetch;
  }
  watch.disconnect();
  if (toolbarFlashed || !find(".immersed") || !find(".reader header")?.inert)
    throw Error("Reader did not start immersed");
  if (find(".reader-title button span")?.textContent !== name)
    throw Error("Reader label");
  if (find(".immersed")) await clickEarly();
  async function clickEarly() {
    find(".running-head button").click();
    await pause(500);
  }
  const click = async (s) => {
    const b = find(s);
    if (!b) throw Error("Missing " + s);
    b.click();
    await pause(550);
    if (document.hidden) return;
    await Promise.race([
      pause(400),
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
    ]);
    await pause(220);
  };
  const requireState = (expected, kind = "immersive") => {
    if (
      Boolean(
        find(kind === "immersive" ? ".immersed" : ".toc-drawer.shown"),
      ) !== expected
    )
      throw Error("UI did not update " + kind + " " + expected);
  };
  const geometry = () => {
    const a = find("article"),
      box = a.getBoundingClientRect();
    const glyphs = Array.from(a.querySelectorAll("p,h3")).flatMap((e) =>
      Array.from(e.getClientRects())
        .filter(
          (r) =>
            r.bottom > box.top &&
            r.top < box.bottom &&
            r.right > box.left &&
            r.left < box.right,
        )
        .map((r) => [
          e.parentElement.dataset.x,
          r.left,
          r.top,
          r.width,
          r.height,
        ]),
    );
    if (!glyphs.length) throw Error("No visible text");
    return JSON.stringify([
      a.scrollLeft,
      a.scrollTop,
      box.left,
      box.top,
      box.width,
      box.height,
      glyphs,
    ]);
  };
  const verify = (g, stage) => {
    if (g !== geometry())
      throw Error(
        stage + " " + g.slice(0, 65) + " -> " + geometry().slice(0, 65),
      );
  };
  const key = async (key, mods = { metaKey: true }, node = document.body) => {
    const e = new KeyboardEvent("keydown", {
      key,
      ...mods,
      cancelable: true,
      bubbles: true,
    });
    node.dispatchEvent(e);
    await pause(100);
    return e.defaultPrevented;
  };
  const fontSize = () => parseFloat(getComputedStyle(find("article")).fontSize);
  if (!(await key("=")) || fontSize() !== 22) throw Error("Cmd = failed");
  if (!(await key("+", { metaKey: true, shiftKey: true })) || fontSize() !== 23)
    throw Error("Cmd + failed");
  await key("-");
  if (fontSize() !== 22) throw Error("Cmd minus failed");
  await key("0");
  if (fontSize() !== 21) throw Error("Cmd 0 failed");
  await key(",");
  const samples = document.querySelectorAll(".reader-settings [data-theme]");
  if (samples.length !== 15 || find(".library-settings"))
    throw Error("Reader palettes");
  const beforeColors = geometry();
  for (const sample of samples) {
    sample.click();
    await pause(65);
    const sheet = getComputedStyle(find(".reader"));
    if (
      sheet.backgroundColor !== sample.style.backgroundColor ||
      sheet.color !== sample.style.color ||
      sample.getAttribute("aria-pressed") !== "true"
    )
      throw Error("Theme " + sample.dataset.theme);
    verify(beforeColors, "Theme moved text");
  }
  await press('[data-theme="paper"]');
  if ((await api("get_library_preferences")).theme !== "jade")
    throw Error("Reading theme leaked into library");
  await click(".settings-switch button:nth-child(2)");
  const margin = 'input[aria-label="下边距"]';
  const oldHeight = find("article").clientHeight;
  const initial = Number(find(margin).value);
  await type(margin, "80");
  await until(
    () => find("article").clientHeight === oldHeight + initial - 80,
    "Bottom margin did not move text area",
  );
  if ((await api("get_reader_preferences")).preferences.bottom_margin !== 80)
    throw Error("Unsaved bottom margin");
  await type(margin, "32");
  await until(
    () => find("article").clientHeight === oldHeight + initial - 32,
    "Compact footer",
  );
  await type(margin, String(initial));
  await click(".settings-switch button:first-child");
  await click(".font-choice");
  const input = find('[aria-label="搜索字体"]');
  const options = () =>
    Array.from(document.querySelectorAll(".font-list [role=option]"));
  if (!options().length) throw Error("Empty font picker");
  const names = options().map((row) => row.dataset.family);
  if (new Set(names).size !== names.length)
    throw Error("Duplicate font family");
  if ((await key("+", { metaKey: true }, input)) || fontSize() !== 21)
    throw Error("Text input swallowed zoom");
  const wenkai =
    names.includes("LXGW WenKai") && names.includes("LXGW WenKai Mono");
  const search = async (text) => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    ).set.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await pause(120);
  };
  if (wenkai) {
    for (const needle of ["霞鹜", "wenkai"]) {
      await search(needle);
      if (
        options()[0]?.dataset.family !== "LXGW WenKai" ||
        options()[1]?.dataset.family !== "LXGW WenKai Mono"
      )
        throw Error("WenKai pair missing for " + needle);
    }
    await search("等宽");
    await key("Enter", {}, input);
    await pause(320);
    if (!find("article").style.fontFamily.includes("WenKai Mono"))
      throw Error("Font not applied");
    const weight = find(".weight-choice select");
    if (weight?.querySelector('option[value="500"]')) {
      weight.value = "500";
      weight.dispatchEvent(new Event("change", { bubbles: true }));
      await pause(150);
      if (getComputedStyle(find("article")).fontWeight !== "500")
        throw Error("Weight not applied");
    }
    await click(".font-choice");
    await click('[data-family="Songti SC"]');
  } else await key("Escape", {}, input);
  await click('[aria-label="增大字号"]');
  if (fontSize() !== 22) throw Error("Size button");
  await click('[aria-label="恢复默认字号"]');
  await click('header [title="排版"]');
  const edgeGeometry = geometry();
  await key("i", {});
  const hover = (y) =>
    find("article").dispatchEvent(
      new PointerEvent("pointermove", {
        pointerType: "mouse",
        clientY: y,
        bubbles: true,
      }),
    );
  hover(3);
  await pause(300);
  if (find("header").inert || !find(".immersed")) throw Error("Edge peek");
  hover(250);
  // Hidden WebViews can coalesce the hide timer and the test's own timeout.
  for (let i = 0; i < 14 && !find("header").inert; i++) await pause(75);
  if (!find("header").inert) throw Error("Peek did not end");
  verify(edgeGeometry, "Edge peek moved page");
  await key("i", {});
  for (const mode of [1, 2, 3]) {
    await click(".navigation .seg button:nth-child(" + mode + ")");
    if (!find(".navigation .seg button:nth-child(" + mode + ").on"))
      throw Error("Wrong mode " + mode);
    await click('[title="下一页"]');
    await pause(450);
    const g = geometry();
    await click('header [title="收起工具栏 · I"]');
    requireState(true);
    verify(g, "immersive " + mode);
    await click(".running-head button");
    requireState(false);
    verify(g, "restore " + mode);
    await click('header [title="目录"]');
    requireState(true, "drawer");
    verify(g, "drawer " + mode);
    await click('header [title="收起工具栏 · I"]');
    requireState(true);
    requireState(false, "drawer");
    verify(g, "drawer to immersive " + mode);
    await click(".running-head button");
    requireState(false);
    verify(g, "return from immersive " + mode);
    await click('header [title="目录"]');
    requireState(true, "drawer");
    await click('[title="关闭目录"]');
    requireState(false, "drawer");
    verify(g, "closed " + mode);
  }
  await click('header [title="目录"]');
  await click('[title="固定目录"]');
  const fixed = geometry();
  await click('header [title="收起工具栏 · I"]');
  requireState(true);
  verify(fixed, "pinned immersive");
  await click(".running-head button");
  requireState(false);
  verify(fixed, "pinned restore");
  if (!find(".toc-drawer.pinned")) throw Error("pin lost");
  await click('[title="取消固定目录"]');
  await click('[title="关闭目录"]');
  requireState(false, "drawer");
  await pause(800);
  if (getComputedStyle(find(".toc-drawer")).visibility !== "hidden")
    throw Error("Drawer still visible");
  await click(".navigation .seg button:nth-child(2)");
  const article = find(".reading-surface > article");
  // Scrub deterministically even if WebKit suspends animation frames.
  for (const style of ["curl", "fade", "slide"]) {
    const x = article.scrollLeft;
    const turn = pageTurn(
      article,
      x + article.clientWidth + 40,
      style,
      false,
      "#f9f5eb",
      () => {},
    );
    turn.scrub(0.4);
    if (
      style === "curl" &&
      !find(".paper-back")?.style.transform.startsWith("matrix(")
    )
      throw Error("No folded sheet");
    if (
      style === "fade" &&
      find(".turn-layer article")?.style.opacity !== "0.6"
    )
      throw Error("No crossfade");
    if (style === "slide" && article.scrollLeft <= x) throw Error("No slide");
    turn.stop(false);
    if (article.scrollLeft !== x || find(".turn-layer"))
      throw Error("Failed to cancel " + style);
  }
  for (const style of ["curl", "slide", "fade", "none"]) {
    await click('header [title="排版"]');
    await click(".settings-switch button:nth-child(2)");
    const choice = find('select[aria-label="翻页效果"]');
    choice.value = style;
    choice.dispatchEvent(new Event("change", { bubbles: true }));
    await click('header [title="排版"]');
    const original = article.scrollLeft;
    await click('[title="下一页"]');
    if (article.scrollLeft <= original || find(".turn-layer"))
      throw Error("no next page " + style);
    await click('[title="上一页"]');
    if (Math.abs(article.scrollLeft - original) > 1 || find(".turn-layer"))
      throw Error("wrong return position " + style);
  }
  await click("header button:first-child");
  const sample = Array.from(document.querySelectorAll(".book")).find((b) =>
    b.querySelector(".jacket")?.title.includes("灯塔与潮汐"),
  );
  sample.click();
  await pause(1200);
  requireState(true);
  await key("i", {});
  await click(".navigation .seg button:nth-child(1)");
  const heading = find("article .book-heading");
  if (
    !heading ||
    getComputedStyle(heading).color !== "rgb(84, 112, 100)" ||
    parseFloat(getComputedStyle(heading).borderLeftWidth) < 1 ||
    Math.abs(
      parseFloat(getComputedStyle(heading).fontSize) / fontSize() - 1.12,
    ) > 0.01
  )
    throw Error("EPUB heading style");
  const image = find(".epub-image img");
  if (!image || !image.naturalWidth) throw Error("No illustration");
  await click(".epub-image");
  if (!find("dialog[open] img")) throw Error("No image viewer");
  const sizeBefore = fontSize();
  await key("+");
  if (
    find("dialog output")?.textContent !== "125%" ||
    fontSize() !== sizeBefore
  )
    throw Error("Image zoom shortcut");
  await key("0");
  if (find(".zoomed")) throw Error("Image reset shortcut");
  await click('[title="放大"]');
  if (!find(".zoomed")) throw Error("No zoom");
  await click('[title="关闭插图"]');
  find("article").scrollTop = 38;
  await pause(300);
  const origin = geometry();
  const rulesInBook = document.querySelectorAll("article .notes-start");
  if (
    rulesInBook.length !== 1 ||
    !rulesInBook[0].textContent.includes("闪光间隔") ||
    getComputedStyle(rulesInBook[0], "::before").borderTopWidth !== "1px" ||
    getComputedStyle(rulesInBook[0], "::before").borderBottomWidth !== "1px"
  )
    throw Error("EPUB note divider");
  await click(".epub-note");
  const bubble = find(".note-bubble").getBoundingClientRect();
  const reference = find(".epub-note").getBoundingClientRect();
  if (
    bubble.left < 0 ||
    bubble.right > innerWidth ||
    bubble.top < 0 ||
    bubble.bottom > innerHeight ||
    bubble.top < reference.bottom
  )
    throw Error("Misplaced note");
  await click(".note-bubble");
  if (find(".note-bubble")) throw Error("Footnote dismissal");
  verify(origin, "Dismiss note");
  await click(".epub-note");
  if (
    find("dialog p")?.textContent.trim() !==
    "〔1〕 灯塔的闪光间隔可以帮助水手确认航标。"
  )
    throw Error("Missing or duplicated footnote content");
  // The highlight can expire when WebKit throttles timers in the background.
  // Check the actual saved position, target text and visible viewport instead.
  function arrived(text) {
    const x = find(".navigation input").value;
    const block = find('article [data-x="' + x + '"]');
    if (!find(".return-link") || !block?.textContent.includes(text))
      return false;
    const frame = find("article").getBoundingClientRect();
    const bounds = block.getBoundingClientRect();
    return bounds.bottom > frame.top && bounds.top < frame.bottom;
  }
  await click("dialog .primary");
  find("article").dispatchEvent(new Event("scroll", { bubbles: true }));
  await pause(80);
  if (!arrived("闪光间隔")) throw Error("Wrong note target");
  await click(".return-link");
  verify(origin, "Return to source");
  await click(".epub-link");
  if (!arrived("航海日志")) throw Error("Wrong internal link");
  await click(".return-link");
  verify(origin, "Return to source");
  await click(".epub-external");
  if (!find("dialog p")?.textContent.includes("https://example.org/chart"))
    throw Error("External URL dialog missing");
  await click('dialog [title="关闭"]');
  if (find("dialog[open]")) throw Error("Dialog did not close");
  const plate = find(".epub-image[title^='书中插图']");
  plate.scrollIntoView({ block: "center" });
  await pause(480);
  await click(".epub-image[title^='书中插图']");
  await click('dialog [title="打开图片链接"]');
  if (!arrived("最后一班船")) throw Error("Image link missing");
  return "PASS · library restore · 15 themes · direct immersion · 24 shelf switches · online library · book sources · local comics · footnotes · shelf titles · geometry · typography · keyboard · 4 page effects · EPUB";
}
run()
  .then((message) => report(message))
  .catch((error) => report(String(error)));
function report(text) {
  import.meta.hot?.send("test:result", { text });
  const el = document.createElement("output");
  el.textContent = text;
  el.style.cssText =
    "z-index:500;position:fixed;bottom:85px;left:5%;background:#193d35;color:white;padding:15px";
  document.body.append(el);
}
