import { UIAbility, Want } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { forgetAttachments } from '../bridge/Attachments';
import { localOn, openLocal, writeOut } from '../bridge/Local';
import { pull } from '../bridge/Server';
import { keepShared } from '../bridge/Shared';
import { Shell } from '../shell/Shell';

class State {
  isActive: boolean;

  constructor(isActive: boolean) {
    this.isActive = isActive;
  }
}

class Opened {
  url: string;

  constructor(url: string) {
    this.url = url;
  }
}

export default class EntryAbility extends UIAbility {
  onCreate(want: Want): void {
    Shell.context = this.context;
    forgetAttachments();
    if (localOn()) {
      // The page asks again, and says why it failed.
      openLocal().catch((e: Error) => hilog.warn(0, 'NextTodo', 'local mode did not start: %{public}s', e.message));
    }
    this.opened(want);
  }

  onNewWant(want: Want): void {
    this.opened(want);
  }

  onWindowStageCreate(stage: window.WindowStage): void {
    Shell.window = stage.getMainWindowSync();
    // The page runs under the system's bars, keeping clear of them by what `Shell.writeInsets` gives it.
    Shell.window.setWindowLayoutFullScreen(true);
    stage.loadContent('pages/Index');
  }

  onForeground(): void {
    Shell.active = true;
    Shell.emit('appStateChange', new State(true));
    Shell.emit('resume');
    if (localOn()) {
      // Syncing through a drive, what other devices did comes now, not within half a minute.
      pull(0);
    }
  }

  onBackground(): void {
    Shell.active = false;
    Shell.emit('appStateChange', new State(false));
    Shell.emit('pause');
    if (localOn()) {
      writeOut();
    }
  }

  /** A link the app was opened at, `nexttodo://…`; or another app's share, which the page takes into the
   * add box (docs/harmonyos.md#分享到-nexttodo). */
  private opened(want: Want): void {
    if (want.action === 'ohos.want.action.sendData') {
      keepShared(want);
      Shell.keep('appUrlOpen', new Opened('nexttodo://shared'));
    } else if (want.uri?.startsWith('nexttodo://')) {
      Shell.keep('appUrlOpen', new Opened(want.uri));
    }
  }
}
