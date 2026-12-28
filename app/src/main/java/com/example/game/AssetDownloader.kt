package com.example.game

import android.content.ContentValues
import android.content.Context
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.ByteArrayInputStream
import java.io.File
import java.io.InputStream
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * Debug-only helper active strictly when BuildConfig.ASSET_DOWNLOADER_MODE == true.
 * Fetches missing game assets from https://striketactics.net, caches them privately for
 * instant reload, and saves a clean directory-structured copy into Downloads/StrikeTacticsAssets/
 * so the user can copy them straight into the regular build later.
 */
object AssetDownloader {
    private const val REMOTE_ORIGIN = "https://striketactics.net"
    private const val DOWNLOAD_SUBDIR = "StrikeTacticsAssets"
    private const val CACHE_SUBDIR = "downloaded_assets"
    private const val MAX_ASSET_BYTES = 32L * 1024L * 1024L

    private val client = OkHttpClient.Builder()
        .followRedirects(true)
        .followSslRedirects(true)
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .build()

    private val failedPaths = ConcurrentHashMap.newKeySet<String>()
    private val savedPaths = ConcurrentHashMap.newKeySet<String>()
    private val downloadedCounter = AtomicInteger(0)

    val downloadedCount: Int
        get() = downloadedCounter.get()

    private val downloadableExtensions = setOf(
        "png", "jpg", "jpeg", "gif", "webp", "svg", "ico",
        "json", "js", "css", "mp3", "ogg", "wav",
        "woff", "woff2", "ttf", "otf"
    )

    fun isDownloadablePath(decodedPath: String): Boolean {
        val clean = decodedPath.trimStart('/')
        if (clean.isEmpty()) return false
        if (clean.split('/').any { it == ".." || it.isEmpty() }) return false
        if (clean.startsWith("cdn-cgi/") ||
            clean.startsWith(".well-known/") ||
            clean.startsWith("android/") ||
            clean == "favicon.ico" ||
            clean == "views/ajax" ||
            clean == "play"
        ) {
            return false
        }
        val ext = clean.substringAfterLast('.', "").lowercase(Locale.US)
        return ext in downloadableExtensions
    }

    fun openCachedAsset(context: Context, decodedPath: String): InputStream? {
        val clean = sanitizePath(decodedPath) ?: return null
        val file = File(File(context.filesDir, CACHE_SUBDIR), clean)
        if (!file.isFile || file.length() <= 0L) return null
        return runCatching { file.inputStream() }.getOrNull()
    }

    data class FetchResult(
        val bytes: ByteArray,
        val contentType: String
    )

    fun fetchAndSave(
        context: Context,
        decodedPath: String,
        onLog: ((String, String) -> Unit)? = null
    ): FetchResult? {
        val clean = sanitizePath(decodedPath) ?: return null
        if (!isDownloadablePath(clean)) return null
        if (failedPaths.contains(clean)) return null

        val url = "$REMOTE_ORIGIN/$clean"
        onLog?.invoke("NET", "[DL] Fetching /$clean")

        val request = Request.Builder()
            .url(url)
            .header(
                "User-Agent",
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
            )
            .header("Referer", "$REMOTE_ORIGIN/play?mode=editor")
            .header("Accept", "*/*")
            .get()
            .build()

        return try {
            client.newCall(request).execute().use { response ->
                if (!response.isSuccessful) {
                    failedPaths.add(clean)
                    onLog?.invoke("WARN", "[DL] HTTP ${response.code}: /$clean")
                    return null
                }
                val body = response.body ?: run {
                    failedPaths.add(clean)
                    return null
                }
                val len = body.contentLength()
                if (len > MAX_ASSET_BYTES) {
                    failedPaths.add(clean)
                    onLog?.invoke("WARN", "[DL] Skipped oversized file ($len B): /$clean")
                    return null
                }
                val bytes = body.bytes()
                if (bytes.isEmpty() || bytes.size.toLong() > MAX_ASSET_BYTES) {
                    failedPaths.add(clean)
                    return null
                }
                val rawCt = (response.header("Content-Type") ?: "")
                    .substringBefore(';')
                    .trim()
                    .lowercase(Locale.US)
                val ext = clean.substringAfterLast('.', "").lowercase(Locale.US)
                // Guard against Cloudflare/Drupal returning an HTML 200 error page for a missing image/audio/json
                if (rawCt == "text/html" && ext != "html" && ext != "htm") {
                    failedPaths.add(clean)
                    onLog?.invoke("WARN", "[DL] Rejected HTML error page for /$clean")
                    return null
                }

                saveToPrivateCache(context, clean, bytes)
                val savedLocation = saveToDownloads(context, clean, bytes, rawCt)
                val count = downloadedCounter.incrementAndGet()
                val where = savedLocation ?: "cache only"
                onLog?.invoke("INFO", "[DL] #$count Saved /$clean (${bytes.size} B) -> $where")
                FetchResult(bytes = bytes, contentType = rawCt)
            }
        } catch (e: Exception) {
            onLog?.invoke("WARN", "[DL] Failed /$clean: ${e.message ?: "network"}")
            null
        }
    }

