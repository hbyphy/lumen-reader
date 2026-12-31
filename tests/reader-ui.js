// Run only in a generated development library.
import { pageTurn } from "../ui/pageTurn";
window.addEventListener("error", (e) => report(e.message));
const find = (s) => document.querySelector(s);
const pause = (t) => new Promise((r) => setTimeout(r, t));
async function run() {
  for (let i = 0; i < 60 && !find(".resume"); i++) await pause(70);
  find(".resume").click();
  await pause(600);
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
    b.textContent.includes("灯塔与潮汐"),
  );
  sample.click();
  await pause(1200);
  await click(".navigation .seg button:nth-child(1)");
  const image = find(".epub-image img");
  if (!image || !image.naturalWidth) throw Error("No illustration");
  await click(".epub-image");
  if (!find("dialog[open] img")) throw Error("No image viewer");
  await click('[title="放大"]');
  if (!find(".zoomed")) throw Error("No zoom");
  await click('[title="关闭插图"]');
  find("article").scrollTop = 38;
  await pause(300);
  const origin = geometry();
  await click(".epub-note");
  if (!find("dialog p")?.textContent.includes("闪光间隔"))
    throw Error("No footnote");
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
  return "PASS · 22 geometry checks · 4 page effects · EPUB";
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
