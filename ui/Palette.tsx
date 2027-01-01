import { themes } from "./api";
import "./settings.css";

export default function Palette({
  selected,
  choose,
}: {
  selected?: string;
  choose: (key: string) => void;
}) {
  return (
    <div className="settings-palette" role="group" aria-label="内置配色">
      {Object.entries(themes).map(([key, { name, paper, ink }]) => (
        <button
          key={key}
          data-theme={key}
          title={name}
          style={{ background: paper, color: ink }}
          aria-pressed={selected === key}
          onClick={() => choose(key)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}
