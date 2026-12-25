package com.example

import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.example.game.GamePhase
import com.example.game.GameViewModel
import com.example.game.StrikeWebController
import com.example.game.StrikeWebView
import com.example.ui.RtsControlsOverlay
import com.example.ui.theme.StrikeTacticsTheme
import com.example.ui.theme.VoidNavy

class MainActivity : ComponentActivity() {
    private val viewModel: GameViewModel by viewModels()
    private val webController = StrikeWebController()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        hideSystemBars()

        setContent {
            StrikeTacticsTheme {
                val state by viewModel.uiState.collectAsStateWithLifecycle()
                val controller = remember { webController }

                BackHandler {
                    when {
                        state.showLogger -> viewModel.setShowLogger(false)
                        state.showExitDialog -> viewModel.setShowExitDialog(false)
                        state.phase == GamePhase.PLAYING && (state.isPlacing || state.hasSelection) -> {
                            controller.cancelOrDeselect()
                        }
                        state.phase == GamePhase.PLAYING -> controller.pressEsc()
                        else -> viewModel.setShowExitDialog(true)
                    }
                }

                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(VoidNavy)
                ) {
                    StrikeWebView(
                        controller = controller,
                        onPageFinished = { viewModel.onPageFinished() },
                        onGameStateChanged = { viewModel.onGameStateReported(it) },
                        onHudStateChanged = { sel, plc, cnt ->
                            viewModel.onHudStateChanged(sel, plc, cnt)
                        },
                        onLog = { level, message -> viewModel.addLog(level, message) },
                        onUiScaleChanged = { scale -> viewModel.onUiScaleChanged(scale) },
                        modifier = Modifier.fillMaxSize()
                    )

                    RtsControlsOverlay(
                        state = state,
                        onToggleMute = {
                            viewModel.toggleMute()
                            controller.toggleMute()
                        },
                        onReload = {
                            viewModel.resetForReload()
                            controller.reload()
                        },
                        onOpenLogger = { viewModel.setShowLogger(true) },
                        onCloseLogger = { viewModel.setShowLogger(false) },
                        onSelectLogFilter = { viewModel.setLogFilter(it) },
                        onClearLogs = { viewModel.clearLogs() },
                        formatLogsForClipboard = { viewModel.formatLogsForClipboard() },
                        onZoomChange = { pos ->
                            viewModel.setZoomPosition(pos)
                            controller.setZoomNormalized(pos)
                        },
                        onZoomReset = {
                            viewModel.resetZoom()
                            controller.setZoomNormalized(0.77f)
                        },
                        onCancelSelection = { controller.cancelOrDeselect() },
                        onDismissExitDialog = { viewModel.setShowExitDialog(false) },
                        onConfirmExit = { finish() }
                    )
                }
            }
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) {
            hideSystemBars()
        } else {
            webController.releaseAll()
        }
    }

    override fun onResume() {
        super.onResume()
        webController.webView?.onResume()
    }

    override fun onPause() {
        webController.releaseAll()
        webController.webView?.onPause()
        super.onPause()
    }

    private fun hideSystemBars() {
        val insetsController = WindowCompat.getInsetsController(window, window.decorView)
        insetsController.systemBarsBehavior =
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        insetsController.hide(WindowInsetsCompat.Type.systemBars())
    }
}
