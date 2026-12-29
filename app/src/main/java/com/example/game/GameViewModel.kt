package com.example.game

import android.content.Context
import android.os.Build
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.example.BuildConfig
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import org.json.JSONObject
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
    INPUT,
    PERF
}

data class GamePerfSnapshot(
    val inGame: Boolean = false,
    val fps: Int = 0,
    val rafFps: Int = 0,
    val maxFrameMs: Float = 0f,
    val avgFrameMs: Float = 0f,
    val spikes80: Int = 0,
    val matchSec: Int = 0,
    val jsUsedMb: Float = -1f,
    val jsTotalMb: Float = -1f,
    val jsLimitMb: Float = -1f,
    val unitsTotal: Int = 0,
    val unitsPlayer: Int = 0,
    val unitsEnemy: Int = 0,
    val droids: Int = 0,
    val droidsMining: Int = 0,
    val droidsReturning: Int = 0,
    val droidsBuilding: Int = 0,
    val droidsIdle: Int = 0,
    val vehicles: Int = 0,
    val aircraft: Int = 0,
    val buildings: Int = 0,
    val pathBusy: Int = 0,
    val tweensActive: Int = 0,
    val tweensPending: Int = 0,
    val timersActive: Int = 0,
    val lockedTiles: Int = 0,
    val resourcesLeft: Int = 0,
    val enemyMapKeys: Int = 0,
    val gridW: Int = 0,
    val gridH: Int = 0,
    val zoom: Float = 1f,
    val canvasW: Int = 0,
    val canvasH: Int = 0,
    val viewW: Int = 0,
    val viewH: Int = 0,
    val rendererRes: Float = 1f,
    val rendererType: String = "",
    val dpr: Float = 1f,
    val shadowsOn: Boolean = true,
    val tweensTree: Int = 0,
    val tweensBop: Int = 0,
    val tweensOther: Int = 0,
    val particles: Int = 0,
    val corpsesOn: Int = 0
)

