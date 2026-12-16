package com.one.ledger;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.net.Uri;
import android.util.Log;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import com.k2fsa.sherpa.onnx.EndpointConfig;
import com.k2fsa.sherpa.onnx.FeatureConfig;
import com.k2fsa.sherpa.onnx.OfflineModelConfig;
import com.k2fsa.sherpa.onnx.OfflineRecognizer;
import com.k2fsa.sherpa.onnx.OfflineRecognizerConfig;
import com.k2fsa.sherpa.onnx.OfflineSenseVoiceModelConfig;
import com.k2fsa.sherpa.onnx.OfflineStream;
import com.k2fsa.sherpa.onnx.OnlineModelConfig;
import com.k2fsa.sherpa.onnx.OnlineRecognizer;
import com.k2fsa.sherpa.onnx.OnlineRecognizerConfig;
import com.k2fsa.sherpa.onnx.OnlineStream;
import com.k2fsa.sherpa.onnx.OnlineTransducerModelConfig;
import com.k2fsa.sherpa.onnx.SileroVadModelConfig;
import com.k2fsa.sherpa.onnx.SpeechSegment;
import com.k2fsa.sherpa.onnx.Vad;
import com.k2fsa.sherpa.onnx.VadModelConfig;

import org.json.JSONException;

import java.io.File;
import java.io.IOException;

/**
 * 本地离线语音识别：
 * - standard：APK 内置的中文流式 Zipformer，边说边出字。
 * - precise：按需下载的 SenseVoice 小模型，松手后整段识别并带标点。
 * 高精度模型放在应用私有目录，通过前台服务断点下载。
 */
@CapacitorPlugin(
  name = "SherpaSpeech",
  permissions = { @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO }) }
)
public class SherpaSpeechPlugin extends Plugin {

  private static final String TAG = "OneLedgerSherpa";
  private static final int SAMPLE_RATE = 16000;
  private static final int MAX_SECONDS = 60;
  private static final int READ_CHUNK = 1600; // 100ms
  private static final int VAD_WINDOW = 512; // Silero VAD 16k：32ms 一帧
  private static final Object STANDARD_LOCK = new Object();
  private static boolean standardLoading = false;
  private static int standardPercent = 0;
  private static String standardError = "";

  private final Object stateLock = new Object();
  private volatile boolean starting = false;
  private volatile boolean recording = false;
  private volatile boolean stopRequested = false;
  private volatile boolean cancelRequested = false;
  private volatile String activeMode = "";
  private volatile AudioRecord audioRecord;

  private static class AbortedException extends Exception {}

  private static boolean supported() {
    return DeviceSupport.supportsOfflineModel();
  }

  private JSObject statusObject() {
    boolean standardReady = SherpaModels.isStandardInstalled(getContext());
    boolean highReady = SherpaModels.isHighInstalled(getContext());
    JSObject result = new JSObject();
    result.put("supported", supported());
    result.put("ready", standardReady);
    result.put("standardReady", standardReady);
    result.put("standardLoading", standardLoading);
    result.put("standardPercent", standardPercent);
    result.put("standardError", standardReady ? "" : standardError);
    result.put("highReady", highReady);
    result.put("builtIn", "sherpa-onnx 中文流式 Zipformer");
    result.put("preciseModel", "sherpa-onnx SenseVoice Small");
    result.put("error", standardReady ? "" : standardError);
    return result;
  }

  private JSObject downloadStatusObject() {
    boolean installed = SherpaModels.isHighInstalled(getContext());
    boolean running = ModelDownloadService.isRunning();
    SharedPreferences prefs = ModelDownloadService.prefs(getContext());
    String state = prefs.getString("state", "idle");
    if (installed) {
      state = "ready";
    } else if (!running && ("downloading".equals(state) || "verifying".equals(state))) {
      // 进程曾被系统回收：已下载的部分仍保留，下次点下载会续传
      state = "paused";
    } else if ("ready".equals(state)) {
      state = installed ? "ready" : "idle";
    }

    JSObject result = new JSObject();
    result.put("supported", supported());
    result.put("state", state);
    result.put("percent", installed ? 100 : prefs.getInt("percent", 0));
    result.put("bytes", prefs.getLong("bytes", 0L));
    result.put("total", prefs.getLong("total", SherpaModels.HIGH_SIZE));
    result.put("installed", installed);
    result.put("modelReady", installed);
    result.put("installedBytes", installed ? SherpaModels.treeSize(SherpaModels.highDir(getContext())) : 0L);
    result.put("message", "paused".equals(state) ? "上次下载已暂停，点继续会接着下载" : prefs.getString("message", ""));
    result.put("source", prefs.getString("source", ""));
    return result;
  }

