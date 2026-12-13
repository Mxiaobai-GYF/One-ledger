package com.one.ledger;

import android.Manifest;
import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.content.res.AssetManager;
import android.os.Build;
import android.os.StatFs;
import android.util.Log;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.vosk.Model;
import org.vosk.Recognizer;
import org.vosk.android.RecognitionListener;
import org.vosk.android.SpeechService;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * 内置离线语音识别：Vosk（Kaldi）跑在手机上，不依赖 Google 语音服务，也不联网。
 *
 * 模型不再以「散装目录」打进 assets —— Android 的 AssetManager 在部分机型上对深层目录
 * 的 list/open 行为不一致，会出现「解压了但文件是空的」这种静默失败。现在打包成一个
 * vosk-model.zip，用 ZipInputStream 顺序解压，进度按已读字节算，解完还会校验关键文件，
 * 任何一个环节出错都会把原因原样抛到界面上。
 */
@CapacitorPlugin(
  name = "VoskSpeech",
  permissions = { @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO }) }
)
public class VoskSpeechPlugin extends Plugin implements RecognitionListener {

  private static final String TAG = "VoskSpeech";
  private static final String DEFAULT_MODEL = "vosk-model-small-cn-0.22";
  private static final String ASSET_ZIP = "vosk-model.zip";

  /** 解压后必须存在的文件，少一个就说明模型是坏的 */
  private static final String[] REQUIRED = new String[] {
    "am/final.mdl",
    "conf/mfcc.conf",
    "graph/phones/word_boundary.int"
  };

  public static boolean isDeviceSupported() {
    return DeviceSupport.supportsOfflineModel();
  }

  /** 把底层异常翻译成人话，界面上直接显示 */
  private static String explain(Throwable error) {
    return DeviceSupport.explain(error);
  }

  // 预热线程和插件共用的一份状态，界面直接查这个就知道进度和失败原因
  private static volatile boolean preparing = false;
  private static volatile boolean prepared = false;
  private static volatile int preparedPercent = 0;
  private static volatile String preparedError = "";
  private static volatile String preparedStage = "idle";
  private static volatile int preparedFiles = 0;

  private Model model;
  private Recognizer recognizer;
  private SpeechService speechService;
  private boolean loading = false;
  private String loadedName = "";

  /** 由 MainActivity.onCreate 拉起：开机就解压，用户点麦克风时基本已经好了 */
  public static void warmUp(Context context, String asset) {
    prepare(context);
  }

  private static synchronized void prepare(Context context) {
    if (prepared || preparing) {
      return;
    }
    File dir = new File(context.getFilesDir(), DEFAULT_MODEL);
    preparing = true;
    preparedPercent = 0;
    preparedError = "";
    preparedStage = "check";
    long started = System.currentTimeMillis();
    try {
      if (isComplete(dir)) {
        prepared = true;
        preparedPercent = 100;
        preparedFiles = countFiles(dir, 0);
        preparedStage = "ready";
        Log.i(TAG, "模型已在本地：" + dir.getAbsolutePath());
        return;
      }

      deleteTree(dir);
      if (!dir.mkdirs() && !dir.exists()) {
        throw new IOException("建不了模型目录：" + dir.getAbsolutePath());
      }

      AssetManager assets = context.getAssets();
      long total = assetSize(assets, ASSET_ZIP);
      long need = (total > 0 ? total : 48L * 1024 * 1024) + 12L * 1024 * 1024;
      long free = availableBytes(dir);
      if (free >= 0 && free < need) {
        throw new IOException(
          "手机存储不够了：解压语音模型还要约 " + (need / 1024 / 1024) + "MB，现在只剩 " + (free / 1024 / 1024) + "MB"
        );
      }

      preparedStage = "extract";
      Log.i(TAG, "开始解压 " + ASSET_ZIP + "（" + total + " 字节）到 " + dir.getAbsolutePath());

      int files = unzip(assets.open(ASSET_ZIP), dir, total);
      preparedFiles = files;

      preparedStage = "verify";
      String missing = firstMissing(dir);
      if (missing != null) {
        throw new IOException("解压后缺少 " + missing + "（共 " + files + " 个文件）");
      }

      File marker = new File(dir, ".done");
      if (!marker.createNewFile()) {
        throw new IOException("写不了完成标记：" + marker.getAbsolutePath());
      }

      prepared = true;
      preparedPercent = 100;
      preparedStage = "ready";
      Log.i(TAG, "模型解压完成，用时 " + (System.currentTimeMillis() - started) + "ms，文件 " + files);
    } catch (Throwable error) {
      preparedError = explain(error);
      preparedStage = "failed";
      preparedPercent = 0;
      Log.e(TAG, "模型解压失败", error);
    } finally {
      preparing = false;
    }
  }

