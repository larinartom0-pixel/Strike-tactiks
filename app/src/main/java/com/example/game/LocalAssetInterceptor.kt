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

    @Volatile
    private var cachedPatchedSt16: ByteArray? = null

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

    private val gaScriptRegex = Regex(
        """<script>\s*window\.dataLayer[\s\S]*?</script>""",
        RegexOption.IGNORE_CASE
    )
    private val socketIoScriptRegex = Regex(
        """<script[^>]*socket\.io\.js[^>]*></script>""",
        RegexOption.IGNORE_CASE
    )
    private val cloudflareScriptRegex = Regex(
        """<script>\(function\(\)\{function c\(\)\{[\s\S]*?\}\)\(\);</script>""",
        RegexOption.IGNORE_CASE
    )

    private const val HN_ORIGINAL =
        """if(z.input.activePointer.rightButton.isDown||W!="gameObject"){z.sound.play("cancel",.25);tm();return}if(z.input.activePointer.leftButton.isDown){"""
    private const val HN_PATCHED =
        """if(z.input.activePointer.rightButton.isDown||W!="gameObject"){z.sound.play("cancel",.25);tm();return}if(z.input.activePointer.leftButton.isDown&&(!window.__ST_MOBILE_MODE||window.__ST_MOBILE_PLACE_CONFIRM)){"""
    private const val EDITOR_ORIGINAL =
        """wi.lastDestination={x:z.input.activePointer.worldX,y:z.input.activePointer.worldY};if(z.input.activePointer.leftButton.isDown){"""
    private const val EDITOR_PATCHED =
        """wi.lastDestination={x:z.input.activePointer.worldX,y:z.input.activePointer.worldY};if(z.input.activePointer.leftButton.isDown&&(!window.__ST_MOBILE_MODE||window.__ST_MOBILE_PLACE_CONFIRM)){"""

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

        // Dynamically patch entry HTML & st16.js in memory so strike-mock/site stays untouched in Git
        if (assetPath == "play") {
            return servePatchedPlay(context, onLog)
        }
        if (assetPath == "game_vx/js/cc/st16.js") {
            return servePatchedSt16(context, onLog)
        }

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

    private fun servePatchedPlay(
        context: Context,
        onLog: ((String, String) -> Unit)?
    ): WebResourceResponse {
        return try {
            var html = context.assets.open("play").bufferedReader(Charsets.UTF_8).use { it.readText() }
            val headInject = """
                <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />
                <link rel="stylesheet" href="/android/mobile_patch.css" />
            """.trimIndent()

            if (!html.contains("mobile_patch.css")) {
                html = html.replaceFirst("</head>", "$headInject\n</head>")
            }
            html = gaScriptRegex.replace(html, "")
            html = socketIoScriptRegex.replace(html, "")
            html = cloudflareScriptRegex.replace(html, "")
            if (!html.contains("mock_ws.js")) {
                val target = """<script src="/game_vx/js/cc/st16.js"></script>"""
                val replacement = """
                    <script src="/android/mock_ws.js"></script>
                    <script src="/android/touch_bridge.js"></script>
                    <script src="/game_vx/js/cc/st16.js"></script>
                """.trimIndent()
                html = html.replaceFirst(target, replacement)
            }

            WebResourceResponse(
                "text/html",
                "UTF-8",
                200,
                "OK",
                mapOf("Access-Control-Allow-Origin" to "https://$VIRTUAL_HOST"),
                ByteArrayInputStream(html.toByteArray(Charsets.UTF_8))
            )
        } catch (e: IOException) {
            onLog?.invoke("ERR", "Failed to load play: ${e.message}")
            emptyResponse(500, "Failed to load play")
        }
    }

    private fun servePatchedSt16(
        context: Context,
        onLog: ((String, String) -> Unit)?
    ): WebResourceResponse {
        val bytes = cachedPatchedSt16 ?: synchronized(this) {
            cachedPatchedSt16 ?: try {
                var js = context.assets.open("game_vx/js/cc/st16.js")
                    .bufferedReader(Charsets.UTF_8).use { it.readText() }
                val apiJs = context.assets.open("android/engine_api.js")
                    .bufferedReader(Charsets.UTF_8).use { it.readText() }

                val hnPatched = js.contains(HN_ORIGINAL)
                val edPatched = js.contains(EDITOR_ORIGINAL)
                js = js.replace(HN_ORIGINAL, HN_PATCHED)
                js = js.replace(EDITOR_ORIGINAL, EDITOR_PATCHED)

                val closingIdx = js.lastIndexOf("})();")
                if (closingIdx != -1) {
                    js = js.substring(0, closingIdx) + "\n" + apiJs + "\n})();\n"
                    onLog?.invoke("INFO", "Patched st16.js (hn=$hnPatched, ed=$edPatched, api=true)")
                } else {
                    onLog?.invoke("WARN", "st16.js closing IIFE not found; appending STEngine at EOF")
                    js = js + "\n" + apiJs
                }

                js.toByteArray(Charsets.UTF_8).also { cachedPatchedSt16 = it }
            } catch (e: IOException) {
                onLog?.invoke("ERR", "Failed to patch st16.js: ${e.message}")
                return emptyResponse(500, "Failed to load engine")
            }
        }

        return WebResourceResponse(
            "application/javascript",
            "UTF-8",
            200,
            "OK",
            mapOf(
                "Access-Control-Allow-Origin" to "https://$VIRTUAL_HOST",
                "Cache-Control" to "no-store"
            ),
            ByteArrayInputStream(bytes)
        )
    }

    private fun resolveAssetPath(decodedPath: String, uri: Uri): String? {
        return when {
            decodedPath.isEmpty() || decodedPath == "play" -> {
                val page = uri.getQueryParameter("page")
                if (page.isNullOrEmpty() || page == "0") {
                    "play"
                } else {
                    val sanitized = page.filter { it.isDigit() }
                    if (sanitized.isEmpty()) "play" else "play_page_$sanitized.html"
                }
            }
            else -> decodedPath
        }
    }

    private fun guessMimeType(assetPath: String): String {
        if (assetPath == "play" || assetPath.endsWith(".html")) return "text/html"
        if (assetPath == "views/ajax") return "application/json"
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
