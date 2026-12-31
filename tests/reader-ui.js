// Run only in a generated development library. No access to application internals.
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
    await pause(480);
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
  return "PASS · 20 geometry checks";
}
run()
  .then((message) => report(message))
  .catch((error) => report(String(error)));
function report(text) {
  const el = document.createElement("output");
  el.textContent = text;
  el.style.cssText =
    "z-index:500;position:fixed;bottom:85px;left:5%;background:#193d35;color:white;padding:15px";
  document.body.append(el);
}
