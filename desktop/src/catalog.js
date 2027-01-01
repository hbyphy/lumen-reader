// Evaluated in WebKit's isolated client world. Do not read cookies, forms,
// account details or arbitrary page text. Only return public catalog fields.
function lumenCatalog(action) {
  const visible = (selector) =>
    Array.from(document.querySelectorAll(selector)).some(
      (el) => el.getClientRects().length > 0,
    );
  const signed = visible(
    'a[href*="/logout" i], a[href*="/signout" i], [data-action="logout"], .logout, a[href="/users/downloads"], a[href="/users/profile"]',
  );
  const guest = visible(
    'a[href*="/login" i], a[href*="/signin" i], .login-btn, [data-action="login"], [data-target="#loginModal"], form[action*="login" i]',
  );
  const status = signed === guest ? "unknown" : signed ? "signed" : "guest";
  if (action === "account") return { status };
  if (action === "download") {
    const id = location.pathname.split("/")[2];
    for (const link of document.querySelectorAll("a[href]")) {
      if (
        link.origin === location.origin &&
        link.pathname.startsWith("/dl/" + id + "/") &&
        link.href.length < 4096
      )
        return { status, link: link.href };
    }
    return { status };
  }
  const cards = document.querySelectorAll(
    document.querySelector("z-bookcard")
      ? "z-bookcard"
      : ".resItemTable, .book-item",
  );
  const items = [];
  const clean = (value) =>
    (value || "").trim().replace(/\s+/g, " ").slice(0, 360);
  // Only use thumbnails WebKit has already loaded and permits us to draw.
  // Never send a remote image URL to the application's WebView.
  function thumbnail(card) {
    const img =
      card.querySelector('img[slot="cover"],.cover img,img.cover') ||
      card.shadowRoot?.querySelector("img");
    if (!img?.complete || img.naturalWidth < 30 || img.naturalHeight < 40)
      return "";
    const canvas = document.createElement("canvas");
    canvas.width = 96;
    canvas.height = 132;
    try {
      canvas.getContext("2d").drawImage(img, 0, 0, 96, 132);
      return canvas.toDataURL("image/jpeg", 0.75);
    } catch {
      return "";
    }
  }
  for (const card of Array.from(cards).slice(0, 160)) {
    const attr = (key) => clean(card.getAttribute(key));
    const field = (selector) =>
      clean(
        Array.from(card.querySelectorAll(selector))
          .slice(0, 8)
          .map((e) => e.textContent)
          .join(" "),
      );
    const url =
      card.getAttribute("href") ||
      card.querySelector('a[href^="/book/"]')?.getAttribute("href");
    if (!url || url.length > 2048) continue;
    let link;
    try {
      link = new URL(url, location.href);
    } catch {
      continue;
    }
    if (
      link.origin !== location.origin ||
      !/^\/book\/(?:\d{1,24}|[a-zA-Z0-9_-]{8,32})(\/|$)/.test(link.pathname)
    )
      continue;
    const name =
      attr("title") || field('[slot="title"], h3 a, .book-title, a.title');
    if (!name) continue;
    items.push({
      name,
      url: link.pathname,
      thumbnail: thumbnail(card),
      author: attr("author") || field('[slot="author"],.authors,a.author'),
      format:
        attr("extension") || field(".book-property__extension,.extension"),
      language: attr("language") || field(".book-property__language,.language"),
      publisher: attr("publisher") || field(".publisher"),
      year: attr("year") || field(".year"),
      size: attr("filesize") || field(".filesize"),
      isbn: attr("isbn"),
    });
    if (items.length === 80) break;
  }
  if (
    items.length ||
    (!cards.length &&
      visible(
        ".notFound,.no-results,#searchResultBox .empty,.search-result-not-found",
      ))
  )
    return { status, items };
  return { status };
}
