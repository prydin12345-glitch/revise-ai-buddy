/** Turns a student's subject colour into readable text, banner and picture colours for either theme. */
type Rgb = [number, number, number];
const WHITE: Rgb = [255, 255, 255], BLACK: Rgb = [0, 0, 0], NAVY: Rgb = [15, 22, 35], CARD: Rgb = [23, 33, 48];

const parse = (hex: string): Rgb => {
  const value = /^#[0-9a-f]{6}$/i.test(hex) ? hex : /^#[0-9a-f]{3}$/i.test(hex) ? `#${[...hex.slice(1)].map(c => c + c).join('')}` : '#3b82f6';
  return [1, 3, 5].map(at => parseInt(value.slice(at, at + 2), 16)) as Rgb;
};
const mix = (a: Rgb, b: Rgb, amount: number) => a.map((value, i) => value + (b[i] - value) * amount) as Rgb;
const css = (colour: Rgb) => `rgb(${colour.map(Math.round).join(' ')})`;
const luminance = (colour: Rgb) => {
  const [r, g, b] = colour.map(value => { const v = value / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: Rgb, b: Rgb) => {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

const bareHsl = (colour: Rgb) => {
  const [r, g, b] = colour.map(value => Math.min(255, Math.max(0, value)) / 255), max = Math.max(r, g, b), min = Math.min(r, g, b), range = max - min;
  const lightness = (max + min) / 2, saturation = range ? range / (1 - Math.abs(2 * lightness - 1)) : 0;
  const hue = !range ? 0 : max === r ? ((g - b) / range + 6) % 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4;
  return `${Math.round(hue * 60)} ${Math.round(Math.min(1, saturation) * 100)}% ${Math.round(lightness * 100)}%`;
};

export interface SubjectLook {
  /** Subject colour, lightened or darkened until it reads on a card. */ ink: string;
  /** Banner glow. */ glow: string;
  /** Banner base. */ base: string;
  /** `ink` as the bare `H S% L%` that theme variables hold. */ inkHsl: string;
  /** A paper folder in this colour: its back, edge, lower half, and a brighter pair for the empty drawing. */ folder: { back: string; edge: string; deep: string; lift: string; shine: string };
  /** Picture shading, from shadow to highlight, one table per channel. */ tables: [string, string, string];
}

export function subjectLook(hex: string, dark: boolean): SubjectLook {
  const colour = parse(hex);
  const max = Math.max(...colour) / 255, min = Math.min(...colour) / 255, range = max - min;
  const lightness = (max + min) / 2;
  const saturation = range ? Math.min(1, (range / (1 - Math.abs(2 * lightness - 1))) * 1.3) : 0;
  const [r, g, b] = colour.map(value => value / 255);
  const hue = !range ? 0 : max === r ? ((g - b) / range + 6) % 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4;
  const at = (l: number) => [0, 8, 4].map(n => {
    const k = (n + hue * 2) % 12;
    return 255 * (l - saturation * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  }) as Rgb;
  const behind = dark ? CARD : WHITE, wanted = dark ? 6.6 : 4.8;
  let ink = at(lightness);
  for (let l = lightness; l > 0.1 && l < 0.92 && contrast(ink, behind) < wanted; l += dark ? 0.015 : -0.015) ink = at(l);
  const stops = dark
    ? [mix(BLACK, colour, 0.04), mix(BLACK, colour, 0.34), mix(BLACK, colour, 0.84), mix(colour, WHITE, 0.24), mix(colour, WHITE, 0.94)]
    : [mix(BLACK, colour, 0.4), mix(BLACK, colour, 0.82), mix(colour, WHITE, 0.1), mix(colour, WHITE, 0.52), mix(colour, WHITE, 0.97)];
  const table = (channel: number) => stops.map(stop => (stop[channel] / 255).toFixed(3)).join(' ');
  return {
    ink: css(ink),
    inkHsl: bareHsl(ink),
    glow: css(dark ? mix(NAVY, colour, 0.52) : mix(WHITE, colour, 0.2)),
    base: css(dark ? mix(NAVY, colour, 0.17) : mix(WHITE, colour, 0.05)),
    folder: {
      back: css(dark ? mix(colour, NAVY, 0.5) : mix(colour, WHITE, 0.45)),
      edge: css(mix(colour, dark ? NAVY : WHITE, 0.35)),
      deep: css(dark ? mix(colour, NAVY, 0.7) : mix(colour, WHITE, 0.84)),
      lift: css(dark ? mix(colour, NAVY, 0.22) : mix(colour, WHITE, 0.38)),
      shine: css(mix(colour, WHITE, dark ? 0.22 : 0.15)),
    },
    tables: [table(0), table(1), table(2)],
  };
}
