import { resourceManager } from '@kit.LocalizationKit';
import { Shell } from '../shell/Shell';
import { prefs } from './Preferences';

/** The app's words (`resources/<language>/element`) in its language: the web app's, which it hands over as it
 * starts (docs/design/languages.md#用哪种); till it first has, the system's, English where the app has none. */
export function words(): resourceManager.ResourceManager {
  const system = Shell.context.resourceManager;
  const code = prefs().getSync('language', '') as string;
  if (code === '') {
    return system;
  }
  const config = system.getOverrideConfiguration();
  config.locale = code;
  return system.getOverrideResourceManager(config);
}

/** The app's language, as `words` speaks it. */
export const language = (): string => words().getStringSync($r('app.string.language').id);
