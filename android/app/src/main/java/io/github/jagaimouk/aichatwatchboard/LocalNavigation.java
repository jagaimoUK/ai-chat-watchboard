package io.github.jagaimouk.aichatwatchboard;

import android.net.Uri;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "LocalNavigation")
public class LocalNavigation extends Plugin {
    @Override
    public Boolean shouldOverrideLoad(Uri url) {
        // External chat pages belong in Browser.open(), outside the native bridge.
        // blob: is permitted only for the in-app download of locally exported JSON.
        if ("blob".equals(url.getScheme())) return !url.toString().startsWith("blob:https://localhost/");
        return !("https".equals(url.getScheme()) && "localhost".equals(url.getHost())
                && (url.getPort() == -1 || url.getPort() == 443) && url.getUserInfo() == null);
    }
}
