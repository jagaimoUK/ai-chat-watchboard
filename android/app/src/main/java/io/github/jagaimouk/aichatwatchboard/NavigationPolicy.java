package io.github.jagaimouk.aichatwatchboard;

final class NavigationPolicy {
    private NavigationPolicy() {}

    static boolean blocks(String scheme, String host, int port, String userInfo, String address) {
        // blob: is allowed for the app's own locally exported JSON.
        if ("blob".equals(scheme)) return address == null || !address.startsWith("blob:https://localhost/");
        return !("https".equals(scheme) && "localhost".equals(host)
                && (port == -1 || port == 443) && userInfo == null);
    }
}
