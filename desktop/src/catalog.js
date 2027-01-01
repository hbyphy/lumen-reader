// Evaluated in WebKit's isolated client world. Do not read cookies, forms,
// account details or arbitrary page text. Only return public catalog fields.
function lumenCatalog(action) {
  const visible = (selector) =>
    Array.from(document.querySelectorAll(selector)).some((el) => {
      const style = getComputedStyle(el);
      return (
        el.getClientRects().length > 0 &&
        style.visibility !== "hidden" &&
        style.opacity !== "0"
      );
    });
  // The account menu is collapsed by default. Its logout link often has
  // no layout box even though the avatar and notification bell are visible.
  const logout =
    'a[href*="/logout" i], a[href*="/signout" i], [data-action="logout"], .logout';
  const avatar = visible(
    ".avatar-icon, .profile-header__avatar, .user-data__avatar, .profile-header__avatar-image",
  );
  const bell = visible(
    ".navigation-notifications, .zlibicon-notifications, .zlibicon-bell",
  );
  const signed =
    visible(
      logout + ', a[href="/users/downloads"], a[href="/users/profile"]',
    ) ||
    (avatar && bell) ||
    ((avatar || bell) &&
      !!document.querySelector(logout + ", .zlibicon-logout-n")) ||
    visible(
      ".user-data .avatar-icon, .navigation .avatar-icon, header .avatar-icon, .profile-header__avatar",
    );
  const guest = visible(
    'a[href*="/login" i], a[href*="/signin" i], .login-btn, [data-action="login"], [data-target="#loginModal"], .user-data__sign-title, form[action*="login" i]',
  );
  const status = signed === guest ? "unknown" : signed ? "signed" : "guest";
  if (action === "account" || action === "verify") return { status };

  if (action === "download") {
    const id = location.pathname.split("/")[2];
    const validLink = (link) =>
      link.origin === location.origin &&
      !link.username &&
      !link.password &&
      !link.hash &&
      link.href.length < 4096;
    // Current editions use a short, opaque /dl/ code unrelated to the
    // /book/ slug. Trust it only on this edition's primary download button.
    const primary = document.querySelectorAll(
      ".book-actions-container a.dlButton[href], .book-actions-buttons a.dlButton[href], a.dlButton.addDownloadedBook[data-book_id][href]",
    );
    for (const link of primary) {
      if (!validLink(link) || link.matches('[aria-disabled="true"], .disabled'))
        continue;
      if (
        /^\/dl\/[a-zA-Z0-9_-]{8,64}\/?$/.test(link.pathname) ||
        link.pathname === "/dl/" + id
      )
        return { status, link: link.href, primary: true };
    }
    for (const link of document.querySelectorAll("a[href]")) {
      if (validLink(link) && link.pathname.startsWith("/dl/" + id + "/"))
        return { status, link: link.href };
    }
    const needsLogin = visible(
      '.book-actions-buttons [data-action="login"], .book-actions-container [data-action="login"], form[action*="login" i]',
    );
    const challenge = visible(
      ".cf-turnstile, #challenge-form, .g-recaptcha, .h-captcha",
    );
    return { status, needsLogin, challenge };
  }
  const cards = document.querySelectorAll(
    document.querySelector("z-bookcard")
      ? "z-bookcard"
      : ".resItemTable, .book-item",
  );
  const items = [];
  const clean = (value) =>
    (value || "").trim().replace(/\s+/g, " ").slice(0, 360);
  // Use a readable canvas thumbnail when possible, or let the native layer
  // validate a lazy public cover path and generate a thumbnail on demand.
  // Never send a remote image URL to the application's WebView.
  function coverImage(card) {
    return (
      card.querySelector(
        'img[slot="cover"],.cover img,img.cover,z-bookcard > img[data-src],z-bookcard > img[src]',
      ) || card.shadowRoot?.querySelector("img")
    );
  }
  function coverAddress(img) {
    const src =
      img?.getAttribute("data-src") ||
      img?.currentSrc ||
      img?.getAttribute("src");
    if (!src || src.length > 1024) return "";
    try {
      const url = new URL(src, location.href);
      if (
        url.protocol === "https:" &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash &&
        /^\/covers\d*\//.test(url.pathname)
      )
        return url.href;
    } catch {}
    return "";
  }
  function thumbnail(img) {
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
    const image = coverImage(card);
    items.push({
      name,
      url: link.pathname,
      thumbnail: thumbnail(image),
      cover: coverAddress(image),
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
