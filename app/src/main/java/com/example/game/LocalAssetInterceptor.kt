package com.example.game

import android.content.Context
import android.net.Uri
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import java.io.ByteArrayInputStream
import java.io.IOException
import java.util.Locale

object LocalAssetInterceptor {
    const val VIRTUAL_HOST = "striketactics.local"
    const val ENTRY_URL = "https://$VIRTUAL_HOST/play"

    private val mimeTypes = mapOf(
        "html" to "text/html",
        "htm" to "text/html",
        "js" to "application/javascript",
        "mjs" to "application/javascript",
        "css" to "text/css",
        "json" to "application/json",
        "png" to "image/png",
        "jpg" to "image/jpeg",
        "jpeg" to "image/jpeg",
        "gif" to "image/gif",
        "webp" to "image/webp",
        "svg" to "image/svg+xml",
        "ico" to "image/x-icon",
        "mp3" to "audio/mpeg",
        "ogg" to "audio/ogg",
        "wav" to "audio/wav",
        "woff" to "font/woff",
        "woff2" to "font/woff2",
        "ttf" to "font/ttf",
        "txt" to "text/plain"
    )

    fun intercept(
        context: Context,
        request: WebResourceRequest,
        onLog: ((String, String) -> Unit)? = null
    ): WebResourceResponse {
        val uri = request.url
        val host = uri.host?.lowercase(Locale.US)

        if (host != VIRTUAL_HOST) {
            onLog?.invoke("WARN", "Blocked external: $uri")
            return emptyResponse(404, "Offline blocked")
        }

        val rawPath = uri.encodedPath ?: "/"
        val decodedPath = (Uri.decode(rawPath) ?: "/").trimStart('/')

        if (decodedPath.startsWith("cdn-cgi/") || decodedPath.startsWith(".well-known/")) {
            return emptyResponse(404, "Not Found")
        }

        if (decodedPath.split('/').any { it == ".." }) {
            onLog?.invoke("ERR", "Blocked traversal: $decodedPath")
            return emptyResponse(403, "Forbidden")
        }

        val assetPath = resolveAssetPath(decodedPath, uri)
            ?: return emptyResponse(404, "Not Found")

        return try {
            val stream = context.assets.open(assetPath)
            val mime = guessMimeType(assetPath)
            val encoding = if (isTextMime(mime)) "UTF-8" else null
            WebResourceResponse(
                mime,
                encoding,
                200,
                "OK",
                mapOf(
                    "Access-Control-Allow-Origin" to "https://$VIRTUAL_HOST",
                    "Cache-Control" to "public, max-age=86400"
                ),
                stream
            )
        } catch (_: IOException) {
            onLog?.invoke("WARN", "404 asset: /$decodedPath")
            emptyResponse(404, "Not Found")
        }
    }

    private fun resolveAssetPath(decodedPath: String, uri: Uri): String? {
        return when {
            decodedPath.isEmpty() || decodedPath == "play" -> {
                val page = uri.getQueryParameter("page")
                if (page.isNullOrEmpty() || page == "0") {
                    "site/play"
                } else {
                    val sanitized = page.filter { it.isDigit() }
                    if (sanitized.isEmpty()) "site/play" else "site/play_page_$sanitized.html"
                }
            }
            decodedPath.startsWith("android/") -> decodedPath
            else -> "site/$decodedPath"
        }
    }

    private fun guessMimeType(assetPath: String): String {
        if (assetPath == "site/play" || assetPath.endsWith(".html")) return "text/html"
        if (assetPath == "site/views/ajax") return "application/json"
        val dot = assetPath.lastIndexOf('.')
        if (dot == -1 || dot == assetPath.length - 1) return "application/octet-stream"
        val ext = assetPath.substring(dot + 1).lowercase(Locale.US)
        return mimeTypes[ext] ?: "application/octet-stream"
    }

    private fun isTextMime(mime: String): Boolean {
        return mime.startsWith("text/") ||
            mime == "application/javascript" ||
            mime == "application/json" ||
            mime == "image/svg+xml"
    }

    private fun emptyResponse(code: Int, reason: String): WebResourceResponse {
        return WebResourceResponse(
            "text/plain",
            "UTF-8",
            code,
            reason,
            emptyMap(),
            ByteArrayInputStream(ByteArray(0))
        )
    }
}
