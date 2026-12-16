package com.one.ledger;

import android.content.Context;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/** 离线语音模型的路径、解压与校验工具，插件和下载服务共用。 */
public final class SherpaModels {
  public static final String STANDARD_ASSET = "OneLedger-1.2.0-standard-zh14m.zip";
  public static final String STANDARD_DIR = "standard-zh14m";
  public static final String HIGH_DIR = "precise-sensevoice";
  public static final String HIGH_ZIP = "precise-model.zip";
  public static final String HIGH_PART = "precise-model.zip.part";
  public static final long HIGH_SIZE = 160304482L;
  public static final long HIGH_INSTALL_SIZE = 239549735L;
  public static final long HIGH_SHA256_LEN = 64L;

  public static final String[] STANDARD_REQUIRED = new String[] {
    "encoder-epoch-99-avg-1.int8.onnx",
    "decoder-epoch-99-avg-1.int8.onnx",
    "joiner-epoch-99-avg-1.int8.onnx",
    "tokens.txt",
  };

  public static final String[] HIGH_REQUIRED = new String[] {
    "model.int8.onnx",
    "tokens.txt",
  };

  public interface Progress {
    void onPercent(int percent);
  }

  private SherpaModels() {}

  public static File standardDir(Context context) {
    return new File(context.getFilesDir(), STANDARD_DIR);
  }

  public static File highDir(Context context) {
    return new File(context.getFilesDir(), HIGH_DIR);
  }

  public static File modelsDir(Context context) {
    return new File(context.getFilesDir(), "models");
  }

  public static boolean isInstalled(File dir, String[] required) {
    if (dir == null || !dir.isDirectory() || !new File(dir, ".ready").isFile()) {
      return false;
    }
    for (String name : required) {
      File file = new File(dir, name);
      if (!file.isFile() || file.length() <= 0) {
        return false;
      }
    }
    return true;
  }

  public static boolean isStandardInstalled(Context context) {
    return isInstalled(standardDir(context), STANDARD_REQUIRED);
  }

  public static boolean isHighInstalled(Context context) {
    return isInstalled(highDir(context), HIGH_REQUIRED);
  }

  public static long treeSize(File file) {
    if (file == null || !file.exists()) {
      return 0;
    }
    if (file.isFile()) {
      return file.length();
    }
    File[] children = file.listFiles();
    if (children == null) {
      return 0;
    }
    long total = 0;
    for (File child : children) {
      total += treeSize(child);
    }
    return total;
  }

  public static void deleteTree(File file) {
    if (file == null || !file.exists()) {
      return;
    }
    if (file.isDirectory()) {
      File[] children = file.listFiles();
      if (children != null) {
        for (File child : children) {
          deleteTree(child);
        }
      }
    }
    // 删不了也不阻塞主流程，下次 isInstalled 会继续判定失败
    if (!file.delete()) {
      file.deleteOnExit();
    }
  }

  public static void clearModel(File dir) {
    deleteTree(dir);
  }

  /** 把 ZIP 解压到私有目录；成功后写 .ready 标记，失败时清掉半成品。 */
  public static void extract(
      InputStream input,
      long compressedTotal,
      File targetDir,
      String[] required,
      Progress progress
  ) throws IOException {
    File parent = targetDir.getParentFile();
    if (parent != null && !parent.exists() && !parent.mkdirs()) {
      throw new IOException("无法创建模型目录：" + parent.getAbsolutePath());
    }
    File temp = new File(targetDir.getAbsolutePath() + ".tmp");
    deleteTree(temp);
    if (!temp.mkdirs() && !temp.exists()) {
      throw new IOException("无法创建临时目录：" + temp.getAbsolutePath());
    }

    byte[] buffer = new byte[64 * 1024];
    long read = 0;
    int lastPercent = -1;
    String tempPath;
    try {
      tempPath = temp.getCanonicalPath();
    } catch (IOException error) {
      tempPath = temp.getAbsolutePath();
    }

    ZipInputStream zip = new ZipInputStream(new BufferedInputStream(input));
    try {
      ZipEntry entry;
      while ((entry = zip.getNextEntry()) != null) {
        String name = entry.getName();
        if (name == null || name.isEmpty()) {
          continue;
        }
        File target = new File(temp, name);
        String targetPath = target.getCanonicalPath();
        if (!targetPath.startsWith(tempPath + File.separator) && !targetPath.equals(tempPath)) {
          throw new IOException("模型压缩包目录异常");
        }
        if (entry.isDirectory()) {
          if (!target.exists() && !target.mkdirs()) {
            throw new IOException("无法创建模型子目录");
          }
          continue;
        }
        File targetParent = target.getParentFile();
        if (targetParent != null && !targetParent.exists() && !targetParent.mkdirs()) {
          throw new IOException("无法创建模型子目录");
        }
        OutputStream out = new BufferedOutputStream(new FileOutputStream(target));
        try {
          int count;
          while ((count = zip.read(buffer)) > 0) {
            out.write(buffer, 0, count);
            read += count;
            if (progress != null && compressedTotal > 0) {
              int percent = (int) Math.min(99L, read * 100L / compressedTotal);
              if (percent > lastPercent) {
                lastPercent = percent;
                progress.onPercent(percent);
              }
            }
          }
        } finally {
          out.close();
        }
        zip.closeEntry();
      }
    } finally {
      try {
        zip.close();
      } catch (IOException ignored) {
      }
    }

    for (String name : required) {
      File file = new File(temp, name);
      if (!file.isFile() || file.length() <= 0) {
        deleteTree(temp);
        throw new IOException("模型文件不完整，缺少 " + name);
      }
    }

    deleteTree(targetDir);
    if (!temp.renameTo(targetDir)) {
      deleteTree(temp);
      deleteTree(targetDir);
      throw new IOException("模型安装失败（无法移动到目标目录）");
    }
    File marker = new File(targetDir, ".ready");
    try {
      FileOutputStream out = new FileOutputStream(marker);
      try {
        out.write("ok".getBytes("UTF-8"));
      } finally {
        out.close();
      }
    } catch (IOException error) {
      deleteTree(targetDir);
      throw error;
    }
    if (progress != null) {
      progress.onPercent(100);
    }
  }

  public static void extractAsset(
      Context context,
      String assetName,
      File targetDir,
      String[] required,
      Progress progress
  ) throws IOException {
    long compressed = 0;
    try {
      android.content.res.AssetFileDescriptor fd = context.getAssets().openFd(assetName);
      try {
        compressed = fd.getLength();
      } finally {
        fd.close();
      }
    } catch (IOException ignored) {
      // 压缩包可能没存成未压缩条目，读不到长度时只用内容计数
    }
    InputStream input = null;
    try {
      input = context.getAssets().open(assetName);
      extract(input, compressed, targetDir, required, progress);
    } catch (IOException error) {
      throw new IOException("标准语音模型解压失败：" + error.getMessage(), error);
    } finally {
      if (input != null) {
        try {
          input.close();
        } catch (IOException ignored) {
        }
      }
    }
  }

  public static void extractFile(
      Context context,
      File zipFile,
      File targetDir,
      String[] required,
      Progress progress
  ) throws IOException {
    if (zipFile == null || !zipFile.isFile()) {
      throw new IOException("模型安装包不存在");
    }
    InputStream input = null;
    try {
      input = new FileInputStream(zipFile);
      extract(input, zipFile.length(), targetDir, required, progress);
    } finally {
      if (input != null) {
        try {
          input.close();
        } catch (IOException ignored) {
        }
      }
    }
  }
}