    fun bytesToStream(bytes: ByteArray): InputStream = ByteArrayInputStream(bytes)

    private fun saveToPrivateCache(context: Context, cleanPath: String, bytes: ByteArray) {
        runCatching {
            val dest = File(File(context.filesDir, CACHE_SUBDIR), cleanPath)
            dest.parentFile?.mkdirs()
            dest.writeBytes(bytes)
        }
    }

    private fun saveToDownloads(
        context: Context,
        cleanPath: String,
        bytes: ByteArray,
        mimeType: String
    ): String? {
        if (!savedPaths.add(cleanPath)) {
            return "Download/$DOWNLOAD_SUBDIR/$cleanPath"
        }
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            saveViaMediaStore(context, cleanPath, bytes, mimeType)
        } else {
            saveLegacyExternalDownloads(context, cleanPath, bytes)
        }
    }

    private fun saveViaMediaStore(
        context: Context,
        cleanPath: String,
        bytes: ByteArray,
        mimeType: String
    ): String? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return null
        return runCatching {
            val slash = cleanPath.lastIndexOf('/')
            val parent = if (slash > 0) cleanPath.substring(0, slash) else ""
            val fileName = if (slash >= 0) cleanPath.substring(slash + 1) else cleanPath
            val relativeDir = if (parent.isNotEmpty()) {
                "${Environment.DIRECTORY_DOWNLOADS}/$DOWNLOAD_SUBDIR/$parent"
            } else {
                "${Environment.DIRECTORY_DOWNLOADS}/$DOWNLOAD_SUBDIR"
            }

            val resolver = context.contentResolver
            val collection = MediaStore.Downloads.EXTERNAL_CONTENT_URI

            // Remove existing entry with the same relative path + display name so files stay fresh without "(1)" duplicates
            runCatching {
                resolver.delete(
                    collection,
                    "${MediaStore.MediaColumns.RELATIVE_PATH}=? AND ${MediaStore.MediaColumns.DISPLAY_NAME}=?",
                    arrayOf("$relativeDir/", fileName)
                )
            }

            val values = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, fileName)
                put(
                    MediaStore.MediaColumns.MIME_TYPE,
                    mimeType.ifBlank { "application/octet-stream" }
                )
                put(MediaStore.MediaColumns.RELATIVE_PATH, relativeDir)
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }
            val uri = resolver.insert(collection, values) ?: return@runCatching null
            resolver.openOutputStream(uri)?.use { out ->
                out.write(bytes)
                out.flush()
            } ?: return@runCatching null
            values.clear()
            values.put(MediaStore.MediaColumns.IS_PENDING, 0)
            resolver.update(uri, values, null, null)
            "$relativeDir/$fileName"
        }.getOrNull()
    }

    private fun saveLegacyExternalDownloads(
        context: Context,
        cleanPath: String,
        bytes: ByteArray
    ): String? {
        return runCatching {
            val baseDir = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: return@runCatching null
            val dest = File(File(baseDir, DOWNLOAD_SUBDIR), cleanPath)
            dest.parentFile?.mkdirs()
            dest.writeBytes(bytes)
            dest.absolutePath
        }.getOrNull()
    }

    private fun sanitizePath(raw: String): String? {
        val clean = raw.trimStart('/')
        if (clean.isEmpty()) return null
        val parts = clean.split('/')
        if (parts.any { it.isEmpty() || it == "." || it == ".." }) return null
        return clean
    }
}
