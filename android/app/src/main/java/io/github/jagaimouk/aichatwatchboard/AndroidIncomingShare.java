package io.github.jagaimouk.aichatwatchboard;

import android.content.Intent;
import android.os.BadParcelableException;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "AndroidIncomingShare")
public class AndroidIncomingShare extends Plugin {
    private static final int MAX_TEXT = 8192;
    private static final int MAX_SUBJECT = 240;
    // Only the most recent share is held, once, in this Activity's memory.
    private JSObject pending;

    @Override
    protected void handleOnNewIntent(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction()) ||
                !"text/plain".equals(intent.getType())) return;
        JSObject item = new JSObject();
        try {
            // Only text fields; no ClipData, streams, URI grants or attachments.
            CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
            if (text != null && text.length() <= MAX_TEXT) item.put("text", text.toString());
            String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
            if (subject != null && subject.length() <= MAX_SUBJECT) item.put("subject", subject);
        } catch (BadParcelableException | ClassCastException e) {
            // Invalid extra supplied by another app. Return no untrusted data.
            item = new JSObject();
        }
        synchronized (this) {
            pending = item;
        }
        notifyListeners("shareReceived", new JSObject());
    }

    @PluginMethod
    public synchronized void takePendingShare(PluginCall call) {
        JSObject data = pending != null ? pending : new JSObject();
        data.put("available", pending != null);
        pending = null;
        call.resolve(data);
    }
}
