import type { Data } from "./api";

// Only hide complete, recognisable promotional notes. A subtitle, edition,
// or individual volume number may be essential to identify the book.
const note = /【[^【】]*】|（[^（）]*）|\([^()]*\)|\[[^\[\]]*\]/gu;
const collection =
  /^(?:套装(?:共|全)?|全套?)(?:上下|上中下|[一二三四五六七八九十百两0-9]+)(?:册|本|部|卷)$/u;
const promo =
  /豆瓣(?:评分|高分)|重磅推荐|联袂推荐|畅销[书榜千万百0-9]|荣登|好评如潮|入选.{0,30}书单|(?:出版|出品|推荐)[!！]|全网热销/u;
export function suggestedTitle(title: string): string {
  const short = title
    .replace(note, (part) => {
      const text = part.slice(1, -1).replace(/\s/g, "");
      return collection.test(text) || promo.test(text) ? "" : part;
    })
    .trim();
  return short || title.trim();
}

export function bookTitle(b: Data): string {
  return b.display_title || suggestedTitle(b.title);
}

export function shortAuthor(author: string): string {
  // Keep the Chinese credit when a romanisation follows in parentheses.
  if (!author) return "佚名";
  if (!/\p{Script=Han}/u.test(author)) return author;
  return (
    author
      .replace(/\s*[（(][\p{Script=Latin}\p{M}\s.'’·-]+[)）]\s*$/u, "")
      .trim() || author
  );
}
