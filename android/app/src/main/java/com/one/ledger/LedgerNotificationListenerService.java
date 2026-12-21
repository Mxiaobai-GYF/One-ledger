package com.one.ledger;

import android.app.Notification;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * 通知自动记账的原生监听服务。
 *
 * 只收微信（com.tencent.mm）与支付宝（com.eg.android.AlipayGphone）的通知，
 * 只读取标题 / 正文 / 时间 / key，存进本机 SharedPreferences 的 JSON 队列（上限 200 条），
 * 不联网、不上传，也不新增任何 uses-permission（通知使用权由用户在系统设置里授予）。
 *
 * 队列结构：[{id, pkg, title, text, postTime, key, receivedAt}, ...]
 * 前端调用 LedgerNotify.drain() 只读取不清空，JS 持久化到 localStorage 后再调用 ack(ids) 移除已处理项。
 */
public class LedgerNotificationListenerService extends NotificationListenerService {

  private static final String TAG = "OneLedgerNotify";
  public static final String PREFS = "one_notify";
  public static final String QUEUE_KEY = "ledger_notify_queue";
  public static final String ENABLED_KEY = "enabled";
  public static final int MAX_QUEUE = 200;

  private static final String WECHAT_PACKAGE = "com.tencent.mm";
  private static final String ALIPAY_PACKAGE = "com.eg.android.AlipayGphone";

  private static final Object QUEUE_LOCK = new Object();
  private final Handler mainHandler = new Handler(Looper.getMainLooper());

  public static SharedPreferences prefs(Context context) {
    return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
  }

  /** 用户是否在 App 内打开了「自动记账」开关（默认关） */
  public static boolean isEnabled(Context context) {
    return prefs(context).getBoolean(ENABLED_KEY, false);
  }

  public static void setEnabled(Context context, boolean enabled) {
    prefs(context).edit().putBoolean(ENABLED_KEY, enabled).commit();
  }

  @Override
  public void onNotificationPosted(StatusBarNotification sbn) {
    if (sbn == null || sbn.getNotification() == null) {
      return;
    }
    final String pkg = sbn.getPackageName();
    if (!WECHAT_PACKAGE.equals(pkg) && !ALIPAY_PACKAGE.equals(pkg)) {
      return;
    }
    if (!isEnabled(this)) {
      return;
    }
    try {
      Notification notification = sbn.getNotification();
      Bundle extras = notification.extras;
      if (extras == null) {
        return;
      }
      CharSequence titleCs = extras.getCharSequence(Notification.EXTRA_TITLE);
      CharSequence bigCs = extras.getCharSequence(Notification.EXTRA_BIG_TEXT);
      CharSequence textCs = extras.getCharSequence(Notification.EXTRA_TEXT);
      String title = titleCs == null ? "" : titleCs.toString();
      String text = bigCs != null && bigCs.length() > 0
        ? bigCs.toString()
        : (textCs == null ? "" : textCs.toString());
      if (title.isEmpty() && text.isEmpty()) {
        return;
      }
      long now = System.currentTimeMillis();
      long postTime = notification.when > 0 ? notification.when : now;
      String key = sbn.getKey() == null ? "" : sbn.getKey();

      JSONObject item = new JSONObject();
      item.put("id", "n" + now + "-" + Integer.toHexString(Math.abs(key.hashCode())));
      item.put("pkg", pkg);
      item.put("title", title);
      item.put("text", text);
      item.put("postTime", postTime);
      item.put("key", key);
      item.put("receivedAt", now);
      enqueue(this, item);
    } catch (Exception error) {
      android.util.Log.w(TAG, "onNotificationPosted skipped: " + error.getMessage());
    }
  }

  /** 入队：synchronized + commit()，超 200 丢最旧 */
  private static void enqueue(Context context, JSONObject item) {
    synchronized (QUEUE_LOCK) {
      SharedPreferences shared = prefs(context);
      JSONArray array;
      try {
        array = new JSONArray(shared.getString(QUEUE_KEY, "[]"));
      } catch (Exception error) {
        array = new JSONArray();
      }
      array.put(item);
      while (array.length() > MAX_QUEUE) {
        array.remove(0);
      }
      shared.edit().putString(QUEUE_KEY, array.toString()).commit();
    }
  }

  /**
   * 读取全部排队项（按 receivedAt 升序），不清空原生队列。
   * 前端先把它写入本机 localStorage 容器，持久化成功后再调用 ack(ids) 移除，
   * 这样即使写入 localStorage 失败或进程中途被杀，通知仍留在原生队列里不会丢。
   */
  public static List<JSONObject> peek(Context context) {
    synchronized (QUEUE_LOCK) {
      SharedPreferences shared = prefs(context);
      JSONArray array;
      try {
        array = new JSONArray(shared.getString(QUEUE_KEY, "[]"));
      } catch (Exception error) {
        array = new JSONArray();
      }
      List<JSONObject> items = new ArrayList<>();
      for (int i = 0; i < array.length(); i++) {
        JSONObject item = array.optJSONObject(i);
        if (item != null) {
          items.add(item);
        }
      }
      items.sort((a, b) -> Long.compare(a.optLong("receivedAt", 0L), b.optLong("receivedAt", 0L)));
      return items;
    }
  }

  /** 前端已把对应 id 的通知写入本地容器，从原生队列移除它们（只移除指定 id，不影响期间新入队的通知） */
  public static void ack(Context context, List<String> ids) {
    if (ids == null || ids.isEmpty()) {
      return;
    }
    synchronized (QUEUE_LOCK) {
      SharedPreferences shared = prefs(context);
      JSONArray array;
      try {
        array = new JSONArray(shared.getString(QUEUE_KEY, "[]"));
      } catch (Exception error) {
        return;
      }
      JSONArray kept = new JSONArray();
      for (int i = 0; i < array.length(); i++) {
        JSONObject item = array.optJSONObject(i);
        if (item == null) {
          continue;
        }
        if (!ids.contains(item.optString("id", ""))) {
          kept.put(item);
        }
      }
      shared.edit().putString(QUEUE_KEY, kept.toString()).commit();
    }
  }

  @Override
  public void onListenerDisconnected() {
    super.onListenerDisconnected();
    if (!isEnabled(this)) {
      return;
    }
    // 系统偶尔会踢掉监听服务：延迟几百毫秒，开关仍开着就主动申请重绑
    mainHandler.postDelayed(() -> {
      try {
        if (isEnabled(this)) {
          requestRebind(new ComponentName(this, LedgerNotificationListenerService.class));
        }
      } catch (Exception error) {
        android.util.Log.w(TAG, "requestRebind failed: " + error.getMessage());
      }
    }, 600);
  }
}
