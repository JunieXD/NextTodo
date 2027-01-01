import { WorkSchedulerExtensionAbility } from '@kit.BackgroundTasksKit';
import { refreshReminders } from '../bridge/Reminders';
import { Files } from '../widgets/Files';
import { failed, log } from '../widgets/RunLog';
import { over } from './Schedule';

/** The latest reminders with the app not running, whenever the system gives the time (docs/harmonyos.md#在后台取最新的): in a process of its
 * own, which reaches the system's calendar, as the app's started in the background doesn't. */
export default class Refresh extends WorkSchedulerExtensionAbility {
  onWorkStart(): void {
    Files.use(this.context, 'refresh');
    log('woken to refresh');
    refreshReminders().catch((e: Error) => failed('not refreshed', e))
      .finally(over);
  }
}
