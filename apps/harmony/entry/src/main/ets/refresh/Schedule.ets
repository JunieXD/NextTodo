import { workScheduler } from '@kit.BackgroundTasksKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { Files } from '../widgets/Files';
import { failed } from '../widgets/RunLog';

/** How often the system is asked to refresh: the most it does, of an app in use every day. */
const EVERY_MS = 2 * 60 * 60 * 1000;

/** What asking for one there is already fails with; the system gives it as a string here. */
const THERE = '9700005';

const work = (): workScheduler.WorkInfo => ({
  workId: 1,
  bundleName: Files.context.applicationInfo.name,
  abilityName: 'Refresh',
  networkType: workScheduler.NetworkType.NETWORK_TYPE_ANY,
  isRepeat: true,
  repeatCycleTime: EVERY_MS,
  isPersisted: true,
});

/** Has the system run `Refresh` from now on, with the network there, after the device starts again too; or no longer. Said each time: the
 * other process may have said otherwise since. */
export function refreshing(on: boolean): void {
  try {
    if (on) {
      workScheduler.startWork(work());
    } else {
      workScheduler.stopWork(work(), true);
    }
  } catch (e) {
    if (on && `${(e as BusinessError).code}` !== THERE) {
      failed('no refresh in the background', e as Error);
    }
  }
}

/** This time's is done: the system needn't wait for its two minutes to end it. */
export const over = (): void => workScheduler.stopWork(work(), false);
