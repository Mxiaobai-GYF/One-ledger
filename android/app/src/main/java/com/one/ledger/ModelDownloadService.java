package com.one.ledger;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;

/**
 * 高精度模型下载前台服务：私有目录断点续传、多源切换、SHA-256 校验与解压安装。
 * 状态写入 SharedPreferences，插件通过轮询读取；进程被杀后保留 .part 文件，下次继续。
 */
public class ModelDownloadService extends Service {
  private static final String TAG = "OneLedgerModel";
  public static final String ACTION_START = "com.one.ledger.action.START_MODEL_DOWNLOAD";
  public static final String ACTION_CANCEL = "com.one.ledger.action.CANCEL_MODEL_DOWNLOAD";
  public static final String EXTRA_URLS = "urls";
  public static final String EXTRA_SHA256 = "sha256";
  public static final String EXTRA_SIZE = "size";
  public static final String PREFS = "sherpa_models";
  public static final String CHANNEL = "model_download";
  private static final int NOTIFICATION_ID = 4201;

  private static volatile boolean running = false;

  private volatile boolean cancelled = false;
  private volatile HttpURLConnection connection;
  private Thread worker;
  private long lastPublish = 0L;
  private String lastSource = "";
  private long lastTotal = SherpaModels.HIGH_SIZE;

  public static boolean isRunning() {
    return running;
  }

  public static SharedPreferences prefs(Context context) {
    return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
  }

  private static class CancelledException extends Exception {}

  @Override
  public void onCreate() {
    super.onCreate();
    ensureChannel();
  }

  @Override
  public IBinder onBind(Intent intent) {
    return null;
  }

  @Override
  public int onStartCommand(Intent intent, int flags, int startId) {
    if (intent == null || !ACTION_START.equals(intent.getAction())) {
      return START_NOT_STICKY;
    }
    if (running) {
      return START_NOT_STICKY;
    }
    running = true;
    cancelled = false;
    String[] urls = intent.getStringArrayExtra(EXTRA_URLS);
    String sha256 = intent.getStringExtra(EXTRA_SHA256);
    long size = intent.getLongExtra(EXTRA_SIZE, SherpaModels.HIGH_SIZE);
    startForegroundCompat("准备下载高精度模型…", 0, false);
    worker = new Thread(() -> runDownload(urls, sha256, size), "one-ledger-model-download");
    worker.start();
    return START_NOT_STICKY;
  }

  @Override
  public void onDestroy() {
    cancelled = true;
    HttpURLConnection active = connection;
    if (active != null) {
      try {
        active.disconnect();
      } catch (Throwable ignored) {
      }
    }
    if (worker != null) {
      worker.interrupt();
    }
    running = false;
    super.onDestroy();
  }