data class TelemetrySnapshot(
    val device: DeviceTelemetry = DeviceTelemetry(),
    val game: GamePerfSnapshot = GamePerfSnapshot(),
    val updatedAt: String = ""
)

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
    val perfLogs: List<LogEntry> = emptyList(),
    val telemetry: TelemetrySnapshot = TelemetrySnapshot(),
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
    private var telemetryJob: Job? = null
    private val telemetryCollector = TelemetryCollector()
    private var lastPeriodicPerfLogMs = 0L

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

    fun startTelemetryPolling(context: Context) {
        if (telemetryJob?.isActive == true) return
        val appContext = context.applicationContext
        telemetryJob = viewModelScope.launch(Dispatchers.Default) {
            while (isActive) {
                val dev = telemetryCollector.sample(appContext)
                val ts = synchronized(timeFormat) { timeFormat.format(Date()) }
                _uiState.update { state ->
                    state.copy(
                        telemetry = state.telemetry.copy(
                            device = dev,
                            updatedAt = ts
                        )
                    )
                }
                delay(2500L)
            }
        }
    }

    fun stopTelemetryPolling() {
        telemetryJob?.cancel()
        telemetryJob = null
    }

    fun onGameTelemetryJson(rawJson: String) {
        try {
            val obj = JSONObject(rawJson)
            val game = GamePerfSnapshot(
                inGame = obj.optBoolean("inGame", false),
                fps = obj.optInt("fps", 0),
                rafFps = obj.optInt("rafFps", 0),
                maxFrameMs = obj.optDouble("maxFrameMs", 0.0).toFloat(),
                avgFrameMs = obj.optDouble("avgFrameMs", 0.0).toFloat(),
                spikes80 = obj.optInt("spikes80", 0),
                matchSec = obj.optInt("matchSec", 0),
                jsUsedMb = obj.optDouble("jsUsedMb", -1.0).toFloat(),
                jsTotalMb = obj.optDouble("jsTotalMb", -1.0).toFloat(),
                jsLimitMb = obj.optDouble("jsLimitMb", -1.0).toFloat(),
                unitsTotal = obj.optInt("unitsTotal", 0),
                unitsPlayer = obj.optInt("unitsPlayer", 0),
                unitsEnemy = obj.optInt("unitsEnemy", 0),
                droids = obj.optInt("droids", 0),
                droidsMining = obj.optInt("droidsMining", 0),
                droidsReturning = obj.optInt("droidsReturning", 0),
                droidsBuilding = obj.optInt("droidsBuilding", 0),
                droidsIdle = obj.optInt("droidsIdle", 0),
                vehicles = obj.optInt("vehicles", 0),
                aircraft = obj.optInt("aircraft", 0),
                buildings = obj.optInt("buildings", 0),
                pathBusy = obj.optInt("pathBusy", 0),
                tweensActive = obj.optInt("tweensActive", 0),
                tweensPending = obj.optInt("tweensPending", 0),
                timersActive = obj.optInt("timersActive", 0),
                lockedTiles = obj.optInt("lockedTiles", 0),
                resourcesLeft = obj.optInt("resourcesLeft", 0),
                enemyMapKeys = obj.optInt("enemyMapKeys", 0),
                gridW = obj.optInt("gridW", 0),
                gridH = obj.optInt("gridH", 0),
                zoom = obj.optDouble("zoom", 1.0).toFloat(),
                canvasW = obj.optInt("canvasW", 0),
                canvasH = obj.optInt("canvasH", 0),
                viewW = obj.optInt("viewW", 0),
                viewH = obj.optInt("viewH", 0),
                rendererRes = obj.optDouble("rendererRes", 1.0).toFloat(),
                rendererType = obj.optString("rendererType", ""),
                dpr = obj.optDouble("dpr", 1.0).toFloat(),
                shadowsOn = obj.optBoolean("shadowsOn", true),
                tweensTree = obj.optInt("tweensTree", 0),
                tweensBop = obj.optInt("tweensBop", 0),
                tweensOther = obj.optInt("tweensOther", 0),
                particles = obj.optInt("particles", 0),
                corpsesOn = obj.optInt("corpsesOn", 0)
            )
            val isSpike = obj.optBoolean("spike", false)
            val spikeMs = obj.optInt("spikeMs", 0)
            val nowMs = System.currentTimeMillis()
            val ts = synchronized(timeFormat) { timeFormat.format(Date()) }
            val dev = _uiState.value.telemetry.device

            _uiState.update { state ->
                state.copy(
                    telemetry = state.telemetry.copy(
                        game = game,
                        updatedAt = ts
                    )
                )
            }

            if (isSpike) {
                addPerfLog(
                    "SPIKE",
                    "${formatMatchTime(game.matchSec)} FREEZE ${spikeMs}ms | FPS=${game.fps} | " +
                        "RAM=${dev.usedRamMb}/${dev.totalRamMb}MB PSS=${"%.0f".format(Locale.US, dev.processPssMb)}MB " +
                        "JS=${formatJsMb(game.jsUsedMb)} | CPU=${"%.0f".format(Locale.US, dev.cpuLoadPct)}% " +
                        "T=${formatTemp(dev.batteryTempC)}/${dev.thermalStatus} | " +
                        "Units=${game.unitsTotal}(P${game.unitsPlayer}/E${game.unitsEnemy}) " +
                        "D=${game.droids}(m${game.droidsMining}/r${game.droidsReturning}/b${game.droidsBuilding}) " +
                        "V=${game.vehicles} A=${game.aircraft} B=${game.buildings} | " +
                        "Tw=${game.tweensActive}(t${game.tweensTree}/b${game.tweensBop}/o${game.tweensOther}) " +
                        "Ptc=${game.particles} Tm=${game.timersActive} " +
                        "Path=${game.pathBusy} Lock=${game.lockedTiles} " +
                        "Cvs=${game.canvasW}x${game.canvasH}@${"%.2f".format(Locale.US, game.rendererRes)}"
                )
            } else if (game.inGame && (nowMs - lastPeriodicPerfLogMs) >= 10_000L) {
                lastPeriodicPerfLogMs = nowMs
                addPerfLog(
                    "PERF",
                    "${formatMatchTime(game.matchSec)} FPS=${game.fps}/${game.rafFps} max=${"%.0f".format(Locale.US, game.maxFrameMs)}ms " +
                        "sp80=${game.spikes80} | RAM=${dev.usedRamMb}/${dev.totalRamMb}MB " +
                        "PSS=${"%.0f".format(Locale.US, dev.processPssMb)}MB Nat=${"%.0f".format(Locale.US, dev.nativeHeapMb)}MB " +
                        "JS=${formatJsMb(game.jsUsedMb)} | CPU=${"%.0f".format(Locale.US, dev.cpuLoadPct)}% " +
                        "Bat=${dev.batteryPct}% ${formatTemp(dev.batteryTempC)} ${dev.thermalStatus} | " +
                        "U=${game.unitsTotal}(D${game.droids}/V${game.vehicles}/A${game.aircraft}/B${game.buildings}) " +
                        "Tw=${game.tweensActive}(t${game.tweensTree}/b${game.tweensBop}) Ptc=${game.particles} " +
                        "Cvs=${game.canvasW}x${game.canvasH}@${"%.2f".format(Locale.US, game.rendererRes)}/${game.rendererType} " +
                        "Sh=${if (game.shadowsOn) "1" else "0"} Res=${game.resourcesLeft}"
                )
            }
        } catch (_: Exception) {
        }
    }

    private fun addPerfLog(level: String, message: String) {
        val timestamp = synchronized(timeFormat) { timeFormat.format(Date()) }
        val entry = LogEntry(
            id = nextLogId++,
            timestamp = timestamp,
            level = level,
            message = message.take(500)
        )
        _uiState.update { state ->
            val updated = (state.perfLogs + entry).let { list ->
                if (list.size > MAX_PERF_LOGS) list.drop(list.size - MAX_PERF_LOGS) else list
            }
            state.copy(perfLogs = updated)
        }
    }

    fun clearLogs(filter: LogFilter = _uiState.value.logFilter) {
        _uiState.update { state ->
            when (filter) {
                LogFilter.ALL -> state.copy(logs = emptyList(), perfLogs = emptyList(), errorCount = 0)
                LogFilter.PERF -> state.copy(perfLogs = emptyList())
                LogFilter.ERR -> {
                    val kept = state.logs.filterNot { it.level == "ERR" || it.level == "WARN" }
                    state.copy(logs = kept, errorCount = kept.count { it.level == "ERR" })
                }
                LogFilter.NET -> state.copy(logs = state.logs.filterNot { it.level == "NET" })
                LogFilter.INPUT -> state.copy(logs = state.logs.filterNot { it.level == "INPUT" })
            }
        }
    }

    fun logsForFilter(filter: LogFilter): List<LogEntry> {
        val state = _uiState.value
        return when (filter) {
            LogFilter.ALL -> state.logs
            LogFilter.ERR -> state.logs.filter { it.level == "ERR" || it.level == "WARN" }
            LogFilter.NET -> state.logs.filter { it.level == "NET" }
            LogFilter.INPUT -> state.logs.filter { it.level == "INPUT" }
            LogFilter.PERF -> state.perfLogs
        }
    }

    fun formatLogsForClipboard(filter: LogFilter = _uiState.value.logFilter): Pair<String, Int> {
        val state = _uiState.value
        val entries = logsForFilter(filter)
        val header = buildString {
            append("=== Strike Tactics Android Log [${filter.name}] ===\n")
            append("Device: ${Build.MANUFACTURER} ${Build.MODEL} (SDK ${Build.VERSION.SDK_INT})\n")
            append("Phase: ${state.phase} | Entries: ${entries.size}\n")
            if (filter == LogFilter.PERF) {
                val d = state.telemetry.device
                val g = state.telemetry.game
                append("\n--- Live Telemetry (${state.telemetry.updatedAt.ifEmpty { "n/a" }}) ---\n")
                append("RAM: ${d.usedRamMb}/${d.totalRamMb} MB (avail ${d.availRamMb} MB, low=${d.lowMemory})\n")
                append("Process PSS: ${"%.1f".format(Locale.US, d.processPssMb)} MB | JavaHeap: ${"%.1f".format(Locale.US, d.javaHeapUsedMb)}/${"%.0f".format(Locale.US, d.javaHeapMaxMb)} MB | NativeHeap: ${"%.1f".format(Locale.US, d.nativeHeapMb)} MB\n")
                append("JS Heap: ${formatJsMb(g.jsUsedMb)} / ${formatJsMb(g.jsTotalMb)} (limit ${formatJsMb(g.jsLimitMb)})\n")
                append("CPU: ${"%.1f".format(Locale.US, d.cpuLoadPct)}% | Battery: ${d.batteryPct}% (${formatTemp(d.batteryTempC)}) | Thermal: ${d.thermalStatus}\n")
                append("Match: ${formatMatchTime(g.matchSec)} | FPS: ${g.fps} (rAF ${g.rafFps}) | Avg: ${g.avgFrameMs}ms | Max: ${g.maxFrameMs}ms | Spikes>80ms: ${g.spikes80}\n")
                append("Units: ${g.unitsTotal} (Player ${g.unitsPlayer}, Enemy/AI ${g.unitsEnemy}) | Veh=${g.vehicles}, Air=${g.aircraft}, Bldg=${g.buildings}\n")
                append("Workers: ${g.droids} (mine=${g.droidsMining}, return=${g.droidsReturning}, build=${g.droidsBuilding}, idle=${g.droidsIdle})\n")
                append("Engine: Tweens=${g.tweensActive}(+${g.tweensPending}; tree=${g.tweensTree}, bop=${g.tweensBop}, oth=${g.tweensOther}), Particles=${g.particles}, Corpses=${g.corpsesOn}, Timers=${g.timersActive}, PathBusy=${g.pathBusy}, LockedTiles=${g.lockedTiles}, Res=${g.resourcesLeft}, Grid=${g.gridW}x${g.gridH}, Zoom=${"%.2f".format(Locale.US, g.zoom)}\n")
                append("Render: ${g.rendererType} canvas=${g.canvasW}x${g.canvasH} view=${g.viewW}x${g.viewH} res=${"%.2f".format(Locale.US, g.rendererRes)} dpr=${"%.2f".format(Locale.US, g.dpr)} shadows=${g.shadowsOn}\n")
            }
            append("\n")
        }
        val body = entries.joinToString("\n") {
            "[${it.timestamp}] [${it.level}] ${it.message}"
        }
        return (header + body) to entries.size
    }

    private fun formatMatchTime(sec: Int): String {
        val m = sec / 60
        val s = sec % 60
        return "%02d:%02d".format(Locale.US, m, s)
    }

    private fun formatJsMb(mb: Float): String =
        if (mb >= 0f) "${"%.1f".format(Locale.US, mb)}MB" else "N/A"

    private fun formatTemp(c: Float): String =
        if (c >= 0f) "${"%.1f".format(Locale.US, c)}°C" else "N/A"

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
        private const val MAX_PERF_LOGS = 250
    }
}
