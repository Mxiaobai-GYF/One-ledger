package com.one.ledger;

import android.os.Build;

/**
 * 设备能力探测，故意不碰任何 sherpa-onnx 的类：
 * 万一设备架构不受支持，连插件类都不该被加载，否则静态链接 native 库时会抛
 * UnsatisfiedLinkError，把整个 App 拖下水。
 */
public final class DeviceSupport {

  // 与 build.gradle 的 abiFilters 保持一致：只打包了 arm64-v8a 与 armeabi-v7a。
  private static final String[] SUPPORTED_ABIS = new String[] { "arm64-v8a", "armeabi-v7a" };

  private DeviceSupport() {}

  public static boolean supportsOfflineModel() {
    String[] abis = Build.SUPPORTED_ABIS;
    if (abis == null) {
      return false;
    }
    for (String abi : abis) {
      for (String supported : SUPPORTED_ABIS) {
        if (supported.equalsIgnoreCase(abi)) {
          return true;
        }
      }
    }
    return false;
  }

  public static String explain(Throwable error) {
    if (error == null) {
      return "未知错误";
    }
    if (error instanceof UnsatisfiedLinkError || error instanceof NoClassDefFoundError) {
      return "这台设备的 CPU 架构没有对应的离线语音库，改用系统语音识别";
    }
    if (error instanceof OutOfMemoryError) {
      return "内存不够了，关掉几个后台应用再试";
    }
    String message = error.getMessage();
    return error.getClass().getSimpleName() + (message == null ? "" : ": " + message);
  }
}
