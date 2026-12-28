package com.example.game

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.coroutines.coroutineContext

data class UpdateInfo(
    val tagName: String,
    val versionName: String,
    val releaseNotes: String,
    val apkName: String,
    val apkUrl: String,
    val apkSizeBytes: Long,
    val htmlUrl: String
)

sealed class UpdateState {
    data object Idle : UpdateState()
    data object Checking : UpdateState()
    data class Available(val info: UpdateInfo) : UpdateState()
    data class Downloading(
        val info: UpdateInfo,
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
    const val GITHUB_REPO = "Strike-tactiks"
    private const val LATEST_RELEASE_URL =
        "https://api.github.com/repos/$GITHUB_OWNER/$GITHUB_REPO/releases/latest"
    private const val UPDATES_DIR = "updates"
    private const val APK_FILE_NAME = "strike-tactics-update.apk"
    private const val TEMP_FILE_NAME = "strike-tactics-update.apk.part"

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

    suspend fun checkForUpdate(currentVersionName: String): UpdateInfo? = withContext(Dispatchers.IO) {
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

            for (i in 0 until assets.length()) {
                val asset = assets.optJSONObject(i) ?: continue
                val name = asset.optString("name").trim()
                val url = asset.optString("browser_download_url").trim()
                if (!name.endsWith(".apk", ignoreCase = true)) continue
                if (!isTrustedDownloadUrl(url)) continue
                val size = asset.optLong("size", 0L)
                val isPreferred = name.contains("StrikeTactics", ignoreCase = true)
                if (bestUrl == null || isPreferred) {
                    bestName = name
                    bestUrl = url
                    bestSize = size
                    if (isPreferred) break
                }
            }

            if (bestUrl == null || bestName == null) return@withContext null

            UpdateInfo(
                tagName = tagName,
                versionName = remoteVersion,
                releaseNotes = json.optString("body").trim().take(600),
                apkName = bestName,
                apkUrl = bestUrl,
                apkSizeBytes = bestSize,
                htmlUrl = json.optString("html_url").trim()
            )
        }
    }

    suspend fun downloadApk(
        context: Context,
        info: UpdateInfo,
        onProgress: (Float, Long, Long) -> Unit
    ): File = withContext(Dispatchers.IO) {
        if (!isTrustedDownloadUrl(info.apkUrl)) {
            throw IOException("Untrusted update URL")
        }

        val updatesDir = File(context.cacheDir, UPDATES_DIR).apply {
            if (!exists()) mkdirs()
        }
        val tempFile = File(updatesDir, TEMP_FILE_NAME)
        val finalFile = File(updatesDir, APK_FILE_NAME)
        if (tempFile.exists()) tempFile.delete()
        if (finalFile.exists()) finalFile.delete()

        val request = Request.Builder()
            .url(info.apkUrl)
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
            val body = response.body ?: throw IOException("Empty APK body")
            val totalBytes = if (body.contentLength() > 0L) body.contentLength() else info.apkSizeBytes

            var downloaded = 0L
            var lastReportMs = 0L
            val buffer = ByteArray(16 * 1024)

            body.byteStream().use { input ->
                FileOutputStream(tempFile).use { output ->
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

        if (!tempFile.exists() || tempFile.length() < 100_000L) {
            tempFile.delete()
            throw IOException("Downloaded APK is incomplete")
        }

        val archiveInfo = context.packageManager.getPackageArchiveInfo(tempFile.absolutePath, 0)
        if (archiveInfo == null || archiveInfo.packageName != context.packageName) {
            tempFile.delete()
            throw IOException("APK package mismatch")
        }

        if (!tempFile.renameTo(finalFile)) {
            tempFile.copyTo(finalFile, overwrite = true)
            tempFile.delete()
        }

        finalFile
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
