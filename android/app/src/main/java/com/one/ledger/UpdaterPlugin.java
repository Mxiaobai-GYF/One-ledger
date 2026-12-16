package com.one.ledger;

import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Log;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 应用内更新：只从 GitHub Release 下载正式 APK，先核对前端给出的 SHA-256，
 * 校验通过后才交给系统安装器。安装这一步始终需要用户在系统界面点确认。
 */
@CapacitorPlugin(name = "AppUpdater")
public class UpdaterPlugin extends Plugin {

  private static final String TAG = "OneLedgerUpdater";
  private static final String PREFS = "one_update";
  private static final long POLL_MS = 500;

  private final Handler mainHandler = new Handler(Looper.getMainLooper());
  private final ExecutorService io = Executors.newSingleThreadExecutor();
  private DownloadManager downloadManager;
  private long downloadId = -1;
  private boolean polling = false;
  private boolean busy = false;
  private int generation = 0;

  private final Runnable pollTask = new Runnable() {
    @Override
    public void run() {
      pollDownload();
    }
  };

  private SharedPreferences prefs() {
    return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
  }

  private DownloadManager manager() {
    if (downloadManager == null) {
      downloadManager = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
    }
    return downloadManager;
  }

  private void emit(String state, long bytes, long total, String message) {
    final JSObject payload = new JSObject();
    payload.put("state", state);
    payload.put("bytes", Math.max(0, bytes));
    payload.put("total", Math.max(0, total));
    payload.put("percent", total > 0 ? Math.min(100.0, bytes * 100.0 / total) : 0);
    if (message != null) payload.put("message", message);
    mainHandler.post(() -> {
      if (getBridge() != null) notifyListeners("updateProgress", payload);
    });
  }

