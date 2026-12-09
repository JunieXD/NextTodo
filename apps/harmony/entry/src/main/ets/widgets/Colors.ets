import { Look } from './Kept';

/** The colours the widgets are drawn in (docs/android/widgets.md, `Look.kt`'s `Colors`), as the page hands
 * them over (`nativeColors` in `apps/web/src/mobile.ts`): `#rrggbb` each, a theme's light and dark ones, and
 * each folder's whose tasks have a colour, by path. */
export interface Palettes {
  light: Record<string, string>;
  dark: Record<string, string>;
  folders: Record<string, Tints>;
}

/** A folder's colours for its tasks: the circle, light and dark, and the mark on it filled. */
export interface Tints {
  mark: Mark;
}

export interface Mark {
  on: string;
  light: string;
  dark: string;
}

/** Emerald's, the theme colour at first, as `EMERALD` in `apps/web/src/domain/widget-look.ts`. */
const EMERALD: Palettes = {
  light: {
    'primary': '#1B6B51', 'onPrimary': '#FFFFFF', 'surface': '#F5FBF6', 'onSurface': '#171D1A', 'onSurfaceVariant': '#404944',
    'outline': '#707973', 'error': '#BA1A1A', 'warn': '#8A5100', 'divider': '#DDE4DF',
  },
  dark: {
    'primary': '#8BD6B6', 'onPrimary': '#003827', 'surface': '#0F1512', 'onSurface': '#DEE4DF', 'onSurfaceVariant': '#BFC9C2',
    'outline': '#89938D', 'error': '#FFB4AB', 'warn': '#FFB870', 'divider': '#2A302D',
  },
  folders: {},
};

/** `white`, `black` or `#rrggbb`. */
const colorOf = (s: string): string => s === 'white' ? '#FFFFFF' : s === 'black' ? '#000000' : s;

const channels = (c: string): number[] => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));

/** Whether dark text reads better on `c` than light: it is nearer white than black by contrast, by WCAG's
 * relative luminance. */
function light(c: string): boolean {
  const linear = channels(c).map((v) => v / 255).map((v) => v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2] > 0.179;
}

/** `c`, `a` of it opaque, as ArkUI writes it: `#aarrggbb`. */
const alpha = (c: string, a: number): string => `#${Math.round(a * 255).toString(16).padStart(2, '0')}${c.slice(1)}`;

/** Of `colors`, as `look` has them, the system `dark` or not: the text and the marks those of the palette
 * that go on a light background or a dark one; one's own text colour, fainter for what is less to the fore. */
export class Colors {
  private palettes: Palettes;
  private tone: 'light' | 'dark';
  private own?: string;
  readonly background: string;

  constructor(look: Look, colors: Object | undefined, dark: boolean) {
    this.palettes = colors === undefined ? EMERALD : colors as Palettes;
    const system = dark ? 'dark' : 'light';
    const ground = look.background === 'system' ? this.palette(system)['surface'] : colorOf(look.background);
    this.own = look.text === 'auto' ? undefined : colorOf(look.text);
    if (this.own !== undefined) {
      this.tone = light(this.own) ? 'dark' : 'light';
    } else if (look.background === 'system' || look.opacity < 50) {
      // Mostly the wallpaper shows through, light or dark no one knows: as the system is.
      this.tone = system;
    } else {
      this.tone = light(ground) ? 'light' : 'dark';
    }
    this.background = alpha(ground, look.opacity / 100);
  }

  private palette(tone: 'light' | 'dark'): Record<string, string> {
    return tone === 'light' ? this.palettes.light : this.palettes.dark;
  }

  private of(role: string): string {
    return this.palette(this.tone)[role];
  }

  /** One's own text colour, `a` of it, or else the palette's `role`. */
  private faint(a: number, role: string): string {
    return this.own === undefined ? this.of(role) : alpha(this.own, a);
  }

  get text(): string {
    return this.own ?? this.of('onSurface');
  }

  get secondary(): string {
    return this.faint(0.7, 'onSurfaceVariant');
  }

  get done(): string {
    return this.faint(0.5, 'outline');
  }

  get divider(): string {
    return this.faint(0.15, 'divider');
  }

  get overdue(): string {
    return this.of('error');
  }

  get today(): string {
    return this.of('warn');
  }

  /** The circle of a task in the folder at `path`: its folder's colour, should tasks have them, or else the
   * primary. */
  mark(path: string): string {
    const mark = this.palettes.folders[path]?.mark;
    return mark === undefined ? this.of('primary') : this.tone === 'light' ? mark.light : mark.dark;
  }

  /** The tick on the circle filled. */
  onMark(path: string): string {
    return this.palettes.folders[path]?.mark.on ?? this.of('onPrimary');
  }

  /** Whether tasks in the folders at `paths` are in their folders' colours, which then tell where they are:
   * each has one, but those in the top level, which have no folder to tell. */
  byFolder(paths: string[]): boolean {
    return Object.keys(this.palettes.folders).length > 0 && paths.every((p) => p === '/' || this.palettes.folders[p] !== undefined);
  }
}
