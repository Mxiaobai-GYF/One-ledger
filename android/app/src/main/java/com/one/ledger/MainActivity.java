package com.one.ledger;

import android.graphics.Color;
import android.os.Bundle;
import android.view.Window;
import android.webkit.WebView;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

  @Override
  public void onCreate(Bundle savedInstanceState) {
    // 只有 arm 架构才有对应的离线语音库；其他架构不注册插件，
    // 前端发现插件不存在会自动回落到系统语音识别，不会闪退。
    if (VoskSpeechPlugin.isDeviceSupported()) {
      registerPlugin(VoskSpeechPlugin.class);
    }
    super.onCreate(savedInstanceState);
    if (VoskSpeechPlugin.isDeviceSupported()) {
      // 装好后立刻在后台解压模型，等用户第一次点麦克风时基本已经就绪
      new Thread(() -> VoskSpeechPlugin.warmUp(getApplicationContext(), "vosk-model-small-cn-0.22")).start();
    }
    applyEdgeToEdge();
    pushStatusBarInset(0);
  }

  @Override
  public void onResume() {
    super.onResume();
    // 从后台回来、或者上面盖过别的界面（系统语音、权限弹窗）之后，
    // 窗口装饰可能被系统按主题重刷一遍，这里再强制一次，状态栏才不会又变回色块。
    applyEdgeToEdge();
    pushStatusBarInset(0);
    // 启动图 / 系统弹窗收起后，主题可能又被刷一遍，这里再补两次
    android.os.Handler handler = new android.os.Handler(android.os.Looper.getMainLooper());
    handler.postDelayed(this::applyEdgeToEdge, 700);
    handler.postDelayed(this::applyEdgeToEdge, 1500);
  }

  @Override
  public void onWindowFocusChanged(boolean hasFocus) {
    super.onWindowFocusChanged(hasFocus);
    if (hasFocus) {
      applyEdgeToEdge();
    }
  }

  /** 状态栏透明 + 内容延伸到状态栏底下；原生直接做，不依赖前端插件时机 */
  private void applyEdgeToEdge() {
    Window window = getWindow();
    WindowCompat.setDecorFitsSystemWindows(window, false);
    window.setStatusBarColor(Color.TRANSPARENT);
    WindowInsetsControllerCompat controller = new WindowInsetsControllerCompat(window, window.getDecorView());
    controller.setAppearanceLightStatusBars(true);
  }

  /**
   * 状态栏做成透明的，网页就能一直画到屏幕最顶端。
   * 但安卓 WebView 不提供 env(safe-area-inset-top)，只能原生量好高度塞给 CSS 变量。
   */
  private void pushStatusBarInset(int attempt) {
    WebView webView = getBridge() == null ? null : getBridge().getWebView();
    if (webView == null) {
      // 桥还没建好，稍后再试（最多 6 秒）
      if (attempt < 20) {
        new android.os.Handler(android.os.Looper.getMainLooper())
          .postDelayed(() -> pushStatusBarInset(attempt + 1), 300);
      }
      return;
    }
    // getDimensionPixelSize 给的是屏幕物理像素，CSS 里用的是逻辑像素，得按 density 折算
    float density = getResources().getDisplayMetrics().density;
    if (density <= 0) {
      density = 1f;
    }
    int height = Math.round(statusBarHeight() / density);
    String script = "document.documentElement.style.setProperty('--status-h','" + height + "px')";
    webView.post(() -> webView.evaluateJavascript(script, null));
    webView.postDelayed(() -> webView.evaluateJavascript(script, null), 900);
  }

  private int statusBarHeight() {
    int id = getResources().getIdentifier("status_bar_height", "dimen", "android");
    if (id > 0) {
      return getResources().getDimensionPixelSize(id);
    }
    float density = getResources().getDisplayMetrics().density;
    return Math.round(24 * density);
  }
}
