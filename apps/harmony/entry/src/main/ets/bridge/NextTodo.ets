import { bundleManager, Want } from '@kit.AbilityKit';
import { BusinessError, deviceInfo } from '@kit.BasicServicesKit';
import { scanBarcode, scanCore } from '@kit.ScanKit';
import { vibrator } from '@kit.SensorServiceKit';
import { Shell } from '../shell/Shell';
import { openAttachment, saveAttachment, share, shareLog, writeAttachment } from './Attachments';
import { calendarTarget, clearCalendar, deviceCalendars, setCalendar, updateCalendar } from './Calendar';
import { allowed, ask } from './Calendars';
import { forget, signIn } from './Changes';
import { location } from './Location';
import { findComputer } from './Computers';
import { certificateInvalid } from './Http';
import { backupLocal, commitRestore, openLocal, prepareRestore, restart, setLocalMode, startLocal } from './Local';
import { Args, Plugin, work } from './Plugin';
import { prefs } from './Preferences';
import { clearReminders, Lists, setReminders } from './Reminders';
import { setBadge } from './Badge';
import { troubledOf, watch } from './Safety';
import { openedFile, takeShared } from './Shared';
import {
  addWidget, clearWidgets, goBy, setWidgetCard, setWidgetFilter, setWidgetLook, setWidgetName, setWidgetShows, speak, takeChanges, updateColors, updateCountdown, updateDays, updateWidgets, widgetLook, widgets,
} from './Widgets';
import { log } from '../widgets/RunLog';

class Info {
  version: string;
  native: number;

  constructor(version: string, native: number) {
    this.version = version;
    this.native = native;
  }
}

class Allowed {
  notify: boolean;

  constructor(notify: boolean) {
    this.notify = notify;
  }
}

/** As `ReminderSettings` in `apps/web/src/mobile.ts`: on HarmonyOS, `notify` is whether the reminders can be
 * written in the calendar, which shows them (docs/harmonyos.md#提醒). */
class ReminderSettings extends Allowed {
  exact = true;
  card = false;
  overlay = false;
}

/** The calendar's, as Capacitor's `PermissionState`: once turned down, the system no longer asks. */
class Permissions {
  calendar: string;

  constructor(calendar: string) {
    this.calendar = calendar;
  }
}

class Scanned {
  text?: string;

  constructor(text?: string) {
    this.text = text;
  }
}

/** Scan Kit's code for the user leaving the scanner. */
const SCAN_CANCELLED = 1000500002;

/** Scans until a QR code starts with `prefix`, others passed over, as on Android: the system's scanner
 * gives the first code it sees, so it opens again. Nothing when the user went back. */
async function scan(prefix: string): Promise<Scanned> {
  for (;;) {
    try {
      const found = await scanBarcode.startScanForResult(Shell.context, {
        scanTypes: [scanCore.ScanType.QR_CODE],
        enableMultiMode: false,
        enableAlbum: true,
      });
      if (found.originalValue.startsWith(prefix)) {
        return new Scanned(found.originalValue);
      }
    } catch (e) {
      if ((e as BusinessError).code === SCAN_CANCELLED) {
        return new Scanned();
      }
      throw e as Error;
    }
  }
}

/** Whether the device has a motor, as the system tells from HarmonyOS 5.1.1 (API 19) on; before, taken to have one. */
const hasMotor = (): boolean => deviceInfo.sdkApiVersion < 19 || vibrator.getVibratorInfoSync().length > 0;

/** The app's own plugin, `NextTodoPlugin` in `apps/web/src/mobile.ts`: what HarmonyOS has of it
 * (docs/harmonyos.md#和网页端的桥). */
