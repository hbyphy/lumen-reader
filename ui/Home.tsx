import { useState } from "react";
import { ChevronRight, Ellipsis } from "lucide-react";
import Cover from "./Cover";
import { bookTitle, shortAuthor } from "./bookTitle";
import { type Data, progressLabel } from "./api";
import "./home.css";

export default function Home({
  books,
  read,
  info,
  library,
}: {
  books: Data[];
  read: (b: Data) => void;
  info: (b: Data) => void;
  library: () => void;
}) {
  const [expanded, expand] = useState(false);
  const opened = books
    .filter((b) => b.recent > 0)
    .sort((a, b) => b.recent - a.recent);
  const current = opened.find(
    (b) => b.status !== "finished" && b.status !== "paused",
  );
  const previous = opened.filter((b) => b !== current);
  function card(b: Data) {
    return (
      <div
        className="home-card"
        key={b.book_id}
        data-book-id={b.book_id}
        onContextMenu={(e) => {
          e.preventDefault();
          info(b);
        }}
      >
        <button className="home-open" onClick={() => read(b)} title={b.title}>
          <div className="home-art">
            <Cover b={b} />
          </div>
          <div className="home-copy">
            <b>{bookTitle(b)}</b>
            {b.author && <span>{shortAuthor(b.author)}</span>}
            <span>
              {b.format.toUpperCase()} · {progressLabel(b)}
            </span>
          </div>
        </button>
        <button
          className="home-info"
          title="图书信息"
          aria-label={bookTitle(b) + " · 图书信息"}
          onClick={() => info(b)}
        >
          <Ellipsis />
        </button>
      </div>
    );
  }
  return (
    <div className="shelf home">
      <div className="row heading">
        <h1>主页</h1>
      </div>
      <section className="home-continue">
        <h3>继续阅读</h3>
        {current ? (
          card(current)
        ) : (
          <button className="home-library" onClick={library}>
            从书库选一本书 <ChevronRight />
          </button>
        )}
      </section>
      {!!previous.length && (
        <section>
          <h3>之前读过</h3>
          <div className="home-grid">
            {(expanded ? previous : previous.slice(0, 12)).map(card)}
          </div>
          {previous.length > 12 && (
            <button
              className="home-expand"
              aria-expanded={expanded}
              onClick={() => expand(!expanded)}
            >
              {expanded ? "收起" : "显示全部"}
            </button>
          )}
        </section>
      )}
    </div>
  );
}