  private boolean canInstallPackages() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      return getContext().getPackageManager().canRequestPackageInstalls();
    }
    return true;
  }

  private void openInstallPermissionSettings() {
    Intent intent = new Intent(
      Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
      Uri.parse("package:" + getContext().getPackageName())
    );
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    try {
      getContext().startActivity(intent);
    } catch (Exception error) {
      Log.w(TAG, "无法打开安装权限设置", error);
    }
  }

  private void clearDownloadState() {
    mainHandler.removeCallbacks(pollTask);
    polling = false;
    busy = false;
    downloadId = -1;
    prefs().edit().remove("download_id").remove("file_path").remove("ready_path").apply();
  }

  @PluginMethod
  public void downloadAndInstall(PluginCall call) {
    String url = call.getString("url", "");
    String sha = call.getString("sha256", "").toLowerCase(Locale.US);
    String fileName = call.getString("fileName", "");

    if (url == null || !url.startsWith("https://")) {
      call.reject("更新地址必须是 HTTPS");
      return;
    }
    Uri uri = Uri.parse(url);
    String host = uri.getHost();
    if (host == null || !(host.equals("github.com") || host.endsWith(".github.com"))) {
      call.reject("更新地址不在受信任的域名下");
      return;
    }
    if (sha == null || !sha.matches("[0-9a-f]{64}")) {
      call.reject("缺少有效的更新包校验值");
      return;
    }
    if (fileName == null || !fileName.matches("[A-Za-z0-9._-]+\\.apk")) {
      call.reject("更新包文件名不合法");
      return;
    }
    if (busy) {
      call.reject("已有更新正在下载或校验");
      return;
    }
    if (!canInstallPackages()) {
      emit("permission_required", 0, 0, "需要允许安装未知来源应用");
      openInstallPermissionSettings();
      JSObject result = new JSObject();
      result.put("started", false);
      result.put("permissionRequired", true);
      call.resolve(result);
      return;
    }

    File dir = getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
    if (dir == null) {
      call.reject("无法访问更新下载目录");
      return;
    }
    File target = new File(dir, fileName);
    if (target.exists() && !target.delete()) {
      call.reject("旧更新包暂时无法清理，请稍后再试");
      return;
    }

    long id;
    try {
      DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
      request.setTitle("正在下载 One记账更新包");
      request.setDescription("下载完成后会校验并打开系统安装器");
      request.setMimeType("application/vnd.android.package-archive");
      request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
      request.setAllowedOverMetered(true);
      request.setAllowedOverRoaming(false);
      request.setDestinationInExternalFilesDir(getContext(), Environment.DIRECTORY_DOWNLOADS, fileName);
      id = manager().enqueue(request);
    } catch (Exception error) {
      call.reject("无法开始下载：" + (error.getMessage() == null ? "未知错误" : error.getMessage()));
      return;
    }
    if (id < 0) {
      call.reject("下载任务创建失败");
      return;
    }

    generation++;
    downloadId = id;
    busy = true;
    prefs()
      .edit()
      .putLong("download_id", id)
      .putString("file_path", target.getAbsolutePath())
      .putString("sha256", sha)
      .remove("ready_path")
      .apply();

    if (!polling) {
      polling = true;
      mainHandler.postDelayed(pollTask, POLL_MS);
    }
    emit("downloading", 0, 0, "正在连接下载源…");

    JSObject result = new JSObject();
    result.put("started", true);
    result.put("downloadId", id);
    call.resolve(result);
  }

  private void pollDownload() {
    if (!busy || downloadId < 0) {
      polling = false;
      return;
    }
    long id = downloadId;
    DownloadManager.Query query = new DownloadManager.Query().setFilterById(id);
    Cursor cursor = null;
    try {
      cursor = manager().query(query);
      if (cursor != null && cursor.moveToFirst()) {
        int status = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
        long bytes = cursor.getLong(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
        long total = cursor.getLong(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
        if (status == DownloadManager.STATUS_SUCCESSFUL) {
          polling = false;
          startVerify();
          return;
        }
        if (status == DownloadManager.STATUS_FAILED) {
          int reason = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON));
          cleanupPartial();
          emit("error", bytes, total, "下载失败（" + reason + "），请检查网络后重试");
          return;
        }
        emit("downloading", bytes, total, null);
      }
    } catch (Exception error) {
      cleanupPartial();
      emit("error", 0, 0, "读取下载进度失败：" + (error.getMessage() == null ? "未知错误" : error.getMessage()));
      return;
    } finally {
      if (cursor != null) cursor.close();
    }
    if (polling && busy) mainHandler.postDelayed(pollTask, POLL_MS);
  }

  private void startVerify() {
    final int thisGeneration = generation;
    final String path = prefs().getString("file_path", "");
    final String expected = prefs().getString("sha256", "");
    emit("verifying", 0, 0, "下载完成，正在校验更新包…");
    io.execute(() -> {
      File file = new File(path);
      String actual = sha256(file);
      boolean ok = actual != null && actual.equalsIgnoreCase(expected);
      mainHandler.post(() -> {
        if (thisGeneration != generation) return;
        if (!ok) {
          if (file.exists()) file.delete();
          cleanupPartial();
          emit("error", 0, 0, "更新包校验失败，已删除下载文件");
          return;
        }
        prefs().edit().putString("ready_path", path).remove("download_id").apply();
        busy = false;
        downloadId = -1;
        emit("verified", 0, 0, "校验通过");
        tryInstall(false);
      });
    });
  }

  private void tryInstall(boolean reverify) {
    String path = prefs().getString("ready_path", "");
    File file = new File(path);
    if (path == null || path.isEmpty() || !file.exists()) {
      emit("error", 0, 0, "没有可安装的更新包");
      return;
    }
    if (!canInstallPackages()) {
      emit("permission_required", 0, 0, "请允许安装未知来源应用后继续");
      openInstallPermissionSettings();
      return;
    }
    if (reverify) {
      final int thisGeneration = generation;
      final String expected = prefs().getString("sha256", "");
      emit("verifying", 0, 0, "正在再次校验更新包…");
      io.execute(() -> {
        String actual = sha256(file);
        boolean ok = actual != null && actual.equalsIgnoreCase(expected);
        mainHandler.post(() -> {
          if (thisGeneration != generation) return;
          if (!ok) {
            emit("error", 0, 0, "更新包已损坏，请重新下载");
            return;
          }
          launchInstaller(file);
        });
      });
      return;
    }
    launchInstaller(file);
  }

  private void launchInstaller(File file) {
    try {
      Uri uri = FileProvider.getUriForFile(
        getContext(),
        getContext().getPackageName() + ".fileprovider",
        file
      );
      Intent intent = new Intent(Intent.ACTION_VIEW);
      intent.setDataAndType(uri, "application/vnd.android.package-archive");
      intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
      getContext().startActivity(intent);
      emit("installing", 0, 0, "已打开系统安装器，请按提示确认安装");
    } catch (Exception error) {
      Log.w(TAG, "无法打开安装器", error);
      emit("error", 0, 0, "无法打开系统安装器：" + (error.getMessage() == null ? "未知错误" : error.getMessage()));
    }
  }

  @PluginMethod
  public void installDownloaded(PluginCall call) {
    String path = prefs().getString("ready_path", "");
    File file = new File(path);
    if (path == null || path.isEmpty() || !file.exists()) {
      call.reject("没有已下载的更新包，请重新下载");
      return;
    }
    if (!canInstallPackages()) {
      emit("permission_required", 0, 0, "请允许安装未知来源应用后继续");
      openInstallPermissionSettings();
      JSObject result = new JSObject();
      result.put("started", false);
      result.put("permissionRequired", true);
      call.resolve(result);
      return;
    }
    JSObject result = new JSObject();
    result.put("started", true);
    call.resolve(result);
    tryInstall(true);
  }

  @PluginMethod
  public void cancelDownload(PluginCall call) {
    generation++;
    long id = downloadId >= 0 ? downloadId : prefs().getLong("download_id", -1);
    mainHandler.removeCallbacks(pollTask);
    polling = false;
    busy = false;
    downloadId = -1;
    if (id >= 0) {
      try {
        manager().remove(id);
      } catch (Exception error) {
        Log.w(TAG, "取消下载任务失败", error);
      }
    }
    String path = prefs().getString("file_path", "");
    if (path != null && !path.isEmpty()) {
      File file = new File(path);
      if (file.exists()) file.delete();
    }
    prefs().edit().remove("download_id").remove("file_path").remove("ready_path").apply();
    emit("cancelled", 0, 0, "已取消下载");
    JSObject result = new JSObject();
    result.put("cancelled", true);
    call.resolve(result);
  }

  private void cleanupPartial() {
    generation++;
    long id = downloadId >= 0 ? downloadId : prefs().getLong("download_id", -1);
    mainHandler.removeCallbacks(pollTask);
    polling = false;
    busy = false;
    downloadId = -1;
    if (id >= 0) {
      try {
        manager().remove(id);
      } catch (Exception error) {
        Log.w(TAG, "清理下载任务失败", error);
      }
    }
    String path = prefs().getString("file_path", "");
    if (path != null && !path.isEmpty()) {
      File file = new File(path);
      if (file.exists()) file.delete();
    }
    prefs().edit().remove("download_id").remove("file_path").remove("ready_path").apply();
  }

  private String sha256(File file) {
    if (file == null || !file.isFile()) return null;
    try (FileInputStream input = new FileInputStream(file)) {
      MessageDigest digest = MessageDigest.getInstance("SHA-256");
      byte[] buffer = new byte[64 * 1024];
      int read;
      while ((read = input.read(buffer)) > 0) {
        digest.update(buffer, 0, read);
      }
      StringBuilder builder = new StringBuilder();
      for (byte value : digest.digest()) {
        builder.append(String.format(Locale.US, "%02x", value & 0xff));
      }
      return builder.toString();
    } catch (Exception error) {
      Log.w(TAG, "计算更新包摘要失败", error);
      return null;
    }
  }

  @Override
  protected void handleOnDestroy() {
    mainHandler.removeCallbacks(pollTask);
    polling = false;
    super.handleOnDestroy();
  }
}