export const nextTodoPlugin: Plugin = {
  'appInfo': async () => {
    const bundle = bundleManager.getBundleInfoForSelfSync(bundleManager.BundleFlag.GET_BUNDLE_INFO_DEFAULT);
    return new Info(bundle.versionName, bundle.versionCode);
  },
  'webReady': async () => undefined,
  'setLanguage': work($r('app.string.setting_language'), async (args: Args) => {
    prefs().putSync('language', args['language'] as string);
    await prefs().flush();
    await speak(args['language'] as string);
    return undefined;
  }),
  'setTimeZone': work($r('app.string.setting_time_zone'), async (args: Args) => {
    await goBy(args['zone'] as string | null ?? undefined);
    return undefined;
  }),
  'setSystemBars': async (args: Args) => {
    await Shell.colorBars(args['color'] as string, args['dark'] as boolean);
    return undefined;
  },
  'moveWindow': async () => {
    Shell.move();
    return undefined;
  },
  'zoomWindow': async () => {
    await Shell.zoom();
    return undefined;
  },
  'openAppSettings': async () => {
    const want: Want = {
      bundleName: 'com.huawei.hmos.settings',
      abilityName: 'com.huawei.hmos.settings.MainAbility',
      uri: 'application_info_entry',
      parameters: { 'pushParams': Shell.context.abilityInfo.bundleName },
    };
    await Shell.context.startAbility(want);
    return undefined;
  },
  'scanQr': async (args: Args) => scan(args['prefix'] as string),
  'setReminders': work($r('app.string.setting_reminders'), async (args: Args) => {
    // The number whatever the calendar does: its failing is told all the same.
    try {
      await setReminders(args as Object as Lists);
    } finally {
      await setBadge(JSON.parse(args['badge'] as string));
    }
    return undefined;
  }),
  'clearReminders': work($r('app.string.clearing_reminders'), async (args: Args) => {
    try {
      await clearReminders(args['made'] as number);
    } finally {
      await setBadge([]);
    }
    return undefined;
  }),
  'reminderSettings': work($r('app.string.reading_calendar_permission'), async () => new ReminderSettings(allowed())),
  'writeAttachment': work($r('app.string.reading_attachment'), async (args: Args) => {
    writeAttachment(args);
    return undefined;
  }),
  'openAttachment': work($r('app.string.opening_attachment'), async (args: Args) => {
    await openAttachment(args);
    return undefined;
  }),
  'saveAttachment': work($r('app.string.saving_attachment'), saveAttachment),
  'share': work($r('app.string.sharing'), async (args: Args) => {
    await share(args);
    return undefined;
  }),
  // What the page has to say of itself (`PageLog`).
  'log': async (args: Args) => {
    log(`page ${args['log'] as string}`);
    return undefined;
  },
  'shareLog': work($r('app.string.sharing_log'), async () => {
    await shareLog();
    return undefined;
  }),
  // A light touch as the user does something (docs/ui.md#触感反馈), none with the system's haptics off.
  'haptic': work($r('app.string.vibrating'), async (args: Args) => {
    const effect = args['touch'] === 'tick' ? vibrator.HapticFeedback.EFFECT_SOFT : vibrator.HapticFeedback.EFFECT_HARD;
    if (hasMotor() && vibrator.isSupportEffectSync(effect)) {
      await vibrator.startVibration({ type: 'preset', effectId: effect, count: 1 }, { usage: 'touch' });
    }
    return undefined;
  }),
  // For a plugin (docs/design/plugins/runtime.md#这台设备), as ArkWeb's navigator.vibrate is not known to work.
  'vibrate': work($r('app.string.vibrating'), async (args: Args) => {
    if (hasMotor()) {
      await vibrator.startVibration({ type: 'time', duration: args['ms'] as number }, { usage: 'notification' });
    }
    return undefined;
  }),
  'location': work($r('app.string.locating'), location),
  'takeShared': work($r('app.string.reading_shared'), takeShared),
  'openedFile': work($r('app.string.reading_file'), openedFile),
  'allowNotifications': work($r('app.string.asking_calendar'), async () => new Allowed(await ask())),
  'calendar': work($r('app.string.reading_calendar_settings'), calendarTarget),
  'calendars': deviceCalendars,
  'setCalendar': work($r('app.string.updating_calendar'), setCalendar),
  'updateCalendar': work($r('app.string.updating_calendar'), updateCalendar),
  'clearCalendar': work($r('app.string.clearing_calendar'), clearCalendar),
  'checkPermissions': async () => new Permissions(allowed() ? 'granted' : 'prompt'),
  'requestPermissions': work($r('app.string.asking_calendar'), async () => new Permissions(await ask() ? 'granted' : 'denied')),
  'openLocal': work($r('app.string.opening_local'), openLocal),
  'startLocal': work($r('app.string.starting_local'), startLocal),
  'setLocalMode': work($r('app.string.switching_local'), setLocalMode),
  'restart': restart,
  'findComputer': findComputer,
  'certificateInvalid': certificateInvalid,
  'backupLocal': work($r('app.string.backing_up'), backupLocal),
  'prepareRestore': work($r('app.string.reading_backup'), prepareRestore),
  'commitRestore': work($r('app.string.restoring'), commitRestore),
  'widgets': work($r('app.string.reading_widgets'), widgets),
  'addWidget': work($r('app.string.adding_widget'), addWidget),
  'setWidgetCard': work($r('app.string.setting_widget_card'), setWidgetCard),
  'setWidgetName': work($r('app.string.naming_widget'), setWidgetName),
  'setWidgetShows': work($r('app.string.setting_widget_shows'), setWidgetShows),
  'setWidgetFilter': work($r('app.string.setting_widget_filter'), setWidgetFilter),
  'updateWidgets': work($r('app.string.updating_widgets'), updateWidgets),
  'clearWidgets': work($r('app.string.updating_widgets'), clearWidgets),
  'updateDays': work($r('app.string.updating_days'), updateDays),
  'updateColors': work($r('app.string.updating_colors'), updateColors),
  'updateCountdown': work($r('app.string.updating_countdown'), updateCountdown),
  'widgetLook': work($r('app.string.reading_widgets'), widgetLook),
  'setWidgetLook': work($r('app.string.setting_look'), setWidgetLook),
  // Changes made natively (docs/android.md#原生发出的改动) come from the cards alone, as a reminder cannot
  // complete anything here (docs/harmonyos.md#提醒).
  'signIn': work($r('app.string.deleting_others_changes'), async (args: Args) => {
    await signIn(args['user'] as string);
    return undefined;
  }),
  'takeChanges': work($r('app.string.reading_changes'), takeChanges),
  'forgetChanges': work($r('app.string.deleting_changes'), async () => {
    await forget();
    return undefined;
  }),
  'watch': watch,
  'troubled': troubledOf,
};
