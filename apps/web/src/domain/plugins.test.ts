import { describe, expect, it } from "vitest";
import type { Device } from "../api/types/Device";
import { turned } from "./plugins";

const device = (id: string, kind: Device["kind"]): Device => ({ id, name: id, app: kind === "phone" ? "ios" : "browser", kind, pin: false, locked: false });
const [phone, tablet, mac, pc] = [device("1", "phone"), device("2", "phone"), device("3", "computer"), device("4", "computer")];
const devices = [phone, tablet, mac];

describe("turning a plugin on or off on this device", () => {
  it("adds this one to those it was on, whose kind may not be this one's", () => {
    expect(turned("calendar", "phones", mac.id, "computer", [...devices, pc], true)).toEqual(["1", "2", "3"]);
    expect(turned("calendar", ["2"], phone.id, "phone", devices, true)).toEqual(["1", "2"]);
  });

  it("turns one back on for all devices, those to come too, once it is on every one", () => {
    expect(turned("calendar", ["1", "2"], mac.id, "computer", devices, true)).toBe("all");
    expect(turned("calendar", "phones", mac.id, "computer", devices, true)).toBe("all");
  });

  it("turns one off nowhere on for all devices, and a daily summary for this one alone", () => {
    expect(turned("countdown", "none", mac.id, "computer", devices, true)).toBe("all");
    expect(turned("daily_summary", "none", mac.id, "computer", devices, true)).toEqual(["3"]);
  });

  it("leaves the others on, as they were, as it turns off here", () => {
    expect(turned("lunar", "all", tablet.id, "phone", devices, false)).toEqual(["1", "3"]);
    expect(turned("lunar", "phones", tablet.id, "phone", devices, false)).toEqual(["1"]);
    expect(turned("lunar", ["2"], tablet.id, "phone", devices, false)).toBe("none");
    expect(turned("lunar", "all", mac.id, "computer", [mac], false)).toBe("none");
  });

  it("changes nothing where it is so already, and what the server runs everywhere or nowhere", () => {
    expect(turned("lunar", "phones", phone.id, "phone", devices, true)).toBe("phones");
    expect(turned("ical", "all", mac.id, "computer", devices, false)).toBe("none");
    expect(turned("push", "none", phone.id, "phone", devices, true)).toBe("all");
  });
});
