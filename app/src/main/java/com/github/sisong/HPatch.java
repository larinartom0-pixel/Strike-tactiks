package com.github.sisong;

/**
 * JNI wrapper for sisong/HDiffPatch native library (libhpatchz.so).
 * On builds where libhpatchz.so is not bundled (e.g., local builds without NDK),
 * isAvailable() safely returns false and the updater automatically falls back to
 * downloading the full APK.
 */
public final class HPatch {
    private static final boolean LIBRARY_LOADED;

    static {
        boolean loaded = false;
        try {
            System.loadLibrary("hpatchz");
            loaded = true;
        } catch (Throwable ignored) {
            loaded = false;
        }
        LIBRARY_LOADED = loaded;
    }

    private HPatch() {}

    public static boolean isAvailable() {
        return LIBRARY_LOADED;
    }

    /**
     * Native HDiffPatch entrypoint.
     *
     * @param oldFileName    Path to installed base APK.
     * @param diffFileName   Path to downloaded .hdiff patch file.
     * @param outNewFileName Path where the patched APK will be written.
     * @param cacheMemory    Memory cache size in bytes (e.g., 8 * 1024 * 1024).
     * @return 0 on success, non-zero error code otherwise.
     */
    public static native int patch(
        String oldFileName,
        String diffFileName,
        String outNewFileName,
        long cacheMemory
    );

    public static int safePatch(
        String oldFileName,
        String diffFileName,
        String outNewFileName,
        long cacheMemory
    ) {
        if (!LIBRARY_LOADED) return -1;
        try {
            return patch(oldFileName, diffFileName, outNewFileName, cacheMemory);
        } catch (Throwable ignored) {
            return -2;
        }
    }
}
