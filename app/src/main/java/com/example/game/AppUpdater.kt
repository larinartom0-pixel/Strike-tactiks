package com.example.game

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import com.github.sisong.HPatch
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.security.MessageDigest
import java.util.Locale
import java.util.concurrent.TimeUnit
import kotlin.coroutines.coroutineContext

enum class UpdateTransferPhase {
    DOWNLOADING_DELTA,
    VERIFYING_DELTA,
    PATCHING,
    FALLBACK_FULL,
    DOWNLOADING_FULL,
    VERIFYING_FULL
}

data class DeltaPatchInfo(
    val fromVersion: String,
    val fromSha256: String,
    val patchName: String,
    val patchUrl: String,
    val patchSizeBytes: Long,
    val patchSha256: String,
    val targetSha256: String
)

data class UpdateInfo(
    val tagName: String,
    val versionName: String,
    val releaseNotes: String,
    val apkName: String,
    val apkUrl: String,
    val apkSizeBytes: Long,
    val htmlUrl: String,
    val targetSha256: String? = null,
    val deltaPatch: DeltaPatchInfo? = null
)

sealed class UpdateState {
    data object Idle : UpdateState()
    data object Checking : UpdateState()
    data class Available(val info: UpdateInfo) : UpdateState()
    data class Downloading(
        val info: UpdateInfo,
        val phase: UpdateTransferPhase,
        val progress: Float,
        val downloadedBytes: Long,
        val totalBytes: Long
    ) : UpdateState()
    data class NeedsPermission(val info: UpdateInfo, val apkFile: File) : UpdateState()
    data class ReadyToInstall(val info: UpdateInfo, val apkFile: File) : UpdateState()
    data class UpToDate(val versionName: String) : UpdateState()
    data class Error(val message: String, val info: UpdateInfo? = null) : UpdateState()
}

object AppUpdater {
    const val GITHUB_OWNER = "larinartom0-pixel"
    const val GITHUB_REPO = "Strike-tactics"
    private const val LATEST_RELEASE_URL =
        "https://api.github.com/repos/$GITHUB_OWNER/$GITHUB_REPO/releases/latest"
    private const val DELTA_MANIFEST_NAME = "update-delta.json"
    private const val UPDATES_DIR = "updates"
    private const val APK_FILE_NAME = "strike-tactics-update.apk"
    private const val TEMP_APK_NAME = "strike-tactics-update.apk.part"
    private const val TEMP_PATCH_NAME = "strike-tactics-patch.hdiff.part"
    private const val PATCH_OUTPUT_NAME = "strike-tactics-patched.apk.part"
    private const val PATCH_CACHE_BYTES = 8L * 1024L * 1024L
    private const val MAX_DELTA_RATIO = 0.90

    private val apiClient = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .followRedirects(true)
        .followSslRedirects(true)
        .build()

    private val downloadClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .followRedirects(true)
        .followSslRedirects(true)
        .build()

    suspend fun checkForUpdate(
        currentVersionName: String,
        context: Context? = null
    ): UpdateInfo? = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url(LATEST_RELEASE_URL)
            .header("Accept", "application/vnd.github+json")
            .header("User-Agent", "StrikeTacticsAndroid/$currentVersionName")
            .build()