  private static String explain(Throwable error, String prefix) {
    if (error == null) {
      return prefix;
    }
    if (error instanceof UnsatisfiedLinkError || error instanceof NoClassDefFoundError) {
      return DeviceSupport.explain(error);
    }
    if (error instanceof OutOfMemoryError) {
      return "内存不够了，关掉几个后台应用再试";
    }
    String message = error.getMessage();
    if (message == null || message.trim().isEmpty()) {
      message = error.getClass().getSimpleName();
    }
    return prefix + "：" + message;
  }

  /* ---------------------------- 模型状态与加载 ---------------------------- */

  @PluginMethod
  public void status(PluginCall call) {
    call.resolve(statusObject());
  }

  @PluginMethod
  public void loadStandard(final PluginCall call) {
    if (!supported()) {
      JSObject result = statusObject();
      result.put("supported", false);
      result.put("standardReady", false);
      result.put("ready", false);
      result.put("error", "这台设备的架构不支持离线语音");
      call.resolve(result);
      return;
    }
    if (SherpaModels.isStandardInstalled(getContext())) {
      JSObject result = statusObject();
      result.put("standardReady", true);
      result.put("ready", true);
      result.put("error", "");
      call.resolve(result);
      return;
    }
    synchronized (STANDARD_LOCK) {
      if (standardLoading) {
        JSObject result = statusObject();
        result.put("standardLoading", true);
        result.put("standardReady", false);
        result.put("ready", false);
        call.resolve(result);
        return;
      }
      standardLoading = true;
      standardPercent = 0;
      standardError = "";
    }

    final Context context = getContext().getApplicationContext();
    new Thread(() -> {
      String failure = "";
      try {
        emitStandardProgress("extracting", 0);
        SherpaModels.extractAsset(
            context,
            SherpaModels.STANDARD_ASSET,
            SherpaModels.standardDir(context),
            SherpaModels.STANDARD_REQUIRED,
            percent -> {
              standardPercent = percent;
              emitStandardProgress("extracting", percent);
            }
        );
        if (!SherpaModels.isStandardInstalled(context)) {
          throw new IOException("标准模型文件不完整");
        }
        standardPercent = 100;
        emitStandardProgress("ready", 100);
      } catch (Throwable error) {
        failure = explain(error, "标准语音模型加载失败");
        Log.e(TAG, "标准模型准备失败", error);
        emitStandardError(failure);
      } finally {
        synchronized (STANDARD_LOCK) {
          standardLoading = false;
          standardError = failure;
          if (failure.isEmpty()) {
            standardPercent = 100;
          }
        }
      }
      JSObject result = statusObject();
      boolean ready = failure.isEmpty() && SherpaModels.isStandardInstalled(context);
      result.put("standardReady", ready);
      result.put("ready", ready);
      result.put("error", ready ? "" : failure);
      call.resolve(result);
    }, "one-ledger-standard-model").start();
  }

  private void emitStandardProgress(String state, int percent) {
    JSObject payload = new JSObject();
    payload.put("state", state);
    payload.put("percent", percent);
    payload.put("loading", true);
    notifyListeners("modelProgress", payload);
  }

  private void emitStandardError(String message) {
    JSObject payload = new JSObject();
    payload.put("state", "error");
    payload.put("percent", 0);
    payload.put("loading", false);
    payload.put("message", message);
    notifyListeners("modelProgress", payload);
  }

  /* ---------------------------- 高精度模型下载 ---------------------------- */

  @PluginMethod
  public void downloadStatus(PluginCall call) {
    call.resolve(downloadStatusObject());
  }

  private void sendDownloadEvent(JSObject payload) {
    notifyListeners("download", payload);
  }

