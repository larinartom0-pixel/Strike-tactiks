package com.example.game

import android.content.Context
import android.os.Build
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.example.BuildConfig
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

enum class GamePhase {
    INITIALIZING,
    LOADING,
    LOBBY,
    PLAYING
}

enum class LogFilter {
    ALL,
    ERR,
    NET,
    INPUT
}

data class LogEntry(
    val id: Long,
    val timestamp: String,
    val level: String,
    val message: String
)

data class GameUiState(
    val phase: GamePhase = GamePhase.INITIALIZING,
    // 0f = top (zoomed out, n=2.35), 1f = bottom (zoomed in, n=0.60); 0.77f ≈ n=1.0
    val zoomPosition: Float = 0.77f,
    val hasSelection: Boolean = false,
    val isPlacing: Boolean = false,
    val selectionCount: Int = 0,
    val isMuted: Boolean = false,
    val showLogger: Boolean = false,
    val logFilter: LogFilter = LogFilter.ALL,
    val logs: List<LogEntry> = emptyList(),
    val errorCount: Int = 0,
    val showExitDialog: Boolean = false,
    val uiScale: Float = 0.64f,
    val updateState: UpdateState = UpdateState.Idle,
    val currentVersionName: String = BuildConfig.VERSION_NAME
)

class GameViewModel : ViewModel() {
    private val _uiState = MutableStateFlow(GameUiState())
    val uiState: StateFlow<GameUiState> = _uiState.asStateFlow()

    private val timeFormat = SimpleDateFormat("HH:mm:ss", Locale.US)
    private var nextLogId = 1L
    private var updateJob: Job? = null

    init {
        addLog("INFO", "App started v${BuildConfig.VERSION_NAME} (${Build.MANUFACTURER} ${Build.MODEL}, Android ${Build.VERSION.RELEASE})")
        if (BuildConfig.ASSET_DOWNLOADER_MODE) {
            addLog("INFO", "ASSET DOWNLOADER MODE: Editor + Test Map only -> Download/StrikeTacticsAssets/")
        }
    }

    fun onPageFinished() {
        addLog("INFO", "WebView loaded /play")
        _uiState.update { state ->
            if (state.phase == GamePhase.INITIALIZING) {
                state.copy(phase = GamePhase.LOADING)
            } else {
                state
            }
        }
    }

    fun onGameStateReported(stateName: String) {
        val nextPhase = when (stateName) {
            "playing" -> GamePhase.PLAYING
            "lobby", "editor" -> GamePhase.LOBBY
            "loading" -> GamePhase.LOADING
            else -> return
        }
        _uiState.update { state ->
            state.copy(
                phase = nextPhase,
                hasSelection = if (nextPhase == GamePhase.PLAYING) state.hasSelection else false,
                isPlacing = if (nextPhase == GamePhase.PLAYING) state.isPlacing else false,
                selectionCount = if (nextPhase == GamePhase.PLAYING) state.selectionCount else 0
            )
        }
    }

    fun onHudStateChanged(hasSelection: Boolean, isPlacing: Boolean, count: Int) {
        _uiState.update {
            it.copy(
                hasSelection = hasSelection,
                isPlacing = isPlacing,
                selectionCount = count
            )
        }
    }

    fun setZoomPosition(pos: Float) {
        _uiState.update { it.copy(zoomPosition = pos.coerceIn(0f, 1f)) }
    }

    fun resetZoom() {
        _uiState.update { it.copy(zoomPosition = 0.77f) }
    }

    fun onUiScaleChanged(scale: Float) {
        _uiState.update { it.copy(uiScale = scale.coerceIn(0.4f, 1.15f)) }
    }

    fun toggleMute() {
        _uiState.update { it.copy(isMuted = !it.isMuted) }
    }

    fun setShowLogger(show: Boolean) {
        _uiState.update { it.copy(showLogger = show) }
    }

    fun setLogFilter(filter: LogFilter) {
        _uiState.update { it.copy(logFilter = filter) }
    }

    fun addLog(level: String, message: String) {
        val normalized = level.uppercase(Locale.US).let {
            when (it) {
                "ERROR", "ERR" -> "ERR"
                "WARN", "WARNING" -> "WARN"
                "NET" -> "NET"
                "INPUT" -> "INPUT"
                else -> "INFO"
            }
        }
        val timestamp = synchronized(timeFormat) { timeFormat.format(Date()) }
        val entry = LogEntry(
            id = nextLogId++,
            timestamp = timestamp,
            level = normalized,
            message = message.take(400)
        )
        _uiState.update { state ->
            val updated = (state.logs + entry).let { list ->
                if (list.size > MAX_LOGS) list.drop(list.size - MAX_LOGS) else list
            }
            state.copy(
                logs = updated,
                errorCount = updated.count { it.level == "ERR" }
            )
        }
    }

    fun clearLogs() {
        _uiState.update { it.copy(logs = emptyList(), errorCount = 0) }
    }

    fun formatLogsForClipboard(): String {
        val header = "=== Strike Tactics Android Log ===\n" +
            "Device: ${Build.MANUFACTURER} ${Build.MODEL} (SDK ${Build.VERSION.SDK_INT})\n" +
            "Phase: ${_uiState.value.phase} | Entries: ${_uiState.value.logs.size}\n\n"
        val body = _uiState.value.logs.joinToString("\n") {
            "[${it.timestamp}] [${it.level}] ${it.message}"
        }
        return header + body
    }

    fun setShowExitDialog(show: Boolean) {
        _uiState.update { it.copy(showExitDialog = show) }
    }

