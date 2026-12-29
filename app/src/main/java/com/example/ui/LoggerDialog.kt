package com.example.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material.icons.filled.Memory
import androidx.compose.material.icons.filled.Speed
import androidx.compose.material.icons.filled.Terminal
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.example.R
import com.example.game.LogEntry
import com.example.game.LogFilter
import com.example.game.TelemetrySnapshot
import com.example.ui.theme.CyanMuted
import com.example.ui.theme.DangerRed
import com.example.ui.theme.ElectricCyan
import com.example.ui.theme.HairlineBorder
import com.example.ui.theme.OrderAmber
import com.example.ui.theme.PanEmerald
import com.example.ui.theme.PanelNavySolid
import com.example.ui.theme.TacticalText
import com.example.ui.theme.TacticalTextMuted
import com.example.ui.theme.VoidNavy
import java.util.Locale

@Composable
fun LoggerDialog(
    logs: List<LogEntry>,
    perfLogs: List<LogEntry>,
    telemetry: TelemetrySnapshot,
    filter: LogFilter,
    onSelectFilter: (LogFilter) -> Unit,
    onClear: (LogFilter) -> Unit,
    onDismiss: () -> Unit,
    formatForClipboard: (LogFilter) -> Pair<String, Int>
) {
    val context = LocalContext.current
    val filtered = when (filter) {
        LogFilter.ALL -> logs
        LogFilter.ERR -> logs.filter { it.level == "ERR" || it.level == "WARN" }
        LogFilter.NET -> logs.filter { it.level == "NET" }
        LogFilter.INPUT -> logs.filter { it.level == "INPUT" }
        LogFilter.PERF -> perfLogs
    }
    val errWarnCount = logs.count { it.level == "ERR" || it.level == "WARN" }
    val netCount = logs.count { it.level == "NET" }
    val inputCount = logs.count { it.level == "INPUT" }
    val listState = rememberLazyListState()

    LaunchedEffect(filter, filtered.size) {
        if (filtered.isNotEmpty()) {
            listState.scrollToItem(filtered.lastIndex)
        }
    }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            modifier = Modifier
                .fillMaxWidth(0.94f)
                .fillMaxHeight(0.88f),
            shape = RoundedCornerShape(4.dp),
            color = PanelNavySolid,
            border = BorderStroke(1.dp, ElectricCyan.copy(alpha = 0.55f))
        ) {
            Column(modifier = Modifier.fillMaxSize()) {
                // Header
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(VoidNavy)
                        .padding(horizontal = 12.dp, vertical = 4.dp)
                ) {
                    Icon(
                        imageVector = Icons.Filled.Terminal,
                        contentDescription = null,
                        tint = ElectricCyan,
                        modifier = Modifier.size(18.dp)
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                        text = "${stringResource(R.string.logger_title)}  •  ${filter.name}",
                        style = MaterialTheme.typography.titleMedium,
                        color = TacticalText,
                        modifier = Modifier.weight(1f)
                    )
                    IconButton(
                        onClick = {
                            val (payload, count) = formatForClipboard(filter)
                            val cb = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                            cb.setPrimaryClip(ClipData.newPlainText("StrikeTacticsLog_${filter.name}", payload))
                            Toast.makeText(
                                context,
                                context.getString(R.string.logger_copied_tab, filter.name, count),
                                Toast.LENGTH_SHORT
                            ).show()
                        },
                        modifier = Modifier.testTag("logger_copy_button")
                    ) {
                        Icon(
                            imageVector = Icons.Filled.ContentCopy,
                            contentDescription = stringResource(R.string.logger_copy),
                            tint = ElectricCyan,
                            modifier = Modifier.size(19.dp)
                        )
                    }
                    IconButton(
                        onClick = {
                            onClear(filter)
                            Toast.makeText(
                                context,
                                context.getString(R.string.logger_cleared_tab, filter.name),
                                Toast.LENGTH_SHORT
                            ).show()
                        },
                        modifier = Modifier.testTag("logger_clear_button")
                    ) {
                        Icon(
                            imageVector = Icons.Filled.DeleteOutline,
                            contentDescription = stringResource(R.string.logger_clear),
                            tint = OrderAmber,
                            modifier = Modifier.size(20.dp)
                        )
                    }
                    IconButton(
                        onClick = onDismiss,
                        modifier = Modifier.testTag("logger_close_button")
                    ) {
                        Icon(
                            imageVector = Icons.Filled.Close,
                            contentDescription = stringResource(R.string.logger_close),
                            tint = TacticalTextMuted,
                            modifier = Modifier.size(20.dp)
                        )
                    }
                }

                // Filter bar
                Row(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(Color(0xFF0C1320))
                        .horizontalScroll(rememberScrollState())
                        .padding(horizontal = 12.dp, vertical = 4.dp)
                ) {
                    FilterChipBox(
                        label = "${stringResource(R.string.filter_all)} (${logs.size})",
                        active = filter == LogFilter.ALL,
                        testTag = "logger_tab_all",
                        onClick = { onSelectFilter(LogFilter.ALL) }
                    )
                    FilterChipBox(
                        label = "${stringResource(R.string.filter_err)} ($errWarnCount)",
                        active = filter == LogFilter.ERR,
                        accent = DangerRed,
                        testTag = "logger_tab_err",
                        onClick = { onSelectFilter(LogFilter.ERR) }
                    )
                    FilterChipBox(
                        label = "${stringResource(R.string.filter_net)} ($netCount)",
                        active = filter == LogFilter.NET,
                        accent = PanEmerald,
                        testTag = "logger_tab_net",
                        onClick = { onSelectFilter(LogFilter.NET) }
                    )
                    FilterChipBox(
                        label = "${stringResource(R.string.filter_input)} ($inputCount)",
                        active = filter == LogFilter.INPUT,
                        accent = OrderAmber,
                        testTag = "logger_tab_input",
                        onClick = { onSelectFilter(LogFilter.INPUT) }
                    )
                    FilterChipBox(
                        label = "${stringResource(R.string.filter_perf)} (${perfLogs.size})",
                        active = filter == LogFilter.PERF,
                        accent = Color(0xFF6EC4FF),
                        testTag = "logger_tab_perf",
                        onClick = { onSelectFilter(LogFilter.PERF) }
                    )
                }

                if (filter == LogFilter.PERF) {
                    TelemetryDashboard(
                        telemetry = telemetry,
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 10.dp, vertical = 6.dp)
                    )
                }

                // Log lines
                if (filtered.isEmpty()) {
                    Box(
                        contentAlignment = Alignment.Center,
                        modifier = Modifier
                            .fillMaxWidth()
                            .weight(1f)
                            .padding(horizontal = 16.dp)
                    ) {
                        Text(
                            text = stringResource(
                                if (filter == LogFilter.PERF) R.string.perf_empty_timeline
                                else R.string.logger_empty
                            ),
                            style = MaterialTheme.typography.bodyMedium,
                            color = TacticalTextMuted
                        )
                    }
                } else {
                    LazyColumn(
                        state = listState,
                        modifier = Modifier
                            .fillMaxWidth()
                            .weight(1f)
                            .padding(horizontal = 10.dp, vertical = 6.dp),
                        verticalArrangement = Arrangement.spacedBy(3.dp)
                    ) {
                        items(filtered, key = { it.id }) { entry ->
                            val color = when (entry.level) {
                                "ERR", "SPIKE" -> DangerRed
                                "WARN" -> OrderAmber
                                "NET" -> PanEmerald
                                "INPUT", "PERF" -> ElectricCyan
                                else -> TacticalTextMuted
                            }
                            Text(
                                text = "[${entry.timestamp}] [${entry.level}] ${entry.message}",
                                style = MaterialTheme.typography.labelSmall.copy(
                                    fontSize = 11.sp,
                                    lineHeight = 14.sp
                                ),
                                color = color
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun TelemetryDashboard(
    telemetry: TelemetrySnapshot,
    modifier: Modifier = Modifier
) {
    val d = telemetry.device
    val g = telemetry.game
    val ramPct = if (d.totalRamMb > 0) (d.usedRamMb * 100f / d.totalRamMb) else 0f
    val ramColor = when {
        d.lowMemory || ramPct >= 88f -> DangerRed
        ramPct >= 75f -> OrderAmber
        else -> PanEmerald
    }
    val fpsColor = when {
        g.maxFrameMs >= 120f || (g.inGame && g.fps in 1..22) -> DangerRed
        g.maxFrameMs >= 60f || (g.inGame && g.fps in 23..40) -> OrderAmber
        else -> PanEmerald
    }
    val thermalColor = when (d.thermalStatus) {
        "SEVERE", "CRIT", "EMERG", "SHUTDOWN" -> DangerRed
        "MOD", "LIGHT" -> OrderAmber
        else -> PanEmerald
    }
    val jsText = if (g.jsUsedMb >= 0f) {
        "JS ${"%.0f".format(Locale.US, g.jsUsedMb)}/${"%.0f".format(Locale.US, g.jsTotalMb)}MB"
    } else {
        "JS N/A"
    }
    val tempText = if (d.batteryTempC >= 0f) "${"%.1f".format(Locale.US, d.batteryTempC)}°C" else "N/A"
    val matchTime = "%02d:%02d".format(Locale.US, g.matchSec / 60, g.matchSec % 60)

    Column(
        verticalArrangement = Arrangement.spacedBy(6.dp),
        modifier = modifier
            .clip(RoundedCornerShape(3.dp))
            .background(Color(0xFF0A111D))
            .border(1.dp, HairlineBorder, RoundedCornerShape(3.dp))
            .padding(8.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            // Phone section
            Column(
                verticalArrangement = Arrangement.spacedBy(3.dp),
                modifier = Modifier.weight(1f)
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(
                        imageVector = Icons.Filled.Memory,
                        contentDescription = null,
                        tint = ElectricCyan,
                        modifier = Modifier.size(14.dp)
                    )
                    Spacer(modifier = Modifier.width(4.dp))
                    Text(
                        text = stringResource(R.string.perf_phone_title),
                        style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.Bold),
                        color = ElectricCyan
                    )
                }
                MetricLine(
                    label = stringResource(R.string.perf_ram_label),
                    value = "${d.usedRamMb}/${d.totalRamMb} MB (${"%.0f".format(Locale.US, ramPct)}%)  вільно ${d.availRamMb} MB",
                    valueColor = ramColor
                )
                MetricLine(
                    label = stringResource(R.string.perf_heap_label),
                    value = "PSS ${"%.0f".format(Locale.US, d.processPssMb)}MB • Nat ${"%.0f".format(Locale.US, d.nativeHeapMb)}MB • $jsText",
                    valueColor = TacticalText
                )
                MetricLine(
                    label = stringResource(R.string.perf_cpu_label),
                    value = "CPU ${"%.1f".format(Locale.US, d.cpuLoadPct)}% • ${d.batteryPct}% • $tempText • ${d.thermalStatus}",
                    valueColor = thermalColor
                )
            }

            // Game section
            Column(
                verticalArrangement = Arrangement.spacedBy(3.dp),
                modifier = Modifier.weight(1f)
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(
                        imageVector = Icons.Filled.Speed,
                        contentDescription = null,
                        tint = OrderAmber,
                        modifier = Modifier.size(14.dp)
                    )
                    Spacer(modifier = Modifier.width(4.dp))
                    Text(
                        text = "${stringResource(R.string.perf_game_title)}  ($matchTime)",
                        style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.Bold),
                        color = OrderAmber
                    )
                    Spacer(modifier = Modifier.weight(1f))
                    if (telemetry.updatedAt.isNotEmpty()) {
                        Text(
                            text = stringResource(R.string.perf_updated_label, telemetry.updatedAt),
                            style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp),
                            color = TacticalTextMuted
                        )
                    }
                }
                MetricLine(
                    label = stringResource(R.string.perf_fps_label),
                    value = "FPS ${g.fps} (rAF ${g.rafFps}) • avg ${"%.1f".format(Locale.US, g.avgFrameMs)}ms • max ${"%.0f".format(Locale.US, g.maxFrameMs)}ms • >80ms:${g.spikes80}",
                    valueColor = fpsColor
                )
                MetricLine(
                    label = stringResource(R.string.perf_units_label),
                    value = "${g.unitsTotal} (мої ${g.unitsPlayer} / AI ${g.unitsEnemy}) • V:${g.vehicles} A:${g.aircraft} B:${g.buildings} • Res:${g.resourcesLeft}",
                    valueColor = TacticalText
                )
                MetricLine(
                    label = stringResource(R.string.perf_workers_label),
                    value = "${g.droids} (доб:${g.droidsMining} везе:${g.droidsReturning} буд:${g.droidsBuilding} віл:${g.droidsIdle})",
                    valueColor = TacticalText
                )
                MetricLine(
                    label = stringResource(R.string.perf_engine_label),
                    value = "Tw:${g.tweensActive}(t${g.tweensTree}/b${g.tweensBop}) Ptc:${g.particles} Tm:${g.timersActive} Path:${g.pathBusy} • ${g.rendererType} ${g.canvasW}x${g.canvasH}@${"%.2f".format(Locale.US, g.rendererRes)} Sh:${if (g.shadowsOn) "ON" else "OFF"} z=${"%.2f".format(Locale.US, g.zoom)}",
                    valueColor = if (g.tweensActive > 150) DangerRed else TacticalText
                )
            }
        }
    }
}

@Composable
private fun MetricLine(
    label: String,
    value: String,
    valueColor: Color
) {
    Text(
        text = "$label: $value",
        style = MaterialTheme.typography.labelSmall.copy(
            fontSize = 10.5.sp,
            lineHeight = 13.sp
        ),
        color = valueColor,
        maxLines = 2
    )
}

@Composable
private fun FilterChipBox(
    label: String,
    active: Boolean,
    accent: Color = ElectricCyan,
    testTag: String,
    onClick: () -> Unit
) {
    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .minimumInteractiveComponentSize()
            .height(34.dp)
            .clip(RoundedCornerShape(2.dp))
            .background(if (active) CyanMuted.copy(alpha = 0.25f) else Color.Transparent)
            .border(1.dp, if (active) accent else HairlineBorder, RoundedCornerShape(2.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp)
            .testTag(testTag)
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall,
            color = if (active) accent else TacticalTextMuted,
            maxLines = 1
        )
    }
}
