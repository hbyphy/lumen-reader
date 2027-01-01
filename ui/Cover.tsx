import { useEffect, useState } from "react";
import { api, Data } from "./api";
import { bookTitle, shortAuthor } from "./bookTitle";
const palettes = [
  ["#24394b", "#f8dfae", "#cc8865", "#162735"],
  ["#c8d6c1", "#263c35", "#698b79", "#375849"],
  ["#e3c49d", "#633628", "#b56344", "#893f34"],
  ["#e9dfc8", "#514638", "#b8a35c", "#8c803e"],
  ["#42415e", "#fff0c4", "#9187a5", "#292742"],
  ["#95bbc1", "#183e4a", "#477d88", "#245062"],
  ["#b6684f", "#fcf0cf", "#d49b6f", "#7c3c32"],
  ["#e1d8c6", "#394951", "#92a4a7", "#4a6269"],
];
// Reuse validated image URLs when a filter unmounts a card.
// Books without artwork use the illustrated fallback. Loading is a separate state.
const cache = new Map<number, { book: Data; src: string }>();
const loading = new Map<number, Promise<string>>();
let size = 0;
export function forgetCover(id: number) {
  size -= cache.get(id)?.src.length ?? 0;
  cache.delete(id);
  loading.delete(id);
}

// Finishing a request warms the cache even if the shelf is currently hidden.
// Reuse the same request on a quick round trip. An edit invalidates it.
function loadCover(book: Data) {
  const id = book.book_id;
  const current = cache.get(id);
  if (current?.book === book) return Promise.resolve(current.src);
  const existing = loading.get(id);
  if (existing) return existing;
  const request: Promise<string> = api("get_cover", { book_id: id })
    .then(async ({ cover }) => {
      if (!cover) throw Error("未找到封面");
      if (cover !== current?.src) {
        const img = new Image();
        img.src = cover;
        await img.decode();
      }
      if (loading.get(id) === request) {
        forgetCover(id);
        cache.set(id, { book, src: cover });
        size += cover.length;
        while (size > 24 * 1024 * 1024 || cache.size > 192)
          forgetCover(cache.keys().next().value!);
      }
      return cover;
    })
    .finally(() => {
      if (loading.get(id) === request) loading.delete(id);
    });
  loading.set(id, request);
  return request;
}
export default function Cover({ b }: { b: Data }) {
  const id: number = b.book_id;
  const [loaded, set] = useState<{ id: number; src: string }>();
  const src = b.has_cover
    ? loaded?.id === id
      ? loaded.src
      : cache.get(id)?.src
    : "";
  useEffect(() => {
    if (!b.has_cover) {
      set(undefined);
      forgetCover(id);
      return;
    }
    let alive = true;
    loadCover(b)
      .then((cover) => {
        if (alive) set({ id, src: cover });
      })
      .catch(() => {
        // A failed revalidation must not replace an already decoded image.
        if (alive)
          set((old) =>
            old?.id === id ? old : { id, src: cache.get(id)?.src ?? "" },
          );
      });
    return () => {
      alive = false;
    };
  }, [b, id]);
  const title = bookTitle(b);
  const i = (b.book_id - 1) % 8,
    [bg, ink, mid, deep] = palettes[i];
  return (
    <div className="cover" style={{ background: bg, color: ink }}>
      {src === undefined ? null : src ? (
        <img alt="" src={src} />
      ) : (
        <>
          <svg
            viewBox="0 0 160 220"
            preserveAspectRatio="none"
            width="100%"
            height="100%"
          >
            <circle
              cx={i % 2 ? 106 : 54}
              cy={125}
              r={i === 4 ? 42 : 26}
              fill={i % 2 ? "#fff3cf" : ink}
              opacity=".9"
            />
            {i % 3 === 0 ? (
              <>
                {Array.from({ length: 18 }, (_, n) => (
                  <path
                    key={n}
                    d={
                      "M-5 " +
                      (140 + n * 5) +
                      " Q55 " +
                      (90 + n * 9) +
                      " 100 " +
                      (157 + n * 4) +
                      " T180 " +
                      (125 + n * 6)
                    }
                    fill="none"
                    stroke={mid}
                    strokeWidth="1.4"
                  />
                ))}
              </>
            ) : i % 3 === 1 ? (
              <>
                <path
                  fill={mid}
                  d="M0 158L29 120 48 137 67 108 114 158 162 118V220H0Z"
                />
                <path
                  fill={deep}
                  d="M0 159L38 182 92 140 110 158 145 131 162 165V220H0Z"
                />
                <path
                  fill={bg}
                  opacity=".4"
                  d="M0 208L105 174 160 195V220H0Z"
                />
              </>
            ) : (
              <>
                {Array.from({ length: 10 }, (_, n) => (
                  <ellipse
                    key={n}
                    cx="88"
                    cy={175 + n * 3}
                    rx={118 - n * 8}
                    ry={58 - n * 3}
                    stroke={deep}
                    fill="none"
                    transform="rotate(-32 88 175)"
                  />
                ))}
              </>
            )}
          </svg>
          <div className="cover-copy">
            <strong
              style={{
                fontSize:
                  title.length <= 6
                    ? "12cqw"
                    : title.length <= 12
                      ? "10.5cqw"
                      : "9cqw",
              }}
            >
              {title}
            </strong>
            {b.author && <small>{shortAuthor(b.author)}</small>}
          </div>
        </>
      )}
    </div>
  );
}