    fun resetForReload() {
        addLog("INFO", "Manual reload requested")
        _uiState.update {
            it.copy(
                phase = GamePhase.INITIALIZING,
                zoomPosition = 0.77f,
                hasSelection = false,
                isPlacing = false,
                selectionCount = 0
            )
        }
    }

    fun checkForUpdate(context: Context? = null, manual: Boolean = false) {
        val cur = _uiState.value.updateState
        if (cur is UpdateState.Checking || cur is UpdateState.Downloading) return
        val currentVersion = _uiState.value.currentVersionName
        val appContext = context?.applicationContext
        _uiState.update { it.copy(updateState = UpdateState.Checking) }
        addLog("INFO", "Checking GitHub updates (current v$currentVersion)")
        viewModelScope.launch {
            try {
                val info = AppUpdater.checkForUpdate(currentVersion, appContext)
                if (info != null) {
                    val deltaNote = info.deltaPatch?.let {
                        " [delta ${it.patchSizeBytes} B vs full ${info.apkSizeBytes} B]"
                    } ?: " [full APK]"
                    addLog("INFO", "Update available: v${info.versionName} (${info.apkName})$deltaNote")
                    _uiState.update { it.copy(updateState = UpdateState.Available(info)) }
                } else {
                    addLog("INFO", "App is up to date (v$currentVersion)")
                    _uiState.update {
                        it.copy(
                            updateState = if (manual) {
                                UpdateState.UpToDate(currentVersion)
                            } else {
                                UpdateState.Idle
                            }
                        )
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                val isOffline = e is java.net.UnknownHostException ||
                    e is java.net.ConnectException ||
                    e is java.net.SocketTimeoutException
                if (manual) {
                    val msg = if (isOffline) {
                        "Немає підключення до інтернету"
                    } else {
                        e.message ?: "Помилка мережі"
                    }
                    addLog("WARN", "Update check failed: $msg")
                    _uiState.update { it.copy(updateState = UpdateState.Error(msg)) }
                } else {
                    if (!isOffline) {
                        addLog("INFO", "Update check skipped: ${e.message ?: "network"}")
                    }
                    _uiState.update { it.copy(updateState = UpdateState.Idle) }
                }
            }
        }
    }

    fun startUpdateDownload(
        context: Context,
        info: UpdateInfo,
        onDownloaded: (UpdateInfo, File) -> Unit
    ) {
        val appContext = context.applicationContext
        updateJob?.cancel()
        val initialPhase = if (info.deltaPatch != null) {
            UpdateTransferPhase.DOWNLOADING_DELTA
        } else {
            UpdateTransferPhase.DOWNLOADING_FULL
        }
        val initialTotal = info.deltaPatch?.patchSizeBytes ?: info.apkSizeBytes
        _uiState.update {
            it.copy(
                updateState = UpdateState.Downloading(
                    info = info,
                    phase = initialPhase,
                    progress = 0f,
                    downloadedBytes = 0L,
                    totalBytes = initialTotal
                )
            )
        }
        addLog("INFO", "Starting update v${info.versionName} (${initialPhase.name})")
        updateJob = viewModelScope.launch {
            try {
                val apkFile = AppUpdater.downloadAndPrepareApk(
                    context = appContext,
                    info = info,
                    onPhaseChanged = { phase ->
                        _uiState.update { state ->
                            val cur = state.updateState
                            if (cur is UpdateState.Downloading) {
                                state.copy(updateState = cur.copy(phase = phase))
                            } else {
                                state
                            }
                        }
                    },
                    onProgress = { progress, downloaded, total ->
                        _uiState.update { state ->
                            val cur = state.updateState
                            if (cur is UpdateState.Downloading) {
                                state.copy(
                                    updateState = cur.copy(
                                        progress = progress,
                                        downloadedBytes = downloaded,
                                        totalBytes = total
                                    )
                                )
                            } else {
                                state
                            }
                        }
                    },
                    onLog = { level, msg -> addLog(level, msg) }
                )
                addLog("INFO", "Update APK ready (${apkFile.length()} bytes)")
                onDownloaded(info, apkFile)
            } catch (_: CancellationException) {
                addLog("INFO", "Update download cancelled")
                _uiState.update { it.copy(updateState = UpdateState.Idle) }
            } catch (e: Exception) {
                val msg = e.message ?: "Не вдалося завантажити APK"
                addLog("ERR", "Update download failed: $msg")
                _uiState.update { it.copy(updateState = UpdateState.Error(msg, info)) }
            }
        }
    }

    fun cancelUpdateDownload() {
        updateJob?.cancel()
        updateJob = null
        _uiState.update { it.copy(updateState = UpdateState.Idle) }
    }

    fun dismissUpdateDialog() {
        if (_uiState.value.updateState is UpdateState.Downloading) return
        _uiState.update { it.copy(updateState = UpdateState.Idle) }
    }

    fun markNeedsInstallPermission(info: UpdateInfo, apkFile: File) {
        _uiState.update { it.copy(updateState = UpdateState.NeedsPermission(info, apkFile)) }
    }

    fun markReadyToInstall(info: UpdateInfo, apkFile: File) {
        _uiState.update { it.copy(updateState = UpdateState.ReadyToInstall(info, apkFile)) }
    }

    fun setUpdateError(message: String, info: UpdateInfo? = null) {
        addLog("ERR", "Update install failed: $message")
        _uiState.update { it.copy(updateState = UpdateState.Error(message, info)) }
    }

    companion object {
        private const val MAX_LOGS = 450
    }
}
