package com.example.game

import android.annotation.SuppressLint
import android.graphics.Color
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.webkit.ConsoleMessage
import android.webkit.JavascriptInterface
import android.webkit.JsResult
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView

class StrikeWebController {
    internal var webView: WebView? = null

    fun setZoomNormalized(position: Float) {
        eval("window.STTouch && window.STTouch.setZoomNormalized($position);")
    }

    fun cancelOrDeselect() {
        eval("window.STTouch && window.STTouch.cancelOrDeselect();")
    }

    fun pressEsc() {
        eval("window.STTouch && window.STTouch.pressEsc();")
    }

    fun toggleMute() {
        eval("window.STTouch && window.STTouch.toggleMute();")
    }

    fun releaseAll() {
        eval("window.STTouch && window.STTouch.releaseAll();")
    }

    fun reload() {
        webView?.loadUrl(LocalAssetInterceptor.entryUrl)
    }

    private fun eval(script: String) {
        webView?.post {
            webView?.evaluateJavascript(script, null)
        }
    }
}

private class AndroidGameBridge(
    private val onStateChangedCallback: (String) -> Unit,
    private val onHudStateChangedCallback: (Boolean, Boolean, Int) -> Unit,
    private val onLogCallback: (String, String) -> Unit,
    private val onUiScaleChangedCallback: (Float) -> Unit,
    private val onTelemetryCallback: (String) -> Unit
) {
    private val mainHandler = Handler(Looper.getMainLooper())

    @JavascriptInterface
    fun onGameStateChanged(state: String) {
        mainHandler.post { onStateChangedCallback(state) }
    }

    @JavascriptInterface
    fun onGameEvent(type: String, payload: String) {
        mainHandler.post {
            if (payload.isNotEmpty()) {
                onLogCallback("NET", "Event: $type ($payload)")
            }
            if (type == "playing" || type == "lobby" || type == "loading") {
                onStateChangedCallback(type)
            }
        }
    }

    @JavascriptInterface
    fun onHudStateChanged(hasSelection: Boolean, isPlacing: Boolean, count: Int) {
        mainHandler.post { onHudStateChangedCallback(hasSelection, isPlacing, count) }
    }

    @JavascriptInterface
    fun onLog(level: String, message: String) {
        mainHandler.post { onLogCallback(level, message) }
    }

    @JavascriptInterface
    fun onUiScaleChanged(scale: Float) {
        mainHandler.post { onUiScaleChangedCallback(scale) }
    }

    @JavascriptInterface
    fun onTelemetry(json: String) {
        mainHandler.post { onTelemetryCallback(json) }
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun StrikeWebView(
    controller: StrikeWebController,
    onPageFinished: () -> Unit,
    onGameStateChanged: (String) -> Unit,
    onHudStateChanged: (Boolean, Boolean, Int) -> Unit,
    onLog: (String, String) -> Unit,
    onUiScaleChanged: (Float) -> Unit = {},
    onTelemetry: (String) -> Unit = {},
    modifier: Modifier = Modifier
) {
    AndroidView(
        modifier = modifier,
        factory = { context ->
            WebView(context).apply {
                layoutParams = ViewGroup.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                )
                setBackgroundColor(Color.parseColor("#070B12"))
                isHorizontalScrollBarEnabled = false
                isVerticalScrollBarEnabled = false
                overScrollMode = View.OVER_SCROLL_NEVER

                settings.apply {
                    javaScriptEnabled = true
                    domStorageEnabled = true
                    databaseEnabled = true
                    mediaPlaybackRequiresUserGesture = false
                    cacheMode = WebSettings.LOAD_NO_CACHE
                    useWideViewPort = true
                    loadWithOverviewMode = false
                    setSupportZoom(false)
                    builtInZoomControls = false
                    displayZoomControls = false
                    allowFileAccess = false
                    allowContentAccess = false
                    mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                    textZoom = 100
                }

                addJavascriptInterface(
                    AndroidGameBridge(onGameStateChanged, onHudStateChanged, onLog, onUiScaleChanged, onTelemetry),
                    "AndroidBridge"
                )

                webViewClient = object : WebViewClient() {
                    override fun shouldInterceptRequest(
                        view: WebView,
                        request: WebResourceRequest
                    ): WebResourceResponse? {
                        val host = request.url.host?.lowercase()
                        if (host == "larinarten.pythonanywhere.com") {
                            return null
                        }
                        return LocalAssetInterceptor.intercept(view.context, request, onLog)
                    }

                    override fun shouldOverrideUrlLoading(
                        view: WebView,
                        request: WebResourceRequest
                    ): Boolean {
                        return request.url.host != LocalAssetInterceptor.VIRTUAL_HOST
                    }

                    override fun onPageFinished(view: WebView, url: String?) {
                        super.onPageFinished(view, url)
                        onPageFinished()
                    }

                    override fun onReceivedError(
                        view: WebView,
                        request: WebResourceRequest,
                        error: WebResourceError
                    ) {
                        val path = request.url.path ?: ""
                        val isBgPoll = path.contains("/api/rooms/") && (path.contains("/signal/poll/") || path.endsWith("/heartbeat"))
                        val isOfflineCode = error.errorCode == ERROR_HOST_LOOKUP || error.errorCode == ERROR_CONNECT || error.errorCode == ERROR_TIMEOUT
                        if (isBgPoll && isOfflineCode) {
                            onLog("INFO", "BgPoll offline (${error.description}): $path")
                        } else {
                            onLog("ERR", "WebError ${error.errorCode}: ${error.description} ($path)")
                        }
                    }

                    override fun onReceivedHttpError(
                        view: WebView,
                        request: WebResourceRequest,
                        errorResponse: WebResourceResponse
                    ) {
                        if (errorResponse.statusCode >= 400) {
                            onLog("WARN", "HTTP ${errorResponse.statusCode}: ${request.url.path}")
                        }
                    }
                }

                webChromeClient = object : WebChromeClient() {
                    override fun onConsoleMessage(msg: ConsoleMessage): Boolean {
                        val level = when (msg.messageLevel()) {
                            ConsoleMessage.MessageLevel.ERROR -> "ERR"
                            ConsoleMessage.MessageLevel.WARNING -> "WARN"
                            else -> return true // Avoid duplicating JS console.log hooked by touch_bridge
                        }
                        onLog(level, "${msg.message()} (${msg.sourceId().substringAfterLast('/')}:${msg.lineNumber()})")
                        return true
                    }

                    override fun onJsAlert(
                        view: WebView,
                        url: String,
                        message: String,
                        result: JsResult
                    ): Boolean {
                        onLog("WARN", "JS Alert: $message")
                        result.confirm()
                        return true
                    }
                }

                controller.webView = this
                loadUrl(LocalAssetInterceptor.entryUrl)
            }
        },
        onRelease = { webView ->
            controller.releaseAll()
            webView.stopLoading()
            webView.removeJavascriptInterface("AndroidBridge")
            webView.destroy()
            controller.webView = null
        }
    )
}
