import { useEffect, useState, useLayoutEffect } from "react";
import { api, Data, controls, readerColors } from "./api";
import Reader from "./Reader";
import ComicReader, { ComicPage } from "./ComicReader";

type Manifest = { pages: ComicPage[]; view: Data | null; enabled: boolean };
export default function ReadingView({
  book,
  close,
  rev,
  openImmersive,
}: {
  openImmersive: boolean;
  book: Data;
  close: () => void;
  rev: number;
}) {
  const [state, set] = useState<Manifest>();
  const [initialPrefs, setInitialPrefs] = useState<Data>();
  const [hidden, hide] = useState(openImmersive);
  const [pos, move] = useState(book.pos);
  const [failure, fail] = useState("");
  const archive = book.format === "cbz",
    epub = book.format === "epub";
  const loading = !initialPrefs || ((epub || archive) && !state && !failure);
  const unavailable = archive && !loading && !state?.pages.length;
  useLayoutEffect(() => {
    if (loading || unavailable) controls(loading && openImmersive);
  }, [loading, unavailable, openImmersive]);
  useLayoutEffect(() => {
    return () => {
      controls(false);
    };
  }, []);
  useEffect(() => {
    let active = true;
    api("get_reader_preferences")
      .then((r) => {
        if (active) setInitialPrefs(r.preferences ?? {});
      })
      .catch(() => {
        if (active) setInitialPrefs({});
      });
    if (archive || epub)
      api("get_comic_pages", { book_id: book.book_id })
        .then((r) => {
          if (active) set(r as Manifest);
        })
        .catch((error) => {
          if (active) fail(String(error));
        });
    return () => {
      active = false;
    };
  }, [book.book_id, archive, epub]);
  if (loading)
    return (
      <main
        aria-busy="true"
        aria-label="正在打开图书"
        style={{
          background: archive
            ? "#17191b"
            : initialPrefs
              ? readerColors(initialPrefs).paper
              : undefined,
        }}
      />
    );
  if (unavailable)
    return (
      <main className="comic-loading">
        {failure || "没有可读图片"}
        <button onClick={close}>返回书库</button>
      </main>
    );
  const change = (
    enabled: boolean,
    position: number,
    view = state?.view || {},
  ) => {
    move(position);
    set({ ...state!, enabled, view });
    api("set_comic_view", { book_id: book.book_id, view: { enabled } });
  };
  if (state?.enabled && state.pages.length)
    return (
      <ComicReader
        book={book}
        quiet={hidden}
        hide={hide}
        pos={pos}
        pages={state.pages}
        view={state.view || {}}
        close={close}
        onText={epub ? (position, v) => change(false, position, v) : undefined}
      />
    );
  return (
    <Reader
      book={{ ...book, pos }}
      hidden={hidden}
      hide={hide}
      initialPrefs={initialPrefs}
      rev={rev}
      close={close}
      showImages={
        state?.pages.length
          ? (position, prefs) => {
              setInitialPrefs(prefs);
              change(true, position);
            }
          : undefined
      }
    />
  );
}
