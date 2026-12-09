import { preferences } from '@kit.ArkData';
import { Shell } from '../shell/Shell';
import { Args, Plugin } from './Plugin';

let store: preferences.Preferences | undefined = undefined;

/** The page's keys and values, as Capacitor Preferences keeps them: the server and the token among them,
 * which the native side reads too. Private to the app. */
export function prefs(): preferences.Preferences {
  if (store === undefined) {
    store = preferences.getPreferencesSync(Shell.context, { name: 'NextTodo' });
  }
  return store;
}

class Got {
  value: string | null;

  constructor(value: string | null) {
    this.value = value;
  }
}

export const preferencesPlugin: Plugin = {
  'get': async (args: Args) => {
    const key = args['key'] as string;
    return new Got(prefs().hasSync(key) ? prefs().getSync(key, '') as string : null);
  },
  'set': async (args: Args) => {
    prefs().putSync(args['key'] as string, args['value'] as string);
    await prefs().flush();
    return undefined;
  },
  'remove': async (args: Args) => {
    prefs().deleteSync(args['key'] as string);
    await prefs().flush();
    return undefined;
  },
};
