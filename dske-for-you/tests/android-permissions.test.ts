import { describe, expect, it } from "vitest";

import { ALLOWED, parsePermissions, unexpected } from "../scripts/android/check-permissions.mjs";

const dump = `package: space.manus.workspaceapp.t021972152125806
uses-permission: name='android.permission.INTERNET'
uses-permission: name='android.permission.RECORD_AUDIO'
uses-permission: name='android.permission.READ_EXTERNAL_STORAGE' maxSdkVersion='32'
permission: space.manus.workspaceapp.t021972152125806.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION
uses-permission: name='space.manus.workspaceapp.t021972152125806.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION'
uses-permission: name='com.google.android.c2dm.permission.RECEIVE'
`;

describe("APK permission allowlist (build-apk.sh fails on anything else)", () => {
  it("reads every requested permission except the app's own internal one", () => {
    expect(parsePermissions(dump)).toEqual(["INTERNET", "RECORD_AUDIO", "READ_EXTERNAL_STORAGE", "com.google.android.c2dm.permission.RECEIVE"]);
  });

  it("flags the microphone, storage and push permissions nobody uses", () => {
    expect(unexpected(parsePermissions(dump), "customer")).toEqual(["RECORD_AUDIO", "READ_EXTERNAL_STORAGE", "com.google.android.c2dm.permission.RECEIVE"]);
  });

  it("customers' phones get no camera, notifications or background service; the staff apps do", () => {
    for (const p of ["CAMERA", "POST_NOTIFICATIONS", "FOREGROUND_SERVICE", "WAKE_LOCK"]) {
      expect(ALLOWED.customer).not.toContain(p);
      expect(ALLOWED.desk).toContain(p);
      expect(ALLOWED.owner).toContain(p);
    }
    expect(() => unexpected([], "other")).toThrow(/unknown variant/);
  });
});