  private void ensureChannel() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
      return;
    }
    NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
    if (manager == null || manager.getNotificationChannel(CHANNEL) != null) {
      return;
    }
    NotificationChannel channel = new NotificationChannel(
        CHANNEL,
        "语音模型下载",
        NotificationManager.IMPORTANCE_LOW
    );
    channel.setDescription("高精度语音模型的下载与安装进度");
    channel.setShowBadge(false);
    channel.setSound(null, null);
    manager.createNotificationChannel(channel);
  }

  private Notification buildNotification(String text, int percent, boolean indeterminate) {
    Intent open = new Intent(this, MainActivity.class);
    open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT;
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      pendingFlags |= PendingIntent.FLAG_IMMUTABLE;
    }
    PendingIntent content = PendingIntent.getActivity(this, 0, open, pendingFlags);
    return new NotificationCompat.Builder(this, CHANNEL)
        .setSmallIcon(R.mipmap.ic_launcher)
        .setContentTitle("One记账 · 高精度语音模型")
        .setContentText(text)
        .setContentIntent(content)
        .setOnlyAlertOnce(true)
        .setOngoing(true)
        .setPriority(NotificationCompat.PRIORITY_LOW)
        .setCategory(NotificationCompat.CATEGORY_PROGRESS)
        .setProgress(100, Math.max(0, Math.min(100, percent)), indeterminate)
        .build();
  }

  private void startForegroundCompat(String text, int percent, boolean indeterminate) {
    Notification notification = buildNotification(text, percent, indeterminate);
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        ServiceCompat.startForeground(
            this,
            NOTIFICATION_ID,
            notification,
            ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
        );
      } else {
        startForeground(NOTIFICATION_ID, notification);
      }
    } catch (Throwable error) {
      Log.w(TAG, "无法启动前台通知，继续在后台下载", error);
    }
  }

  private void updateNotification(String text, int percent, boolean indeterminate) {
    try {
      NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
      if (manager != null) {
        manager.notify(NOTIFICATION_ID, buildNotification(text, percent, indeterminate));
      }
    } catch (Throwable ignored) {
    }
  }

  private void persist(String state, int percent, long bytes, long total, String message, String source) {
    prefs(this).edit()
        .putString("state", state)
        .putInt("percent", percent)
        .putLong("bytes", bytes)
        .putLong("total", total)
        .putString("message", message == null ? "" : message)
        .putString("source", source == null ? "" : source)
        .apply();
  }

  private void state(String state, int percent, long bytes, long total, String message, String source) {
    lastPublish = System.currentTimeMillis();
    lastTotal = total > 0 ? total : SherpaModels.HIGH_SIZE;
    lastSource = source == null ? "" : source;
    persist(state, percent, bytes, total, message, source);
    String text;
    if ("downloading".equals(state)) {
      text = "下载中 " + percent + "% · " + bytes / 1024 / 1024 + " / " + total / 1024 / 1024 + " MB";
    } else if ("verifying".equals(state)) {
      text = message == null || message.isEmpty() ? "下载完成，正在校验…" : message;
    } else if ("ready".equals(state)) {
      text = "模型已安装，可以离线使用";
    } else if ("error".equals(state)) {
      text = message == null || message.isEmpty() ? "下载失败" : message;
    } else if ("cancelled".equals(state)) {
      text = "下载已取消，已下载的部分会保留";
    } else {
      text = "准备下载…";
    }
    updateNotification(text, percent, "verifying".equals(state) && percent >= 100);
  }

  private static String mb(long bytes) {
    return String.format(java.util.Locale.ROOT, "%.1f", bytes / 1048576.0);
  }

  private void progress(String source, long bytes, long total) {
    long now = System.currentTimeMillis();
    int percent = total > 0 ? (int) Math.min(100L, bytes * 100L / total) : 0;
    if (now - lastPublish < 450L && bytes < total) {
      return;
    }
    lastPublish = now;
    lastSource = source;
    lastTotal = total;
    persist("downloading", percent, bytes, total, "", source);
    updateNotification(
        "下载中 " + percent + "% · " + mb(bytes) + " / " + mb(total) + " MB",
        percent,
        false
    );
  }

  private void checkCancelled() throws CancelledException {
    if (cancelled || Thread.currentThread().isInterrupted()) {
      throw new CancelledException();
    }
  }

  private void runDownload(String[] urls, String expectedSha, long expectedSize) {
    File part = new File(SherpaModels.modelsDir(this), SherpaModels.HIGH_PART);
    File highDir = SherpaModels.highDir(this);
    String source = "";
    long expected = expectedSize > 0 ? expectedSize : SherpaModels.HIGH_SIZE;
    try {
      checkCancelled();
      if (SherpaModels.isHighInstalled(this)) {
        state("ready", 100, expected, expected, "", lastSource);
        return;
      }
      File models = part.getParentFile();
      if (models != null && !models.exists() && !models.mkdirs()) {
        throw new IOException("无法创建模型目录");
      }
      if (part.length() > expected) {
        if (!part.delete()) {
          throw new IOException("无法清理旧的下载文件");
        }
      }
      long remaining = Math.max(0L, expected - part.length());
      long need = remaining + SherpaModels.HIGH_INSTALL_SIZE + 48L * 1024 * 1024;
      long free = getFilesDir().getUsableSpace();
      if (free > 0 && free < need) {
        throw new IOException(
            "手机存储空间不够：还需约 " + mb(need) + " MB，当前可用 " + mb(free) + " MB"
        );
      }

      boolean complete = part.length() >= expected;
      IOException lastError = null;
      if (!complete) {
        if (urls == null || urls.length == 0) {
          throw new IOException("没有可用的模型下载源");
        }
        for (String url : urls) {
          checkCancelled();
          if (url == null || url.trim().isEmpty()) {
            continue;
          }
          for (int attempt = 0; attempt < 2 && !complete; attempt += 1) {
            checkCancelled();
            source = url.trim();
            try {
              downloadFrom(source, part, expected);
              complete = part.length() >= expected;
              if (complete) {
                break;
              }
            } catch (CancelledException error) {
              throw error;
            } catch (IOException error) {
              lastError = error;
              Log.w(TAG, "下载源失败：" + source + " / " + error.getMessage());
              checkCancelled();
            }
          }
          if (complete) {
            break;
          }
        }
      }
      if (!complete) {
        throw new IOException(
            lastError == null
                ? "模型下载未完成，请检查网络后重试"
                : "模型下载失败：" + lastError.getMessage()
        );
      }
      checkCancelled();

      state("verifying", 100, part.length(), expected, "下载完成，正在核对 SHA-256…", source);
      String digest = sha256(part);
      if (expectedSha != null && !expectedSha.trim().isEmpty()
          && !digest.equalsIgnoreCase(expectedSha.trim())) {
        if (!part.delete()) {
          Log.w(TAG, "校验失败后无法删除临时文件");
        }
        state("error", 0, 0, expected, "模型文件校验失败，已删除，请重新下载", source);
        return;
      }
      checkCancelled();

      state("verifying", 100, part.length(), expected, "下载完成，正在解压安装…", source);
      if (SherpaModels.isHighInstalled(this)) {
        part.delete();
        state("ready", 100, expected, expected, "", source);
        return;
      }
      SherpaModels.extractFile(this, part, highDir, SherpaModels.HIGH_REQUIRED, percent -> {
        // 解压阶段保持 verifying 状态；进度写回方便下次打开查看
        prefs(this).edit()
            .putString("state", "verifying")
            .putInt("percent", 100)
            .putString("message", "正在解压安装… " + percent + "%")
            .apply();
      });
      if (!part.delete()) {
        Log.w(TAG, "安装完成后无法删除临时文件");
      }
      state("ready", 100, expected, expected, "", source);
    } catch (CancelledException error) {
      long bytes = part.length();
      int percent = expected > 0 ? (int) Math.min(100L, bytes * 100L / expected) : 0;
      prefs(this).edit()
          .putString("state", "cancelled")
          .putInt("percent", percent)
          .putLong("bytes", bytes)
          .putLong("total", expected)
          .putString("message", "")
          .putString("source", lastSource.isEmpty() ? source : lastSource)
          .apply();
    } catch (Throwable error) {
      if (cancelled) {
        long bytes = part.length();
        int percent = expected > 0 ? (int) Math.min(100L, bytes * 100L / expected) : 0;
        prefs(this).edit()
            .putString("state", "cancelled")
            .putInt("percent", percent)
            .putLong("bytes", bytes)
            .putLong("total", expected)
            .putString("message", "")
            .apply();
      } else {
        String message = error.getMessage();
        if (message == null || message.isEmpty()) {
          message = "模型下载失败（" + error.getClass().getSimpleName() + "）";
        }
        state("error", 0, part.length(), expected, message, source);
      }
    } finally {
      running = false;
      try {
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
      } catch (Throwable ignored) {
      }
      stopSelf();
    }
  }

  private void downloadFrom(String url, File part, long expected) throws IOException, CancelledException {
    long existing = part.length();
    HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
    connection = conn;
    try {
      conn.setInstanceFollowRedirects(true);
      conn.setConnectTimeout(20000);
      conn.setReadTimeout(30000);
      conn.setRequestProperty("User-Agent", "OneLedger-Android/1.2.0");
      conn.setRequestProperty("Accept-Encoding", "identity");
      if (existing > 0) {
        conn.setRequestProperty("Range", "bytes=" + existing + "-");
      }
      int code = conn.getResponseCode();
      checkCancelled();
      if (code == HttpURLConnection.HTTP_OK) {
        // 该源不支持断点续传：只能从头下
        if (part.exists() && !part.delete()) {
          throw new IOException("无法重写下载文件");
        }
        existing = 0;
      } else if (code == HttpURLConnection.HTTP_PARTIAL) {
        // 服务器接受 Range；从文件尾续写
      } else if (code == 416) {
        if (part.length() >= expected) {
          return;
        }
        if (!part.delete()) {
          throw new IOException("无法清理失效的下载进度");
        }
        throw new IOException("下载进度已失效，重试中");
      } else {
        throw new IOException("服务器返回 HTTP " + code);
      }

      long total = expected;
      if (total <= 0) {
        long length = conn.getContentLengthLong();
        total = code == HttpURLConnection.HTTP_PARTIAL ? existing + length : length;
        if (total <= 0) {
          total = SherpaModels.HIGH_SIZE;
        }
      }
      lastTotal = total;
      lastSource = url;

      InputStream input = conn.getInputStream();
      OutputStream output = new FileOutputStream(part, existing > 0 && code == HttpURLConnection.HTTP_PARTIAL);
      try {
        byte[] buffer = new byte[64 * 1024];
        long written = existing;
        int count;
        while ((count = input.read(buffer)) > 0) {
          checkCancelled();
          output.write(buffer, 0, count);
          written += count;
          if (written > total) {
            written = total;
          }
          progress(url, written, total);
        }
        output.flush();
      } finally {
        try {
          output.close();
        } catch (IOException ignored) {
        }
        try {
          input.close();
        } catch (IOException ignored) {
        }
      }
      checkCancelled();
      if (part.length() < expected) {
        throw new IOException("连接提前结束，已下载 " + mb(part.length()) + " MB");
      }
    } finally {
      connection = null;
      try {
        conn.disconnect();
      } catch (Throwable ignored) {
      }
    }
  }

  private static String sha256(File file) throws IOException {
    MessageDigest digest;
    try {
      digest = MessageDigest.getInstance("SHA-256");
    } catch (Exception error) {
      throw new IOException("系统不支持 SHA-256");
    }
    InputStream input = new java.io.FileInputStream(file);
    try {
      byte[] buffer = new byte[64 * 1024];
      int count;
      while ((count = input.read(buffer)) > 0) {
        digest.update(buffer, 0, count);
      }
    } finally {
      input.close();
    }
    byte[] bytes = digest.digest();
    StringBuilder text = new StringBuilder(bytes.length * 2);
    for (byte value : bytes) {
      text.append(String.format(java.util.Locale.ROOT, "%02x", value & 0xff));
    }
    return text.toString();
  }
}
