#!/usr/bin/env bash
# Boots the Android lab emulator (Android 10, x86_64) when none is running. Works without KVM (software CPU):
# slow (about 2 minutes to boot) but enough to drive the app. Android 15 images are too heavy without KVM.
# Usage: bash scripts/android/emulator.sh     Then: pnpm android:lab
set -euo pipefail
export ANDROID_HOME="${ANDROID_HOME:-/opt/android-sdk}" ANDROID_SDK_ROOT="${ANDROID_HOME:-/opt/android-sdk}" ANDROID_I_WANT_MY_TCG=yes
ADB="$ANDROID_HOME/platform-tools/adb"; AVD="${AVD:-dske29}"; IMAGE="system-images;android-29;default;x86_64"
if "$ADB" devices | grep -q $'\tdevice$'; then echo "emulator already running"; exit 0; fi
if ! "$ANDROID_HOME/emulator/emulator" -list-avds | grep -qx "$AVD"; then
  yes | "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" "emulator" "$IMAGE" >/dev/null
  echo no | "$ANDROID_HOME/cmdline-tools/latest/bin/avdmanager" create avd -n "$AVD" -k "$IMAGE" -d "Nexus 5" >/dev/null
  CFG="$HOME/.android/avd/$AVD.avd/config.ini"   # 720x1280: a small phone, and light enough for a software CPU
  for kv in hw.lcd.width=720 hw.lcd.height=1280 hw.lcd.density=320 hw.ramSize=1536M hw.keyboard=no; do
    sed -i "/^${kv%%=*} *=/d" "$CFG"; echo "${kv%%=*} = ${kv#*=}" >> "$CFG"
  done
fi
ACCEL=$([ -w /dev/kvm ] && echo auto || echo off)
nohup "$ANDROID_HOME/emulator/emulator" -avd "$AVD" -no-window -no-audio -no-snapshot -no-boot-anim -gpu swiftshader_indirect \
  -accel "$ACCEL" -cores 4 -no-metrics > /tmp/dske-emulator.log 2>&1 &
"$ADB" wait-for-device
until [ "$("$ADB" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; do sleep 5; done
for a in window_animation_scale transition_animation_scale animator_duration_scale; do "$ADB" shell settings put global $a 0; done
echo "emulator ready ($AVD, accel=$ACCEL)"