        apiClient.newCall(request).execute().use { response ->
            if (!response.isSuccessful) {
                throw IOException("GitHub HTTP ${response.code}")
            }
            val body = response.body?.string()
                ?: throw IOException("Empty GitHub response")
            val json = JSONObject(body)
            val tagName = json.optString("tag_name").trim()
            if (tagName.isEmpty()) return@withContext null

            val remoteVersion = normalizeVersion(tagName)
            if (compareVersions(remoteVersion, currentVersionName) <= 0) {
                return@withContext null
            }

            val assets = json.optJSONArray("assets") ?: return@withContext null
            var bestName: String? = null
            var bestUrl: String? = null
            var bestSize = 0L
            var deltaManifestUrl: String? = null

            for (i in 0 until assets.length()) {
                val asset = assets.optJSONObject(i) ?: continue
                val name = asset.optString("name").trim()
                val url = asset.optString("browser_download_url").trim()
                if (!isTrustedDownloadUrl(url)) continue

                if (name.equals(DELTA_MANIFEST_NAME, ignoreCase = true)) {
                    deltaManifestUrl = url
                    continue
                }
                if (!name.endsWith(".apk", ignoreCase = true)) continue
                val size = asset.optLong("size", 0L)
                val isPreferred = name.contains("StrikeTactics", ignoreCase = true)
                if (bestUrl == null || isPreferred) {
                    bestName = name
                    bestUrl = url
                    bestSize = size
                }
            }

            if (bestUrl == null || bestName == null) return@withContext null

            var targetSha256: String? = null
            var matchedDelta: DeltaPatchInfo? = null
            if (deltaManifestUrl != null) {
                val manifest = runCatching { fetchDeltaManifest(deltaManifestUrl) }.getOrNull()
                if (manifest != null) {
                    targetSha256 = manifest.optString("targetSha256").trim().lowercase(Locale.US)
                        .takeIf { isValidSha256(it) }
                    if (context != null && HPatch.isAvailable() && targetSha256 != null) {
                        val baseApk = File(context.applicationInfo.sourceDir)
                        if (baseApk.isFile && baseApk.canRead()) {
                            val installedSha = runCatching { computeSha256(baseApk) }.getOrNull()
                            if (installedSha != null) {
                                matchedDelta = findMatchingDelta(
                                    manifest = manifest,
                                    installedSha256 = installedSha,
                                    targetSha256 = targetSha256,
                                    fullApkSize = bestSize
                                )
                            }
                        }
                    }
                }
            }

            UpdateInfo(
                tagName = tagName,
                versionName = remoteVersion,
                releaseNotes = json.optString("body").trim().take(600),
                apkName = bestName,
                apkUrl = bestUrl,
                apkSizeBytes = bestSize,
                htmlUrl = json.optString("html_url").trim(),
                targetSha256 = targetSha256,
                deltaPatch = matchedDelta
            )
        }
    }

    /**
     * Downloads and prepares the updated APK.
     * Uses HDiffPatch delta patching when a SHA-256-matched patch is available and libhpatchz.so
     * is bundled. Automatically falls back to downloading the full APK if the patch is missing,
     * corrupt, fails to apply, or yields a SHA-256 mismatch.
     */
    suspend fun downloadAndPrepareApk(
        context: Context,
        info: UpdateInfo,
        onPhaseChanged: (UpdateTransferPhase) -> Unit = {},
        onProgress: (Float, Long, Long) -> Unit = { _, _, _ -> },
        onLog: ((String, String) -> Unit)? = null
    ): File = withContext(Dispatchers.IO) {
        val updatesDir = File(context.cacheDir, UPDATES_DIR).apply {
            if (!exists()) mkdirs()
        }
        val finalApk = File(updatesDir, APK_FILE_NAME)
        if (finalApk.exists()) finalApk.delete()

        val delta = info.deltaPatch
        if (delta != null && HPatch.isAvailable()) {
            val deltaResult = runCatching {
                applyDeltaUpdate(
                    context = context,
                    updatesDir = updatesDir,
                    delta = delta,
                    finalApk = finalApk,
                    onPhaseChanged = onPhaseChanged,
                    onProgress = onProgress,
                    onLog = onLog
                )
            }
            if (deltaResult.isSuccess) {
                return@withContext deltaResult.getOrThrow()
            }
            val reason = deltaResult.exceptionOrNull()?.message ?: "unknown error"
            onLog?.invoke("WARN", "Delta update failed ($reason) — falling back to full APK")
            cleanupTempFiles(updatesDir)
            onPhaseChanged(UpdateTransferPhase.FALLBACK_FULL)
            onProgress(0f, 0L, info.apkSizeBytes)
        } else if (delta != null && !HPatch.isAvailable()) {
            onLog?.invoke("INFO", "libhpatchz.so unavailable in this build — downloading full APK")
        }

        downloadFullApk(
            context = context,
            updatesDir = updatesDir,
            info = info,
            finalApk = finalApk,
            onPhaseChanged = onPhaseChanged,
            onProgress = onProgress,
            onLog = onLog
        )
    }

    private suspend fun applyDeltaUpdate(
        context: Context,
        updatesDir: File,
        delta: DeltaPatchInfo,
        finalApk: File,
        onPhaseChanged: (UpdateTransferPhase) -> Unit,
        onProgress: (Float, Long, Long) -> Unit,
        onLog: ((String, String) -> Unit)?
    ): File {
        if (!isTrustedDownloadUrl(delta.patchUrl)) {
            throw IOException("Untrusted delta URL")
        }
        val baseApk = File(context.applicationInfo.sourceDir)
        if (!baseApk.isFile || !baseApk.canRead()) {
            throw IOException("Installed APK unreadable")
        }

        val patchFile = File(updatesDir, TEMP_PATCH_NAME)
        val patchedApk = File(updatesDir, PATCH_OUTPUT_NAME)
        if (patchFile.exists()) patchFile.delete()
        if (patchedApk.exists()) patchedApk.delete()

        onPhaseChanged(UpdateTransferPhase.DOWNLOADING_DELTA)
        onLog?.invoke("INFO", "Downloading delta patch ${delta.patchName} (${delta.patchSizeBytes} B)")
        streamDownload(
            url = delta.patchUrl,
            dest = patchFile,
            expectedTotal = delta.patchSizeBytes,
            onProgress = onProgress
        )

        onPhaseChanged(UpdateTransferPhase.VERIFYING_DELTA)
        onProgress(-1f, delta.patchSizeBytes, delta.patchSizeBytes)
        val actualPatchSha = computeSha256(patchFile)
        if (!actualPatchSha.equals(delta.patchSha256, ignoreCase = true)) {
            throw IOException("Delta SHA-256 mismatch")
        }

        val installedSha = computeSha256(baseApk)
        if (!installedSha.equals(delta.fromSha256, ignoreCase = true)) {
            throw IOException("Base APK SHA-256 mismatch")
        }

        onPhaseChanged(UpdateTransferPhase.PATCHING)
        onProgress(-1f, 0L, 0L)
        onLog?.invoke("INFO", "Applying HDiffPatch delta…")
        coroutineContext.ensureActive()
        val rc = HPatch.safePatch(
            baseApk.absolutePath,
            patchFile.absolutePath,
            patchedApk.absolutePath,
            PATCH_CACHE_BYTES
        )
        patchFile.delete()
        if (rc != 0) {
            throw IOException("hpatchz exit code $rc")
        }
        if (!patchedApk.isFile || patchedApk.length() < 100_000L) {
            throw IOException("Patched APK is incomplete")
        }

        val actualTargetSha = computeSha256(patchedApk)
        if (!actualTargetSha.equals(delta.targetSha256, ignoreCase = true)) {
            throw IOException("Patched APK SHA-256 mismatch")
        }

        val archiveInfo = context.packageManager.getPackageArchiveInfo(patchedApk.absolutePath, 0)
        if (archiveInfo == null || archiveInfo.packageName != context.packageName) {
            throw IOException("Patched APK package mismatch")
        }

        if (!patchedApk.renameTo(finalApk)) {
            patchedApk.copyTo(finalApk, overwrite = true)
            patchedApk.delete()
        }
        onLog?.invoke("INFO", "Delta patch applied and verified via SHA-256!")
        return finalApk
    }

    private suspend fun downloadFullApk(
        context: Context,
        updatesDir: File,
        info: UpdateInfo,
        finalApk: File,
        onPhaseChanged: (UpdateTransferPhase) -> Unit,
        onProgress: (Float, Long, Long) -> Unit,
        onLog: ((String, String) -> Unit)?
    ): File {
        if (!isTrustedDownloadUrl(info.apkUrl)) {
            throw IOException("Untrusted update URL")
        }

        val tempFile = File(updatesDir, TEMP_APK_NAME)
        if (tempFile.exists()) tempFile.delete()

        onPhaseChanged(UpdateTransferPhase.DOWNLOADING_FULL)
        onLog?.invoke("INFO", "Downloading full APK ${info.apkName} (${info.apkSizeBytes} B)")
        streamDownload(
            url = info.apkUrl,
            dest = tempFile,
            expectedTotal = info.apkSizeBytes,
            onProgress = onProgress
        )

        if (!tempFile.exists() || tempFile.length() < 100_000L) {
            tempFile.delete()
            throw IOException("Downloaded APK is incomplete")
        }

        val expectedSha = info.targetSha256
        if (expectedSha != null && isValidSha256(expectedSha)) {
            onPhaseChanged(UpdateTransferPhase.VERIFYING_FULL)
            onProgress(-1f, tempFile.length(), tempFile.length())
            val actualSha = computeSha256(tempFile)
            if (!actualSha.equals(expectedSha, ignoreCase = true)) {
                tempFile.delete()
                throw IOException("APK SHA-256 verification failed")
            }
            onLog?.invoke("INFO", "Full APK SHA-256 verified")
        }

        val archiveInfo = context.packageManager.getPackageArchiveInfo(tempFile.absolutePath, 0)
        if (archiveInfo == null || archiveInfo.packageName != context.packageName) {
            tempFile.delete()
            throw IOException("APK package mismatch")
        }

        if (!tempFile.renameTo(finalApk)) {
            tempFile.copyTo(finalApk, overwrite = true)
            tempFile.delete()
        }
        return finalApk
    }

    private suspend fun streamDownload(
        url: String,
        dest: File,
        expectedTotal: Long,
        onProgress: (Float, Long, Long) -> Unit
    ) {
        val request = Request.Builder()
            .url(url)
            .header("Accept", "application/octet-stream")
            .header("User-Agent", "StrikeTacticsAndroid")
            .build()

        downloadClient.newCall(request).execute().use { response ->
            if (!response.isSuccessful) {
                throw IOException("Download HTTP ${response.code}")
            }
            val finalUrl = response.request.url
            if (finalUrl.scheme != "https") {
                throw IOException("Insecure redirect blocked")
            }
            val body = response.body ?: throw IOException("Empty download body")
            val totalBytes = if (body.contentLength() > 0L) body.contentLength() else expectedTotal

            var downloaded = 0L
            var lastReportMs = 0L
            val buffer = ByteArray(16 * 1024)

            body.byteStream().use { input ->
                FileOutputStream(dest).use { output ->
                    while (true) {
                        coroutineContext.ensureActive()
                        val read = input.read(buffer)
                        if (read == -1) break
                        output.write(buffer, 0, read)
                        downloaded += read
                        val now = System.currentTimeMillis()
                        if (now - lastReportMs >= 140L || (totalBytes > 0L && downloaded >= totalBytes)) {
                            lastReportMs = now
                            val pct = if (totalBytes > 0L) {
                                (downloaded.toFloat() / totalBytes.toFloat()).coerceIn(0f, 1f)
                            } else {
                                -1f
                            }
                            onProgress(pct, downloaded, totalBytes)
                        }
                    }
                    output.flush()
                }
            }
        }
    }

    private fun fetchDeltaManifest(url: String): JSONObject? {
        if (!isTrustedDownloadUrl(url)) return null
        val request = Request.Builder()
            .url(url)
            .header("Accept", "application/json")
            .header("User-Agent", "StrikeTacticsAndroid")
            .build()
        return apiClient.newCall(request).execute().use { response ->
            if (!response.isSuccessful) return@use null
            val text = response.body?.string() ?: return@use null
            JSONObject(text)
        }
    }

    private fun findMatchingDelta(
        manifest: JSONObject,
        installedSha256: String,
        targetSha256: String,
        fullApkSize: Long
    ): DeltaPatchInfo? {
        val patches = manifest.optJSONArray("patches") ?: return null
        for (i in 0 until patches.length()) {
            val item = patches.optJSONObject(i) ?: continue
            val fromSha = item.optString("fromSha256").trim().lowercase(Locale.US)
            if (!isValidSha256(fromSha) || fromSha != installedSha256.lowercase(Locale.US)) continue
            val patchUrl = item.optString("patchUrl").trim()
            if (!isTrustedDownloadUrl(patchUrl)) continue
            val patchName = item.optString("patchName").trim()
            val patchSha = item.optString("patchSha256").trim().lowercase(Locale.US)
            val patchSize = item.optLong("patchSize", 0L)
            if (patchName.isEmpty() || !isValidSha256(patchSha) || patchSize <= 0L) continue
            if (fullApkSize > 0L && patchSize >= (fullApkSize * MAX_DELTA_RATIO)) continue
            return DeltaPatchInfo(
                fromVersion = item.optString("fromVersion").trim(),
                fromSha256 = fromSha,
                patchName = patchName,
                patchUrl = patchUrl,
                patchSizeBytes = patchSize,
                patchSha256 = patchSha,
                targetSha256 = targetSha256
            )
        }
        return null
    }

    private fun cleanupTempFiles(updatesDir: File) {
        File(updatesDir, TEMP_PATCH_NAME).delete()
        File(updatesDir, PATCH_OUTPUT_NAME).delete()
        File(updatesDir, TEMP_APK_NAME).delete()
    }

    fun computeSha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        val buffer = ByteArray(64 * 1024)
        FileInputStream(file).use { input ->
            while (true) {
                val read = input.read(buffer)
                if (read == -1) break
                digest.update(buffer, 0, read)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }

    private fun isValidSha256(value: String): Boolean {
        return value.length == 64 && value.all { it in '0'..'9' || it in 'a'..'f' || it in 'A'..'F' }
    }

    fun canInstallPackages(context: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.packageManager.canRequestPackageInstalls()
        } else {
            true
        }
    }

    fun buildUnknownSourcesSettingsIntent(context: Context): Intent {
        return Intent(
            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
            Uri.parse("package:${context.packageName}")
        )
    }

    fun buildInstallIntent(context: Context, apkFile: File): Intent {
        val uri = FileProvider.getUriForFile(
            context,
            "${context.packageName}.fileprovider",
            apkFile
        )
        return Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
    }

    fun normalizeVersion(raw: String): String {
        return raw.trim().removePrefix("v").removePrefix("V")
    }

    fun compareVersions(remote: String, local: String): Int {
        val rParts = parseVersionParts(remote)
        val lParts = parseVersionParts(local)
        val maxLen = maxOf(rParts.size, lParts.size)
        for (i in 0 until maxLen) {
            val rv = rParts.getOrElse(i) { 0 }
            val lv = lParts.getOrElse(i) { 0 }
            if (rv != lv) return rv.compareTo(lv)
        }
        return 0
    }

    private fun parseVersionParts(version: String): List<Int> {
        val cleaned = normalizeVersion(version).substringBefore('-').substringBefore('+')
        if (cleaned.isEmpty()) return listOf(0)
        return cleaned.split('.').map { seg ->
            seg.takeWhile { it.isDigit() }.toIntOrNull() ?: 0
        }
    }

    private fun isTrustedDownloadUrl(url: String): Boolean {
        val uri = runCatching { Uri.parse(url) }.getOrNull() ?: return false
        if (uri.scheme != "https") return false
        val host = uri.host?.lowercase() ?: return false
        return host == "github.com" ||
            host.endsWith(".github.com") ||
            host.endsWith(".githubusercontent.com")
    }
}
