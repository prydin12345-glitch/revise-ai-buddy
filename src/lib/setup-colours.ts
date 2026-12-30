/** A place on the colour wheel: `hue` is the angle in degrees, `strength` runs from 0 (centre) to 1 (edge). */
export interface WheelPoint { hue: number; strength: number }

/** Lightness is fixed by hue, so no colour can be picked that is too pale or too dark to use. */
export function wheelHex({ hue, strength }: WheelPoint): string {
  const saturation = 0.2 + strength * 0.62;
  const lightness = 0.49 - 0.08 * Math.max(0, Math.cos(((hue - 122) * Math.PI) / 180));
  const channel = (n: number) => {
    const k = (n + hue / 30) % 12;
    const value = lightness - saturation * Math.min(lightness, 1 - lightness) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(255 * value).toString(16).padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

const NAMES: [number, string][] = [
  [14, 'Red'], [42, 'Orange'], [68, 'Yellow'], [92, 'Lime'], [158, 'Green'], [186, 'Teal'], [202, 'Cyan'], [246, 'Blue'],
  [264, 'Indigo'], [296, 'Purple'], [344, 'Pink'], [361, 'Red'],
];
export function wheelName({ hue, strength }: WheelPoint): string {
  const name = NAMES.find(([limit]) => hue < limit)?.[1] ?? 'Red';
  return strength < 0.4 ? `Soft ${name.toLowerCase()}` : name;
}

/** Position from the centre of the wheel, from -1 to 1 each way. */
export function wheelPosition({ hue, strength }: WheelPoint) {
  const angle = (hue * Math.PI) / 180;
  return { x: Math.sin(angle) * strength, y: -Math.cos(angle) * strength };
}
export function wheelPointAt(x: number, y: number): WheelPoint {
  return {
    hue: Math.round(((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360) % 360,
    strength: Math.min(1, Math.hypot(x, y)),
  };
}

export function wheelDistance(a: WheelPoint, b: WheelPoint): number {
  const p = wheelPosition(a), q = wheelPosition(b);
  return Math.hypot(p.x - q.x, p.y - q.y);
}
export const TOO_CLOSE = 0.3;

const START_HUES = [214, 148, 278, 24, 328, 184, 50, 0, 198, 88, 248, 306];
/** The first starting colour that is easy to tell apart from the ones in use. */
export function nextWheelPoint(used: WheelPoint[]): WheelPoint {
  const options = START_HUES.map(hue => ({ hue, strength: 0.82 }));
  // Match the database allocator, including hex quantisation near the boundary.
  for (const strength of [1, 0.6, 0.3, 0]) {
    for (let hue = 0; hue < 360; hue += 10) options.push({hue, strength});
  }
  return options.find(option => {
    const saved = wheelPointFor(wheelHex(option));
    return used.every(point => wheelDistance(point, saved) >= TOO_CLOSE);
  }) ?? options[0];
}

/** Black or white, whichever reads better on the colour. */
export function inkOn(hex: string): string {
  const [r, g, b] = [1, 3, 5].map(at => {
    const value = parseInt(hex.slice(at, at + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return 1.05 / (luminance + 0.05) >= 4.5 ? '#ffffff' : '#0f1623';
}

/** The closest place on the wheel to a colour saved earlier, so older colours can be shown and compared too. */
export function wheelPointFor(hex: string): WheelPoint {
  const value = /^#[0-9a-f]{6}$/i.test(hex) ? hex : '#3b82f6';
  const [r, g, b] = [1, 3, 5].map(at => parseInt(value.slice(at, at + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), range = max - min;
  const lightness = (max + min) / 2;
  const saturation = range ? range / (1 - Math.abs(2 * lightness - 1)) : 0;
  const sixth = !range ? 0 : max === r ? ((g - b) / range + 6) % 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4;
  return { hue: Math.round(sixth * 60) % 360, strength: Math.min(1, Math.max(0, (saturation - 0.2) / 0.62)) };
}

export function hasColourClash(colours: string[]) {
  const points = colours.map(wheelPointFor);
  return points.some((point,i) => points.slice(0,i).some(other => wheelDistance(other,point) < TOO_CLOSE));
}

export function classColour(used: string[], preferred?: string) {
  if (preferred && /^#[0-9a-f]{6}$/i.test(preferred) &&
    used.every(hex => wheelDistance(wheelPointFor(hex),wheelPointFor(preferred)) >= TOO_CLOSE)) return preferred;
  return wheelHex(nextWheelPoint(used.map(wheelPointFor)));
}
