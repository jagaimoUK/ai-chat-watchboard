package io.github.jagaimouk.aichatwatchboard;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle state) {
        registerPlugin(LocalNavigation.class);
        super.onCreate(state);
    }
}
