import { UIAbility, Want } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';
import { rpc } from '@kit.IPCKit';
import { forgetAttachments } from '../bridge/Attachments';
import { openLocal, writeOut } from '../bridge/Local';
import { localOn, migrateSession } from '../bridge/Preferences';
import { watching } from '../bridge/Safety';
import { pull } from '../bridge/Server';
import { keepShared } from '../bridge/Shared';
import { completeFromCard } from '../bridge/Widgets';
import { drawsTitleBar, onComputer, Shell } from '../shell/Shell';
import { Files } from '../widgets/Files';
import { Completing } from '../widgets/Kept';
import { failed, log, started } from '../widgets/RunLog';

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

/** What a card's event comes with, as its page posts it: a link to open (`router`), or a task to complete
 * (`call`), as JSON. */
interface CardParams {
  url?: string;
  complete?: string;
}

/** The answer to a card's call, which the card does not read. */
class Answered implements rpc.Parcelable {
  marshalling(out: rpc.MessageSequence): boolean {
    return true;
  }

  unmarshalling(from: rpc.MessageSequence): boolean {
    return true;
  }
}

export default class EntryAbility extends UIAbility {
  onCreate(want: Want): void {
    Shell.context = this.context;
    // In effect in this process at once; written to the disk meanwhile.
    Files.use(this.context, 'app');
    migrateSession().catch((e: Error) => failed('session not saved', e));
    started(localOn() ? 'local mode' : 'with a server');
    // A card's circle, the process started in the background should it not be running.
    this.callee.on('complete', (data: rpc.MessageSequence) => {
      const params = JSON.parse(data.readString()) as CardParams;
      completeFromCard(JSON.parse(params.complete!) as Completing)
        .catch((e: Error) => failed('not completed from a card', e));
      return new Answered();
    });
    forgetAttachments();
    if (localOn()) {
      // The page asks again, and says why it failed.
      openLocal().catch((e: Error) => failed('local mode did not start', e));
    }
    this.opened(want);
  }

  onNewWant(want: Want): void {
    this.opened(want);
  }

  onDestroy(): void {
    this.callee.off('complete');
  }

  onWindowStageCreate(stage: window.WindowStage): void {
    Shell.window = stage.getMainWindowSync();
    // The page runs under the system's bars, keeping clear of them by what `Shell.writeInsets` gives it.
    Shell.window.setWindowLayoutFullScreen(true);
    if (onComputer) {
      stage.setWindowRectAutoSave(true);
    }
    stage.loadContent('pages/Index', () => {
      // The window has its title bar only now.
      if (drawsTitleBar) {
        Shell.drawToTop();
      }
    });
  }

  onForeground(): void {
    log('app in front');
    Shell.active = true;
    watching(true);
    Shell.emit('appStateChange', new State(true));
    Shell.emit('resume');
    if (localOn()) {
      // Syncing through a drive, what other devices did comes now, not within half a minute.
      pull(0);
    }
  }

  onBackground(): void {
    log('app left');
    Shell.active = false;
    watching(false);
    Shell.emit('appStateChange', new State(false));
    Shell.emit('pause');
    if (localOn()) {
      writeOut();
    }
  }

  /** A link the app was opened at, `nexttodo://…`, by another app or a card; or another app's share, which
   * the page takes into the add box (docs/harmonyos.md#分享到-nexttodo); or a folder's file (docs/harmonyos.md#打开导出的文件夹). */
  private opened(want: Want): void {
    const uri = want.uri ?? '';
    if (want.action === 'ohos.want.action.sendData') {
      keepShared(want).then((link: string) => Shell.keep('appUrlOpen', new Opened(link)));
    } else if (uri.startsWith('nexttodo://') || (want.action === 'ohos.want.action.viewData' && uri.startsWith('file://'))) {
      // First: picked among the apps that open it, it comes with `params` of the system's, which a card has too.
      Shell.keep('appUrlOpen', new Opened(uri));
    } else if (want.parameters?.['params'] !== undefined) {
      const url = (JSON.parse(want.parameters['params'] as string) as CardParams).url;
      if (url?.startsWith('nexttodo://')) {
        Shell.keep('appUrlOpen', new Opened(url));
      }
    }
  }
}
