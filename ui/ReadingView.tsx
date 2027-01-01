import { useEffect, useState } from "react";
import { api, Data } from "./api";
import Reader from "./Reader";
import ComicReader, { ComicPage } from "./ComicReader";

type Manifest = { pages: ComicPage[]; view: Data | null; enabled: boolean };
export default function ReadingView({
  book,
  close,
  rev,
}: {
  book: Data;
  close: () => void;
  rev: number;
}) {
  const [state, set] = useState<Manifest>();
  const [pos, move] = useState(book.pos);
  const [failure, fail] = useState("");
  const archive = book.format === "cbz",
    epub = book.format === "epub";
  useEffect(() => {
    if (!archive && !epub) return;
    let active = true;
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
  if ((epub || archive) && !state && !failure)
    return <main className="comic-loading">正在打开…</main>;
  if (archive && !state?.pages.length)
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
      rev={rev}
      close={close}
      showImages={
        state?.pages.length ? (position) => change(true, position) : undefined
      }
    />
  );
}
