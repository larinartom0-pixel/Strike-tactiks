package com.example

import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.example.game.AppUpdater
import com.example.game.GamePhase
import com.example.game.GameViewModel
import com.example.game.StrikeWebController
import com.example.game.StrikeWebView
import com.example.game.UpdateInfo
import com.example.game.UpdateState
import com.example.ui.RtsControlsOverlay
import com.example.ui.theme.StrikeTacticsTheme
import com.example.ui.theme.VoidNavy
import java.io.File

class MainActivity : ComponentActivity() {
    private val viewModel: GameViewModel by viewModels()
    private val webController = StrikeWebController()
    private var pendingUpdateInfo: UpdateInfo? = null
    private var pendingApkFile: File? = null

    private val installPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) {
        val info = pendingUpdateInfo
        val apk = pendingApkFile
        if (info != null && apk != null && apk.exists()) {
            if (AppUpdater.canInstallPackages(this)) {
                launchApkInstaller(info, apk)
            } else {
                viewModel.markNeedsInstallPermission(info, apk)
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        hideSystemBars()

        setContent {
            StrikeTacticsTheme {
                val state by viewModel.uiState.collectAsStateWithLifecycle()
                val controller = remember { webController }

                LaunchedEffect(Unit) {
                    if (!BuildConfig.ASSET_DOWNLOADER_MODE) {
                        viewModel.checkForUpdate(this@MainActivity.applicationContext, manual = false)
                    }
                }

                BackHandler {
                    when {
                        state.updateState is UpdateState.Downloading -> Unit
                        state.updateState !is UpdateState.Idle &&
                            state.updateState !is UpdateState.Checking -> viewModel.dismissUpdateDialog()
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
                        onTelemetry = { json -> viewModel.onGameTelemetryJson(json) },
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
                        onClearLogs = { filter -> viewModel.clearLogs(filter) },
                        formatLogsForClipboard = { filter -> viewModel.formatLogsForClipboard(filter) },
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
                        onConfirmExit = { finish() },
                        onCheckUpdate = { viewModel.checkForUpdate(this@MainActivity.applicationContext, manual = true) },
                        onConfirmUpdateDownload = { info ->
                            viewModel.startUpdateDownload(this@MainActivity, info) { doneInfo, apkFile ->
                                handleDownloadedApk(doneInfo, apkFile)
                            }
                        },
                        onCancelUpdateDownload = { viewModel.cancelUpdateDownload() },
                        onOpenInstallPermission = { info, apkFile ->
                            pendingUpdateInfo = info
                            pendingApkFile = apkFile
                            runCatching {
                                installPermissionLauncher.launch(
                                    AppUpdater.buildUnknownSourcesSettingsIntent(this@MainActivity)
                                )
                            }.onFailure { err ->
                                viewModel.setUpdateError(err.message ?: "Не вдалося відкрити налаштування", info)
                            }
                        },
                        onInstallUpdateApk = { info, apkFile ->
                            handleDownloadedApk(info, apkFile)
                        },
                        onDismissUpdateDialog = { viewModel.dismissUpdateDialog() }
                    )
                }
            }
        }
    }

    private fun handleDownloadedApk(info: UpdateInfo, apkFile: File) {
        pendingUpdateInfo = info
        pendingApkFile = apkFile
        if (AppUpdater.canInstallPackages(this)) {
            launchApkInstaller(info, apkFile)
        } else {
            viewModel.markNeedsInstallPermission(info, apkFile)
        }
    }

    private fun launchApkInstaller(info: UpdateInfo, apkFile: File) {
        runCatching {
            viewModel.markReadyToInstall(info, apkFile)
            startActivity(AppUpdater.buildInstallIntent(this, apkFile))
        }.onFailure { err ->
            viewModel.setUpdateError(err.message ?: "Не вдалося відкрити інсталятор", info)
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
        viewModel.startTelemetryPolling(this)
    }

    override fun onPause() {
        viewModel.stopTelemetryPolling()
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