  @PluginMethod
  public void downloadHigh(PluginCall call) {
    JSObject status = downloadStatusObject();
    if (!supported()) {
      status.put("state", "error");
      status.put("message", "这台设备的架构不支持离线语音");
      call.resolve(status);
      return;
    }
    if (SherpaModels.isHighInstalled(getContext())) {
      call.resolve(downloadStatusObject());
      return;
    }
    JSArray rawUrls = call.getArray("urls");
    if (rawUrls == null || rawUrls.length() == 0) {
      status.put("state", "error");
      status.put("message", "没有可用的模型下载源");
      call.resolve(status);
      return;
    }
    String[] urls = new String[rawUrls.length()];
    for (int i = 0; i < urls.length; i += 1) {
      try {
        urls[i] = rawUrls.getString(i);
      } catch (JSONException error) {
        urls[i] = "";
      }
    }
    String sha256 = call.getString("sha256", "");
    long sizeBytes = call.getData().optLong("sizeBytes", SherpaModels.HIGH_SIZE);
    Context context = getContext().getApplicationContext();
    Intent intent = new Intent(context, ModelDownloadService.class);
    intent.setAction(ModelDownloadService.ACTION_START);
    intent.putExtra(ModelDownloadService.EXTRA_URLS, urls);
    intent.putExtra(ModelDownloadService.EXTRA_SHA256, sha256);
    intent.putExtra(ModelDownloadService.EXTRA_SIZE, sizeBytes);
    try {
      if (!ModelDownloadService.isRunning()) {
        SharedPreferences prefs = ModelDownloadService.prefs(context);
        if (!"downloading".equals(prefs.getString("state", ""))) {
          prefs.edit()
              .putString("state", "downloading")
              .putInt("percent", 0)
              .putLong("bytes", 0L)
              .putLong("total", sizeBytes)
              .putString("message", "")
              .putString("source", "")
              .apply();
        }
        ContextCompat.startForegroundService(context, intent);
      }
    } catch (Throwable error) {
      status.put("state", "error");
      status.put("message", explain(error, "下载启动失败"));
      call.resolve(status);
      return;
    }
    JSObject result = downloadStatusObject();
    if ("paused".equals(result.optString("state", ""))) {
      result.put("state", "downloading");
    }
    sendDownloadEvent(result);
    call.resolve(result);
  }

  @PluginMethod
  public void cancelDownload(PluginCall call) {
    Context context = getContext().getApplicationContext();
    try {
      if (ModelDownloadService.isRunning()) {
        Intent cancel = new Intent(context, ModelDownloadService.class);
        cancel.setAction(ModelDownloadService.ACTION_CANCEL);
        context.stopService(cancel);
      }
    } catch (Throwable ignored) {
    }
    JSObject result = downloadStatusObject();
    call.resolve(result);
  }

  @PluginMethod
  public void deleteHigh(PluginCall call) {
    Context context = getContext().getApplicationContext();
    JSObject result = new JSObject();
    synchronized (stateLock) {
      try {
        if (recording || starting) {
          cancelRequested = true;
          stopRequested = true;
        }
        if (ModelDownloadService.isRunning()) {
          context.stopService(new Intent(context, ModelDownloadService.class));
        }
        SherpaModels.deleteTree(SherpaModels.modelsDir(context));
        SherpaModels.deleteTree(SherpaModels.highDir(context));
        SherpaModels.deleteTree(new File(context.getFilesDir(), SherpaModels.HIGH_DIR + ".tmp"));
        SharedPreferences.Editor editor = ModelDownloadService.prefs(context).edit();
        editor.clear();
        editor.apply();
        result.put("supported", supported());
        result.put("deleted", true);
        result.put("state", "idle");
        result.put("installed", false);
      } catch (Throwable error) {
        result.put("supported", supported());
        result.put("deleted", false);
        result.put("message", explain(error, "删除失败"));
      }
    }
    if (result.optBoolean("deleted", false)) {
      sendDownloadEvent(downloadStatusObject());
    }
    call.resolve(result);
  }

  /* ---------------------------- 录音与识别 ---------------------------- */

  @PluginMethod
  public void start(PluginCall call) {
    if (!supported()) {
      rejectStart(call, "这台设备的架构不支持离线语音");
      return;
    }
    String mode = call.getString("mode", "standard");
    if (!"standard".equals(mode) && !"precise".equals(mode)) {
      rejectStart(call, "未知的语音模式");
      return;
    }
    if (getPermissionState("microphone") != PermissionState.GRANTED) {
      requestPermissionForAlias("microphone", call, "microphonePermissionCallback");
      return;
    }
    launch(call, mode);
  }

