package io.github.jagaimouk.aichatwatchboard;

import org.junit.Test;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

public class NavigationPolicyTest {
    @Test
    public void keepsTheBundledAppAndLocalExport() {
        assertFalse(NavigationPolicy.blocks("https", "localhost", -1, null, "https://localhost/"));
        assertFalse(NavigationPolicy.blocks("https", "localhost", 443, null, "https://localhost:443/"));
        assertFalse(NavigationPolicy.blocks("blob", null, -1, null, "blob:https://localhost/synthetic-export"));
    }

    @Test
    public void rejectsNonlocalPageAndExternalBlob() {
        assertTrue(NavigationPolicy.blocks("https", "example.com", -1, null, "https://example.com/"));
        assertTrue(NavigationPolicy.blocks("blob", null, -1, null, "blob:https://localhost.example/x"));
        assertTrue(NavigationPolicy.blocks("intent", null, -1, null, "intent://example.com/"));
        assertTrue(NavigationPolicy.blocks("javascript", null, -1, null, "javascript:void(0)"));
    }

    @Test
    public void rejectsDifferentLocalOrigins() {
        assertTrue(NavigationPolicy.blocks("https", "localhost", 444, null, "https://localhost:444/"));
        assertTrue(NavigationPolicy.blocks("http", "localhost", -1, null, "http://localhost/"));
        assertTrue(NavigationPolicy.blocks("https", "localhost", -1, "user", "https://user@localhost/"));
        assertTrue(NavigationPolicy.blocks(null, null, -1, null, "/"));
    }
}
