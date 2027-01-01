import { useRef, useState, useSyncExternalStore } from "react";
import { Channel } from "@tauri-apps/api/core";
import { api, choose, type Data } from "./api";
import type { Edition } from "./catalog";

type Sample =
  | { phase: "connecting" | "importing" }
  | { phase: "downloading"; received: number; total: number };

// Keep byte updates local to visible meters, even while the user is reading.
function progressSource(initial: Sample) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    snapshot: () => value,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    publish(next: Sample) {
      if (value.phase === "importing") return;
      value = next;
      listeners.forEach((fn) => fn());
    },
  };
}

type Transfer = {
  id: string;
  name: string;
  progress: ReturnType<typeof progressSource>;
  bookId?: number;
  duplicate?: boolean;
  error?: string;
};
export const pending = (row: Transfer) => !row.bookId && !row.error;

function size(bytes: number) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(0) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

export function DownloadProgress({
  row,
  compact = false,
}: {
  row: Transfer;
  compact?: boolean;
}) {
  const { snapshot, subscribe } = row.progress;
  const s = useSyncExternalStore(subscribe, snapshot);
  const downloading = s.phase === "downloading";
  const percent =
    downloading && s.total > 0
      ? Math.min(100, Math.floor((s.received * 100) / s.total))
      : undefined;
  const label =
    s.phase === "connecting"
      ? "正在连接"
      : downloading
        ? "正在下载"
        : "正在入库";
  const amount = downloading
    ? size(s.received) + (s.total > 0 ? " / " + size(s.total) : "")
    : "";
  const text = percent === undefined ? label : percent + "%";
  return (
    <span
      className={"transfer-meter" + (compact ? " compact" : "")}
      title={[row.name, label, amount].filter(Boolean).join(" · ")}
    >
      <span className="transfer-label">
        {!compact && <span>{label}</span>}
        {compact ? (
          text.replace("正在", "")
        ) : percent !== undefined ? (
          <b>{text}</b>
        ) : null}
      </span>
      <progress aria-label={label + " " + row.name} max={100} value={percent} />
      {!compact && amount && <span className="transfer-size">{amount}</span>}
    </span>
  );
}

// Session-only. Navigating away does not cancel a transfer.
export function useDownloads(reload: () => Promise<void>) {
  const [rows, setRows] = useState<Transfer[]>([]);
  const running = useRef(new Set<string>());
  async function add(
    id: string,
    name: string,
    initial: Sample,
    request: (report: (next: Sample) => void) => Promise<Data>,
  ) {
    if (running.current.has(id)) return;
    running.current.add(id);
    const progress = progressSource(initial);
    setRows((old) => [
      { id, name, progress },
      ...old.filter((x) => x.id !== id),
    ]);
    const update = (patch: Partial<Transfer>) =>
      setRows((old) =>
        old.map((x) => (x.progress === progress ? { ...x, ...patch } : x)),
      );
    try {
      const r = await request(progress.publish);
      progress.publish({ phase: "importing" });
      // A refresh error must never cause the user to download the file twice.
      try {
        await reload();
      } catch {
        update({
          bookId: r.book_id,
          duplicate: r.duplicate,
          error: "已入库，书库列表暂未刷新",
        });
        return;
      }
      update({ bookId: r.book_id, duplicate: r.duplicate });
    } catch (e) {
      update({ error: String(e) });
    } finally {
      running.current.delete(id);
    }
  }
  function download(site: string, b: Edition) {
    return add(b.url, b.name, { phase: "connecting" }, (report) =>
      api("source_zlibrary", {
        action: "download",
        site,
        url: b.url,
        name: b.name,
        format: b.format,
        progress: new Channel<Sample>(report),
      }),
    );
  }
  async function pick() {
    for (const path of await choose("file")) {
      await add(
        path,
        path.split("/").pop() || "图书",
        { phase: "importing" },
        () => api("import_book", { path }),
      );
    }
  }
  return {
    rows,
    download,
    pick,
    active: rows.find(pending),
    clear: () => setRows((old) => old.filter(pending)),
  };
}