  @PermissionCallback
  private void microphonePermissionCallback(PluginCall call) {
    if (getPermissionState("microphone") != PermissionState.GRANTED) {
      rejectStart(call, "需要麦克风权限才能语音记账");
      return;
    }
    launch(call, call.getString("mode", "standard"));
  }

  private void rejectStart(PluginCall call, String message) {
    JSObject result = new JSObject();
    result.put("started", false);
    result.put("error", message);
    call.resolve(result);
  }

  private void launch(final PluginCall call, final String mode) {
    synchronized (stateLock) {
      if (starting || recording) {
        rejectStart(call, "正在录音或识别，请稍候");
        return;
      }
      if ("standard".equals(mode) && !SherpaModels.isStandardInstalled(getContext())) {
        rejectStart(call, "标准语音模型还没有准备好");
        return;
      }
      if ("precise".equals(mode) && !SherpaModels.isHighInstalled(getContext())) {
        rejectStart(call, "高精度模型还没下载，请先去设置里下载");
        return;
      }
      starting = true;
      recording = false;
      stopRequested = false;
      cancelRequested = false;
      activeMode = mode;
    }
    Thread worker = new Thread(() -> capture(call, mode), "one-ledger-speech-" + mode);
    worker.start();
  }

  private OnlineRecognizer buildOnline() {
    File dir = SherpaModels.standardDir(getContext());
    OnlineTransducerModelConfig transducer = new OnlineTransducerModelConfig();
    transducer.setEncoder(new File(dir, "encoder-epoch-99-avg-1.int8.onnx").getAbsolutePath());
    transducer.setDecoder(new File(dir, "decoder-epoch-99-avg-1.int8.onnx").getAbsolutePath());
    transducer.setJoiner(new File(dir, "joiner-epoch-99-avg-1.int8.onnx").getAbsolutePath());

    OnlineModelConfig model = new OnlineModelConfig();
    model.setTransducer(transducer);
    model.setTokens(new File(dir, "tokens.txt").getAbsolutePath());
    model.setNumThreads(2);
    model.setProvider("cpu");
    model.setDebug(false);

    OnlineRecognizerConfig config = new OnlineRecognizerConfig();
    config.setFeatConfig(new FeatureConfig(SAMPLE_RATE, 80, 0f));
    config.setModelConfig(model);
    config.setDecodingMethod("greedy_search");
    config.setEnableEndpoint(true);
    config.setEndpointConfig(new EndpointConfig());
    config.setMaxActivePaths(4);
    // AssetManager 传 null：模型文件在应用私有目录，按绝对路径加载
    return new OnlineRecognizer(null, config);
  }

  private OfflineRecognizer buildOffline() {
    File dir = SherpaModels.highDir(getContext());
    OfflineSenseVoiceModelConfig senseVoice = new OfflineSenseVoiceModelConfig();
    senseVoice.setModel(new File(dir, "model.int8.onnx").getAbsolutePath());
    senseVoice.setLanguage("zh");
    senseVoice.setUseInverseTextNormalization(true);

    OfflineModelConfig model = new OfflineModelConfig();
    model.setSenseVoice(senseVoice);
    model.setTokens(new File(dir, "tokens.txt").getAbsolutePath());
    model.setNumThreads(2);
    model.setProvider("cpu");
    model.setDebug(false);

    OfflineRecognizerConfig config = new OfflineRecognizerConfig();
    config.setFeatConfig(new FeatureConfig(SAMPLE_RATE, 80, 0f));
    config.setModelConfig(model);
    config.setDecodingMethod("greedy_search");
    // AssetManager 传 null：模型文件在应用私有目录，按绝对路径加载
    return new OfflineRecognizer(null, config);
  }

  /** 高精度档录音结束后，用 Silero VAD 把停顿切开，避免长句被截断或停顿丢字。 */
  private Vad buildVad() {
    SileroVadModelConfig silero = new SileroVadModelConfig();
    silero.setModel("silero_vad.onnx");
    silero.setThreshold(0.5f);
    silero.setMinSilenceDuration(0.3f);
    silero.setMinSpeechDuration(0.25f);
    silero.setWindowSize(VAD_WINDOW);
    silero.setMaxSpeechDuration(20f);

    VadModelConfig config = new VadModelConfig();
    config.setSileroVadModelConfig(silero);
    config.setSampleRate(SAMPLE_RATE);
    config.setNumThreads(1);
    config.setProvider("cpu");
    config.setDebug(false);
    return new Vad(getContext().getAssets(), config);
  }

