package com.example.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.DeleteOutline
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
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.example.R
import com.example.game.LogEntry
import com.example.game.LogFilter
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

@Composable
fun LoggerDialog(
    logs: List<LogEntry>,
    filter: LogFilter,
    onSelectFilter: (LogFilter) -> Unit,
    onClear: () -> Unit,
    onDismiss: () -> Unit,
    formatForClipboard: () -> String
) {
    val context = LocalContext.current
    val filtered = when (filter) {
        LogFilter.ALL -> logs
        LogFilter.ERR -> logs.filter { it.level == "ERR" || it.level == "WARN" }
        LogFilter.NET -> logs.filter { it.level == "NET" }
        LogFilter.INPUT -> logs.filter { it.level == "INPUT" }
    }
    val listState = rememberLazyListState()

    LaunchedEffect(filtered.size) {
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
                .fillMaxWidth(0.92f)
                .fillMaxHeight(0.86f),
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
                        text = stringResource(R.string.logger_title),
                        style = MaterialTheme.typography.titleMedium,
                        color = TacticalText,
                        modifier = Modifier.weight(1f)
                    )
                    IconButton(
                        onClick = {
                            val cb = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                            cb.setPrimaryClip(ClipData.newPlainText("StrikeTacticsLog", formatForClipboard()))
                            Toast.makeText(
                                context,
                                context.getString(R.string.logger_copied),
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
                        onClick = onClear,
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
                        .padding(horizontal = 12.dp, vertical = 4.dp)
                ) {
                    FilterChipBox(
                        label = "${stringResource(R.string.filter_all)} (${logs.size})",
                        active = filter == LogFilter.ALL,
                        onClick = { onSelectFilter(LogFilter.ALL) }
                    )
                    FilterChipBox(
                        label = "${stringResource(R.string.filter_err)} (${logs.count { it.level == "ERR" || it.level == "WARN" }})",
                        active = filter == LogFilter.ERR,
                        accent = DangerRed,
                        onClick = { onSelectFilter(LogFilter.ERR) }
                    )
                    FilterChipBox(
                        label = stringResource(R.string.filter_net),
                        active = filter == LogFilter.NET,
                        accent = PanEmerald,
                        onClick = { onSelectFilter(LogFilter.NET) }
                    )
                    FilterChipBox(
                        label = stringResource(R.string.filter_input),
                        active = filter == LogFilter.INPUT,
                        accent = OrderAmber,
                        onClick = { onSelectFilter(LogFilter.INPUT) }
                    )
                }

                // Log lines
                if (filtered.isEmpty()) {
                    Box(
                        contentAlignment = Alignment.Center,
                        modifier = Modifier
                            .fillMaxWidth()
                            .weight(1f)
                    ) {
                        Text(
                            text = stringResource(R.string.logger_empty),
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
                                "ERR" -> DangerRed
                                "WARN" -> OrderAmber
                                "NET" -> PanEmerald
                                "INPUT" -> ElectricCyan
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
private fun FilterChipBox(
    label: String,
    active: Boolean,
    accent: Color = ElectricCyan,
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
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall,
            color = if (active) accent else TacticalTextMuted,
            maxLines = 1
        )
    }
}
