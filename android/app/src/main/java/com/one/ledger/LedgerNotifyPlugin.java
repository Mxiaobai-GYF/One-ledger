package com.one.ledger;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * 通知自动记账的 JS 桥：
 *  - getStatus(): { granted, enabled }
 *  - setEnabled({ enabled })
 *  - openListenerSettings(): 跳系统「通知使用权」设置页
 *  - drain(): { items: [...] }，读取原生队列（不清空）
 *  - ack({ ids }): JS 持久化成功后，把这些 id 从原生队列移除
 */
@CapacitorPlugin(name = "LedgerNotify")
public class LedgerNotifyPlugin extends Plugin {

  /** 是否已在系统设置里授予本应用通知使用权 */
  private boolean isGranted() {
    Context context = getContext();
    String flat = Settings.Secure.getString(context.getContentResolver(), "enabled_notification_listeners");
    if (flat == null || flat.isEmpty()) {
      return false;
    }
    ComponentName target = new ComponentName(context, LedgerNotificationListenerService.class);
    String full = target.flattenToString();
    String shortName = target.flattenToShortString();
    for (String part : flat.split(":")) {
      if (part.equals(full) || part.equals(shortName)) {
        return true;
      }
      try {
        ComponentName component = ComponentName.unflattenFromString(part);
        if (component != null
          && component.getPackageName().equals(context.getPackageName())
          && component.getClassName().equals(LedgerNotificationListenerService.class.getName())) {
          return true;
        }
      } catch (Exception error) {
        // 忽略无法解析的条目
      }
    }
    return false;
  }

  private JSObject status() {
    JSObject result = new JSObject();
    result.put("granted", isGranted());
    result.put("enabled", LedgerNotificationListenerService.isEnabled(getContext()));
    return result;
  }

  @PluginMethod
  public void getStatus(PluginCall call) {
    call.resolve(status());
  }

  @PluginMethod
  public void setEnabled(PluginCall call) {
    Boolean enabled = call.getBoolean("enabled");
    LedgerNotificationListenerService.setEnabled(getContext(), Boolean.TRUE.equals(enabled));
    call.resolve(status());
  }

  @PluginMethod
  public void openListenerSettings(PluginCall call) {
    try {
      Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      getContext().startActivity(intent);
      call.resolve();
    } catch (Exception error) {
      call.reject("无法打开通知使用权设置：" + error.getMessage());
    }
  }

  @PluginMethod
  public void drain(PluginCall call) {
    List<JSONObject> items = LedgerNotificationListenerService.peek(getContext());
    JSONArray array = new JSONArray();
    for (JSONObject item : items) {
      array.put(item);
    }
    JSObject result = new JSObject();
    result.put("items", array);
    call.resolve(result);
  }

  @PluginMethod
  public void ack(PluginCall call) {
    JSONArray ids = call.getArray("ids");
    List<String> list = new ArrayList<>();
    if (ids != null) {
      for (int i = 0; i < ids.length(); i++) {
        String id = ids.optString(i, "");
        if (!id.isEmpty()) {
          list.add(id);
        }
      }
    }
    LedgerNotificationListenerService.ack(getContext(), list);
    call.resolve();
  }
}
