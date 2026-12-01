package com.iamrajshah.kiranapos;

import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(KiranaNativeAuthPlugin.class);
        super.onCreate(savedInstanceState);
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                // Let Ionic dismiss overlays before its router handles navigation.
                getBridge().triggerJSEvent("backbutton", "document");
            }
        });
    }
}
