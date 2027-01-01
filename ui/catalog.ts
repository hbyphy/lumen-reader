import type { Entry, Source } from "./Sources";
export type Edition = Entry & {
  format?: string;
  size?: string;
  year?: string;
  language?: string;
  publisher?: string;
  isbn?: string;
  book_id?: number;
  thumbnail?: string;
  has_cover?: boolean;
};
export type Group = { source: Source; items?: Edition[]; error?: string };
export const fields = { format: "格式", language: "语言", publisher: "出版社" };
export type Field = keyof typeof fields;
export type Filters = Partial<Record<Field, string>>;

const normal = (v: string) =>
  v.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");
type Version = { source: Source; book: Edition };
export function catalog(groups: Group[], provider: string, filters: Filters) {
  const merged = new Map<string, Version[]>();
  const options = {
    format: new Set<string>(),
    language: new Set<string>(),
    publisher: new Set<string>(),
  };
  const keys = Object.keys(fields) as Field[];
  for (const { source, items } of groups) {
    if (provider && provider !== source.id) continue;
    for (const book of items || []) {
      for (const key of keys) if (book[key]) options[key].add(book[key]!);
      if (keys.some((k) => filters[k] && book[k] !== filters[k])) continue;
      // Without a credited author a title alone isn't a reliable match.
      const author = normal(book.author || "");
      const id =
        author && !["未知", "未知作者", "佚名", "unknown"].includes(author)
          ? JSON.stringify([normal(book.name), author])
          : JSON.stringify([null, source.id, book.url]);
      const versions = merged.get(id) || [];
      versions.push({ source, book });
      merged.set(id, versions);
    }
  }
  return { rows: [...merged], options };
}