  private String recognizeSegment(OfflineRecognizer recognizer, float[] samples) {
    OfflineStream stream = recognizer.createStream();
    try {
      stream.acceptWaveform(samples, samples.length);
      recognizer.decode(stream);
      String text = recognizer.getResult(stream).getText();
      return text == null ? "" : text.trim();
    } finally {
      stream.release();
    }
  }

  @SuppressLint("MissingPermission")
  private void capture(PluginCall call, String mode) {
    OnlineRecognizer online = null;
    OfflineRecognizer offline = null;
    OnlineStream onlineStream = null;
    Vad vad = null;
    AudioRecord recorder = null;
    boolean callResolved = false;
    try {
      if ("precise".equals(mode)) {
        offline = buildOffline();
        vad = buildVad();
      } else {
        online = buildOnline();
      }
      if (cancelRequested) {
        throw new AbortedException();
      }
      if (stopRequested) {
        callResolved = true;
        rejectStart(call, "说话时间太短，再试一次");
        return;
      }

      int minBuffer = AudioRecord.getMinBufferSize(
          SAMPLE_RATE,
          AudioFormat.CHANNEL_IN_MONO,
          AudioFormat.ENCODING_PCM_16BIT
      );
      if (minBuffer <= 0) {
        throw new IOException("这台设备不支持 16kHz 单声道录音");
      }
      int bufferSize = Math.max(minBuffer, SAMPLE_RATE * 2 * 2);
      recorder = new AudioRecord(
          MediaRecorder.AudioSource.VOICE_RECOGNITION,
          SAMPLE_RATE,
          AudioFormat.CHANNEL_IN_MONO,
          AudioFormat.ENCODING_PCM_16BIT,
          bufferSize
      );
      if (recorder.getState() != AudioRecord.STATE_INITIALIZED) {
        throw new IOException("麦克风初始化失败，可能被其他应用占用了");
      }
      audioRecord = recorder;
      if (cancelRequested) {
        throw new AbortedException();
      }
      recorder.startRecording();
      if (recorder.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) {
        throw new IOException("麦克风没有开始录音");
      }
      if (online != null) {
        onlineStream = online.createStream("");
      }
      synchronized (stateLock) {
        recording = true;
      }
      JSObject started = new JSObject();
      started.put("started", true);
      started.put("mode", mode);
      call.resolve(started);
      callResolved = true;

      final int maxSamples = SAMPLE_RATE * MAX_SECONDS;
      final short[] shortBuffer = new short[READ_CHUNK];
      final float[] preciseSamples = offline != null ? new float[maxSamples] : null;
      int total = 0;
      String lastPartial = "";
      while (!stopRequested && !cancelRequested && total < maxSamples) {
        int read = recorder.read(shortBuffer, 0, READ_CHUNK);
        if (read < 0) {
          throw new IOException("录音读取失败（" + read + "）");
        }
        if (read == 0) {
          continue;
        }
        if (recorder.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) {
          break;
        }
        if (online != null) {
          float[] samples = new float[read];
          for (int i = 0; i < read; i += 1) {
            samples[i] = shortBuffer[i] / 32768.0f;
          }
          onlineStream.acceptWaveform(samples, SAMPLE_RATE);
          while (online.isReady(onlineStream)) {
            online.decode(onlineStream);
          }
          String text = online.getResult(onlineStream).getText();
          if (text == null) {
            text = "";
          }
          text = text.trim();
          if (!text.isEmpty() && !text.equals(lastPartial)) {
            lastPartial = text;
            JSObject partial = new JSObject();
            partial.put("text", text);
            notifyListeners("partial", partial);
          }
        } else {
          for (int i = 0; i < read && total + i < maxSamples; i += 1) {
            preciseSamples[total + i] = shortBuffer[i] / 32768.0f;
          }
        }
        total += read;
      }
      synchronized (stateLock) {
        recording = false;
      }
      if (cancelRequested) {
        throw new AbortedException();
      }

      if (online != null) {
        onlineStream.inputFinished();
        while (online.isReady(onlineStream)) {
          online.decode(onlineStream);
        }
        String text = online.getResult(onlineStream).getText();
        if (text == null) {
          text = "";
        }
        JSObject result = new JSObject();
        result.put("text", text.trim());
        notifyListeners("result", result);
      } else {
        JSObject recognizing = new JSObject();
        recognizing.put("stage", "recognizing");
        recognizing.put("recognizing", true);
        notifyListeners("status", recognizing);
        int sampleCount = Math.min(total, maxSamples);
        StringBuilder text = new StringBuilder();
        int segmentCount = 0;
        if (vad != null && sampleCount > 0) {
          // Silero VAD 按 32ms 一帧判断语音；停顿超过阈值才切开，语音中间不会丢字
          for (int offset = 0; offset < sampleCount; offset += VAD_WINDOW) {
            int size = Math.min(VAD_WINDOW, sampleCount - offset);
            float[] chunk = new float[size];
            System.arraycopy(preciseSamples, offset, chunk, 0, size);
            vad.acceptWaveform(chunk);
          }
          vad.flush();
          while (!vad.empty()) {
            SpeechSegment segment = vad.front();
            float[] samples = segment.getSamples();
            if (samples != null && samples.length > 0) {
              String part = recognizeSegment(offline, samples);
              if (!part.isEmpty()) {
                text.append(part);
              }
              segmentCount += 1;
            }
            vad.pop();
          }
        }
        if (segmentCount == 0 && sampleCount > 0) {
          // 极短语音或 VAD 没切出片段时退回整段识别，避免白说
          text.append(recognizeSegment(offline, java.util.Arrays.copyOf(preciseSamples, sampleCount)));
        }
        if (cancelRequested) {
          throw new AbortedException();
        }
        JSObject result = new JSObject();
        result.put("text", text.toString().trim());
        notifyListeners("result", result);
      }
    } catch (AbortedException error) {
      // 用户主动取消：不发结果，也不报错
    } catch (Throwable error) {
      Log.e(TAG, "语音识别失败", error);
      recording = false;
      if (!cancelRequested) {
        String message = explain(error, "离线语音识别失败");
        if (!callResolved) {
          callResolved = true;
          rejectStart(call, message);
        } else {
          JSObject payload = new JSObject();
          payload.put("message", message);
          notifyListeners("error", payload);
        }
      }
    } finally {
      recording = false;
      synchronized (stateLock) {
        starting = false;
        activeMode = "";
      }
      audioRecord = null;
      if (recorder != null) {
        try {
          if (recorder.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING) {
            recorder.stop();
          }
        } catch (Throwable ignored) {
        }
        try {
          recorder.release();
        } catch (Throwable ignored) {
        }
      }
      if (onlineStream != null) {
        try {
          onlineStream.release();
        } catch (Throwable ignored) {
        }
      }
      if (online != null) {
        try {
          online.release();
        } catch (Throwable ignored) {
        }
      }
      if (offline != null) {
        try {
          offline.release();
        } catch (Throwable ignored) {
        }
      }
      if (vad != null) {
        try {
          vad.release();
        } catch (Throwable ignored) {
        }
      }
    }
  }

