/** One colour wheel for every subject. Each subject is a letter that can be dragged to a new colour. */
import type { PointerEvent } from "react";
import {
  inkOn, TOO_CLOSE, wheelDistance, wheelHex, wheelName, wheelPointAt, wheelPosition, type WheelPoint,
} from "@/lib/setup-colours";

/** Letters stay inside the edge: strength 1 sits this far from the centre. */
const REACH = 0.86;
/** How close a press must be to pick up a letter instead of moving the current one. */
const GRAB = 0.19;

interface SubjectColourWheelProps {
  subjects: { name: string; colour: WheelPoint }[];
  letters: Map<string, string>;
  current: string;
  onPick(name: string): void;
  onChange(name: string, colour: WheelPoint): void;
}

export function SubjectColourWheel({ subjects, letters, current, onPick, onChange }: SubjectColourWheelProps) {
  const subject = subjects.find(item => item.name === current) ?? subjects[0];
  if (!subject) return null;
  const { name, colour } = subject;
  const hex = wheelHex(colour);
  const near = subjects.find(item => item.name !== name && wheelDistance(item.colour, colour) < TOO_CLOSE);

  const place = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return {
      x: (((event.clientX - box.left) / box.width) * 2 - 1) / REACH,
      y: (((event.clientY - box.top) / box.height) * 2 - 1) / REACH,
    };
  };
  const press = (event: PointerEvent<HTMLDivElement>) => {
    const at = place(event);
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const [closest] = subjects.map(item => {
      const position = wheelPosition(item.colour);
      return { name: item.name, away: Math.hypot(position.x - at.x, position.y - at.y) };
    }).sort((a, b) => a.away - b.away);
    if (closest.away < GRAB) onPick(closest.name);
    else onChange(name, wheelPointAt(at.x, at.y));
  };
  const drag = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.buttons) return;
    const at = place(event);
    onChange(name, wheelPointAt(at.x, at.y));
  };

  return (
    <div className="setup-colours">
      <div className="setup-colour-now">
        <span className="setup-tile" aria-hidden="true" style={{ background: hex, color: inkOn(hex) }}>{letters.get(name)}</span>
        <span><b>{name}</b><small role="status">{wheelName(colour)}</small></span>
      </div>
      <div className="setup-wheel" onPointerDown={press} onPointerMove={drag}>
        {subjects.map(item => {
          const { x, y } = wheelPosition(item.colour);
          const itemHex = wheelHex(item.colour);
          return (
            <button key={item.name} type="button" aria-label={`${item.name}, ${wheelName(item.colour)}`} aria-pressed={item.name === name} onClick={() => onPick(item.name)}
              style={{ left: `${50 + x * REACH * 50}%`, top: `${50 + y * REACH * 50}%`, background: itemHex, color: inkOn(itemHex) }}>
              {letters.get(item.name)}
            </button>
          );
        })}
      </div>
      <label htmlFor="colour-hue" className="join-label">Colour</label>
      <input id="colour-hue" className="setup-hue" type="range" min={0} max={359} value={colour.hue} aria-valuetext={wheelName(colour)}
        onChange={event => onChange(name, { ...colour, hue: Number(event.target.value) })} />
      <label htmlFor="colour-strength" className="join-label">Strength</label>
      <input id="colour-strength" className="setup-strength" type="range" min={0} max={100} value={Math.round(colour.strength * 100)}
        style={{ background: `linear-gradient(90deg, ${wheelHex({ ...colour, strength: 0 })}, ${wheelHex({ ...colour, strength: 1 })})` }}
        onChange={event => onChange(name, { ...colour, strength: Number(event.target.value) / 100 })} />
      <p className="join-note" data-error={!!near}>
        {near ? `Very close to ${near.name}. Move it further away so you can tell them apart.` : "Drag a letter around the wheel to change its colour."}
      </p>
    </div>
  );
}
