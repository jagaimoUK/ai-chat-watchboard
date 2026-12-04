package io.github.jagaimouk.aichatwatchboard;

import android.net.Uri;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "LocalNavigation")
public class LocalNavigation extends Plugin {
    @Override
    public Boolean shouldOverrideLoad(Uri url) {
        // External chat pages belong in Browser.open(), outside the native bridge.
        return NavigationPolicy.blocks(url.getScheme(), url.getHost(), url.getPort(),
                url.getUserInfo(), url.toString());
    }
}