  @PluginMethod
  public void stop(PluginCall call) {
    // 录音循环以 100ms 为单位读取，下一轮就会看到标记并做收尾，
    // 避免在另一个线程里并发调用 AudioRecord.stop() 导致 read 抛错。
    stopRequested = true;
    JSObject result = new JSObject();
    result.put("stopped", true);
    call.resolve(result);
  }

  @PluginMethod
  public void cancel(PluginCall call) {
    cancelRequested = true;
    stopRequested = true;
    JSObject result = new JSObject();
    result.put("cancelled", true);
    call.resolve(result);
  }

  /* ---------------------------- 其他 ---------------------------- */

  @PluginMethod
  public void openExternal(PluginCall call) {
    String url = call.getString("url", "");
    if (url == null || url.trim().isEmpty()) {
      call.reject("链接为空");
      return;
    }
    Uri uri = Uri.parse(url.trim());
    String scheme = uri.getScheme();
    if (scheme == null || (!"https".equalsIgnoreCase(scheme) && !"http".equalsIgnoreCase(scheme))) {
      call.reject("只支持打开网页链接");
      return;
    }
    try {
      Intent intent = new Intent(Intent.ACTION_VIEW, uri);
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      getContext().startActivity(intent);
      call.resolve(new JSObject().put("opened", true));
    } catch (Throwable error) {
      call.reject(explain(error, "没有可用的浏览器"));
    }
  }
}