  private static long availableBytes(File dir) {
    try {
      return new StatFs(dir.getAbsolutePath()).getAvailableBytes();
    } catch (Throwable ignored) {
      return -1;
    }
  }

  private static long assetSize(AssetManager assets, String name) {
    try (AssetFileDescriptor fd = assets.openFd(name)) {
      return fd.getLength();
    } catch (Throwable ignored) {
      return 0;
    }
  }

  private static int unzip(InputStream raw, File dir, long total) throws IOException {
    int files = 0;
    long read = 0;
    byte[] buffer = new byte[64 * 1024];
    try (ZipInputStream zip = new ZipInputStream(raw)) {
      ZipEntry entry;
      while ((entry = zip.getNextEntry()) != null) {
        // 压缩包里带了顶层目录就剥掉，避免解出 dir/dir/ 这种套娃
        String name = entry.getName();
        if (name.startsWith(DEFAULT_MODEL + "/")) {
          name = name.substring(DEFAULT_MODEL.length() + 1);
        }
        if (name.isEmpty()) {
          continue;
        }
        File target = new File(dir, name);
        if (!target.getCanonicalPath().startsWith(dir.getCanonicalPath())) {
          throw new IOException("压缩包里有非法路径：" + name);
        }
        if (entry.isDirectory()) {
          //noinspection ResultOfMethodCallIgnored
          target.mkdirs();
          continue;
        }
        File parent = target.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) {
          throw new IOException("建不了目录：" + parent.getAbsolutePath());
        }
        try (OutputStream out = new FileOutputStream(target)) {
          int len;
          while ((len = zip.read(buffer)) > 0) {
            out.write(buffer, 0, len);
            read += len;
            if (total > 0) {
              preparedPercent = (int) Math.min(99, read * 100 / total);
            }
          }
        }
        files++;
        if (total <= 0) {
          preparedPercent = Math.min(99, preparedPercent + 7);
        }
      }
    }
    return files;
  }

  private static boolean isComplete(File dir) {
    if (!dir.isDirectory()) {
      return false;
    }
    File marker = new File(dir, ".done");
    return marker.exists() && firstMissing(dir) == null;
  }

  private static String firstMissing(File dir) {
    for (String name : REQUIRED) {
      File file = new File(dir, name);
      if (!file.exists() || file.length() <= 0) {
        return name;
      }
    }
    return null;
  }

  private static void deleteTree(File file) {
    if (file == null || !file.exists()) {
      return;
    }
    File[] children = file.listFiles();
    if (children != null) {
      for (File child : children) {
        deleteTree(child);
      }
    }
    //noinspection ResultOfMethodCallIgnored
    file.delete();
  }

  private static int countFiles(File dir, int depth) {
    if (dir == null || !dir.exists() || depth > 8) {
      return 0;
    }
    File[] children = dir.listFiles();
    if (children == null) {
      return 0;
    }
    int total = 0;
    for (File child : children) {
      if (child.isDirectory()) {
        total += countFiles(child, depth + 1);
      } else {
        total++;
      }
    }
    return total;
  }

  @PluginMethod
  public void status(PluginCall call) {
    JSObject ret = new JSObject();
    File dir = new File(getContext().getFilesDir(), DEFAULT_MODEL);
    ret.put("ready", model != null || prepared);
    ret.put("preparing", preparing);
    ret.put("percent", preparedPercent);
    ret.put("error", preparedError);
    ret.put("stage", preparedStage);
    ret.put("model", model != null ? loadedName : DEFAULT_MODEL);
    ret.put("dir", dir.getAbsolutePath());
    ret.put("files", preparedFiles > 0 ? preparedFiles : countFiles(dir, 0));
    call.resolve(ret);
  }

  /** 把模型读进内存：并发调用安全，重复调用直接复用 */
  private synchronized Model ensureModel(Context context) throws IOException {
    if (model != null) {
      return model;
    }
    File dir = new File(context.getFilesDir(), DEFAULT_MODEL);
    try {
      model = new Model(dir.getAbsolutePath());
      loadedName = DEFAULT_MODEL;
      return model;
    } catch (IOException error) {
      throw error;
    } catch (Throwable error) {
      throw new IOException(explain(error), error);
    }
  }

  @PluginMethod
  public void load(PluginCall call) {
    if (model != null) {
      resolveReady(call);
      return;
    }
    if (loading) {
      JSObject ret = new JSObject();
      ret.put("ready", false);
      ret.put("loading", true);
      ret.put("percent", preparedPercent);
      ret.put("stage", preparedStage);
      ret.put("error", preparedError);
      call.resolve(ret);
      return;
    }

    final Context context = getContext();
    loading = true;
    new Thread(() -> {
      try {
        prepare(context);
        if (!prepared) {
          JSObject ret = new JSObject();
          ret.put("ready", false);
          ret.put("loading", false);
          ret.put("percent", preparedPercent);
          ret.put("stage", preparedStage);
          ret.put("error", preparedError.isEmpty() ? "模型没准备好" : preparedError);
          call.resolve(ret);
          return;
        }
        ensureModel(context);
        resolveReady(call);
      } catch (Throwable error) {
        preparedError = explain(error);
        preparedStage = "failed";
        Log.e(TAG, "加载模型失败", error);
        JSObject ret = new JSObject();
        ret.put("ready", false);
        ret.put("loading", false);
        ret.put("error", preparedError);
        ret.put("stage", preparedStage);
        call.resolve(ret);
      } finally {
        loading = false;
      }
    }).start();
  }

  @PluginMethod
  public void reset(PluginCall call) {
    closeModel();
    prepared = false;
    preparedPercent = 0;
    preparedError = "";
    preparedStage = "check";
    preparedFiles = 0;
    final Context context = getContext();
    File dir = new File(context.getFilesDir(), DEFAULT_MODEL);
    new Thread(() -> {
      deleteTree(dir);
      prepare(context);
      JSObject ret = new JSObject();
      ret.put("ready", prepared);
      ret.put("preparing", preparing);
      ret.put("percent", preparedPercent);
      ret.put("error", preparedError);
      ret.put("stage", preparedStage);
      call.resolve(ret);
    }).start();
  }

  @PluginMethod
  public void start(PluginCall call) {
    if (!isMicrophonePermissionGranted()) {
      requestPermissionForAlias("microphone", call, "micCallback");
      return;
    }
    startRecognition(call);
  }

  private boolean isMicrophonePermissionGranted() {
    return getPermissionState("microphone") == PermissionState.GRANTED;
  }

  @PermissionCallback
  private void micCallback(PluginCall call) {
    if (isMicrophonePermissionGranted()) {
      startRecognition(call);
    } else {
      call.reject("没有麦克风权限");
    }
  }

  private void startRecognition(PluginCall call) {
    if (model == null) {
      // 模型解压好但还没读进内存：先加载，加载完再开麦
      final Context context = getContext();
      new Thread(() -> {
        try {
          prepare(context);
          if (!prepared) {
            resolveStarted(call, preparedError.isEmpty() ? "模型还没准备好" : preparedError);
            return;
          }
          ensureModel(context);
        } catch (Throwable error) {
          preparedError = explain(error);
          preparedStage = "failed";
          Log.e(TAG, "开麦前加载模型失败", error);
          resolveStarted(call, preparedError);
          return;
        }
        beginListening(call);
      }).start();
      return;
    }
    beginListening(call);
  }

  private void resolveStarted(PluginCall call, String error) {
    JSObject ret = new JSObject();
    ret.put("started", false);
    ret.put("error", error);
    ret.put("stage", preparedStage);
    call.resolve(ret);
  }

  private synchronized void beginListening(PluginCall call) {
    try {
      stopService();
      recognizer = new Recognizer(model, 16000.0f);
      speechService = new SpeechService(recognizer, 16000.0f);
      speechService.startListening(this);
      JSObject ret = new JSObject();
      ret.put("started", true);
      call.resolve(ret);
    } catch (Throwable error) {
      Log.e(TAG, "启动识别失败", error);
      resolveStarted(call, explain(error));
    }
  }

  @PluginMethod
  public void stop(PluginCall call) {
    try {
      if (speechService != null) {
        speechService.stop();
      }
    } catch (Throwable ignored) {
    }
    call.resolve();
  }

  @PluginMethod
  public void cancel(PluginCall call) {
    stopService();
    call.resolve();
  }

  /**
   * 停掉识别。注意：SpeechService.shutdown() 内部会关掉它持有的 Recognizer，
   * 这里再 close 一次会让 Kaldi 二次释放，直接 SIGTRAP 闪退 —— 实测踩过。
   * 所以只把引用置空，不手动 close。
   */
  private synchronized void stopService() {
    SpeechService service = speechService;
    speechService = null;
    recognizer = null;
    if (service == null) {
      return;
    }
    try {
      service.stop();
    } catch (Throwable ignored) {
    }
    try {
      service.shutdown();
    } catch (Throwable ignored) {
    }
  }

  private void closeModel() {
    stopService();
    try {
      if (model != null) {
        model.close();
        model = null;
      }
    } catch (Throwable ignored) {
    }
  }

  private void resolveReady(PluginCall call) {
    JSObject ret = new JSObject();
    ret.put("ready", true);
    ret.put("preparing", preparing);
    ret.put("percent", 100);
    ret.put("error", "");
    ret.put("stage", "ready");
    ret.put("model", loadedName.isEmpty() ? DEFAULT_MODEL : loadedName);
    call.resolve(ret);
  }

  @Override
  protected void handleOnDestroy() {
    closeModel();
    super.handleOnDestroy();
  }

  /** Vosk 的回调在它自己的线程里，事件必须回到主线程再发给 JS */
  private void emit(String event, JSObject payload) {
    try {
      if (getBridge() != null) {
        getBridge().executeOnMainThread(() -> notifyListeners(event, payload));
        return;
      }
    } catch (Throwable ignored) {
    }
    notifyListeners(event, payload);
  }

  // ---- RecognitionListener ----

  @Override
  public void onPartialResult(String text) {
    String spoken = readField(text, "partial");
    if (spoken != null && !spoken.isEmpty()) {
      JSObject ret = new JSObject();
      ret.put("text", spoken);
      emit("partial", ret);
    }
  }

  @Override
  public void onResult(String text) {
    String spoken = readField(text, "text");
    if (spoken != null) {
      JSObject ret = new JSObject();
      ret.put("text", spoken);
      emit("result", ret);
    }
  }

  @Override
  public void onFinalResult(String text) {
    String spoken = readField(text, "text");
    if (spoken != null) {
      JSObject ret = new JSObject();
      ret.put("text", spoken);
      emit("final", ret);
    }
    stopService();
  }

  @Override
  public void onError(Exception error) {
    JSObject ret = new JSObject();
    ret.put("message", error == null ? "识别出错" : error.getMessage());
    emit("error", ret);
    stopService();
  }

  @Override
  public void onTimeout() {
    emit("timeout", new JSObject());
    stopService();
  }

  private static String readField(String json, String key) {
    if (json == null) {
      return null;
    }
    try {
      org.json.JSONObject object = new org.json.JSONObject(json);
      return object.optString(key, "");
    } catch (Throwable ignored) {
      return json;
    }
  }
}