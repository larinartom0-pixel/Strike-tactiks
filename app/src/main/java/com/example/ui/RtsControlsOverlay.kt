package com.example.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Deselect
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Remove
import androidx.compose.material.icons.filled.SystemUpdateAlt
import androidx.compose.material.icons.filled.Terminal
import androidx.compose.material.icons.filled.VolumeOff
import androidx.compose.material.icons.filled.VolumeUp
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.R
import com.example.game.GamePhase
import com.example.game.GameUiState
import com.example.game.LogFilter
import com.example.game.UpdateInfo
import com.example.game.UpdateState
import java.io.File
import com.example.ui.theme.AmberMuted
import com.example.ui.theme.CyanMuted
import com.example.ui.theme.DangerRed
import com.example.ui.theme.ElectricCyan
import com.example.ui.theme.HairlineBorder
import com.example.ui.theme.OrderAmber
import com.example.ui.theme.PanelNavy
import com.example.ui.theme.PanelNavySolid
import com.example.ui.theme.TacticalText
import com.example.ui.theme.TacticalTextMuted
import com.example.ui.theme.VoidNavy
import kotlin.math.roundToInt

// Strike Tactics authentic dark gunmetal styling (sharp 2-3dp bevels, silver-blue steel, muted gold)
private val StrikePanelBg = Color(0xD90A0F17)
private val StrikeBorder = Color(0x888EA9C4)
private val StrikeAccentBlue = Color(0xFF6EC4FF)
private val StrikeAccentGold = Color(0xFFFFE693)

@Composable
fun RtsControlsOverlay(
    state: GameUiState,
    onToggleMute: () -> Unit,
    onReload: () -> Unit,
    onOpenLogger: () -> Unit,
    onCloseLogger: () -> Unit,
    onSelectLogFilter: (LogFilter) -> Unit,
    onClearLogs: (LogFilter) -> Unit,
    formatLogsForClipboard: (LogFilter) -> Pair<String, Int>,
    onZoomChange: (Float) -> Unit,
    onZoomReset: () -> Unit,
    onCancelSelection: () -> Unit,
    onDismissExitDialog: () -> Unit,
    onConfirmExit: () -> Unit,
    onCheckUpdate: () -> Unit,
    onConfirmUpdateDownload: (UpdateInfo) -> Unit,
    onCancelUpdateDownload: () -> Unit,
    onOpenInstallPermission: (UpdateInfo, File) -> Unit,
    onInstallUpdateApk: (UpdateInfo, File) -> Unit,
    onDismissUpdateDialog: () -> Unit,
    modifier: Modifier = Modifier
) {
    Box(
        modifier = modifier
            .fillMaxSize()
            .windowInsetsPadding(WindowInsets.safeDrawing)
    ) {
        // Top-right compact utility bar in Strike Tactics style: LOG / Mute / Reload
        Surface(
            modifier = Modifier
                .align(Alignment.TopEnd)
                .padding(top = 4.dp, end = 6.dp),
            shape = RoundedCornerShape(2.dp),
            color = StrikePanelBg,
            border = BorderStroke(1.dp, StrikeBorder)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(contentAlignment = Alignment.Center) {
                    IconButton(
                        onClick = onOpenLogger,
                        modifier = Modifier.testTag("open_logger_button")
                    ) {
                        Icon(
                            imageVector = Icons.Filled.Terminal,
                            contentDescription = stringResource(R.string.cd_open_logger),
                            tint = if (state.errorCount > 0) DangerRed else StrikeAccentBlue,
                            modifier = Modifier.size(16.dp)
                        )
                    }
                    if (state.errorCount > 0) {
                        Box(
                            contentAlignment = Alignment.Center,
                            modifier = Modifier
                                .align(Alignment.TopEnd)
                                .padding(top = 6.dp, end = 6.dp)
                                .background(DangerRed, RoundedCornerShape(2.dp))
                                .padding(horizontal = 3.dp)
                        ) {
                            Text(
                                text = if (state.errorCount > 99) "99" else "${state.errorCount}",
                                style = MaterialTheme.typography.labelSmall.copy(fontSize = 8.sp),
                                color = Color.White
                            )
                        }
                    }
                }
                IconButton(
                    onClick = onToggleMute,
                    modifier = Modifier.testTag("toggle_mute_button")
                ) {
                    Icon(
                        imageVector = if (state.isMuted) Icons.Filled.VolumeOff else Icons.Filled.VolumeUp,
                        contentDescription = stringResource(R.string.cd_toggle_audio),
                        tint = if (state.isMuted) StrikeAccentGold else TacticalText,
                        modifier = Modifier.size(16.dp)
                    )
                }
                IconButton(
                    onClick = onReload,
                    modifier = Modifier.testTag("reload_game_button")
                ) {
                    Icon(
                        imageVector = Icons.Filled.Refresh,
                        contentDescription = stringResource(R.string.cd_reload_game),
                        tint = TacticalTextMuted,
                        modifier = Modifier.size(16.dp)
                    )
                }
                if (state.phase != GamePhase.PLAYING || state.updateState is UpdateState.Available) {
                    IconButton(
                        onClick = onCheckUpdate,
                        modifier = Modifier.testTag("check_update_button")
                    ) {
                        Icon(
                            imageVector = Icons.Filled.SystemUpdateAlt,
                            contentDescription = stringResource(R.string.cd_check_update),
                            tint = if (state.updateState is UpdateState.Available || state.updateState is UpdateState.ReadyToInstall) {
                                StrikeAccentGold
                            } else {
                                TacticalTextMuted
                            },
                            modifier = Modifier.size(16.dp)
                        )
                    }
                }
            }
        }

        // Subtle build placement hint when placing a structure
        AnimatedVisibility(
            visible = state.phase == GamePhase.PLAYING && state.isPlacing,
            enter = fadeIn(tween(150)),
            exit = fadeOut(tween(150)),
            modifier = Modifier
                .align(Alignment.TopCenter)
                .padding(top = 46.dp)
        ) {
            Surface(
                shape = RoundedCornerShape(2.dp),
                color = StrikePanelBg,
                border = BorderStroke(1.dp, OrderAmber.copy(alpha = 0.85f))
            ) {
                Text(
                    text = stringResource(R.string.place_hint),
                    style = MaterialTheme.typography.labelMedium,
                    color = OrderAmber,
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 5.dp)
                )
            }
        }

        // LEFT (above minimap): Compact vertical zoom slider (drag UP = zoom OUT, drag DOWN = zoom IN)
        AnimatedVisibility(
            visible = state.phase == GamePhase.PLAYING,
            enter = fadeIn(tween(200)),
            exit = fadeOut(tween(180)),
            modifier = Modifier
                .align(Alignment.TopStart)
                .padding(start = 6.dp, top = 46.dp)
        ) {
            StrikeZoomSlider(
                position = state.zoomPosition,
                uiScale = state.uiScale,
                onPositionChange = onZoomChange,
                onDoubleTapReset = onZoomReset
            )
        }

        // RIGHT: Cancel selection / cancel placement button in Strike Tactics style
        AnimatedVisibility(
            visible = state.phase == GamePhase.PLAYING,
            enter = fadeIn(tween(200)),
            exit = fadeOut(tween(180)),
            modifier = Modifier
                .align(Alignment.CenterEnd)
                .padding(end = 6.dp)
        ) {
            CancelSelectionButton(
                hasSelection = state.hasSelection,
                isPlacing = state.isPlacing,
                selectionCount = state.selectionCount,
                uiScale = state.uiScale,
                onClick = onCancelSelection
            )
        }
    }

    // Brief tactical launch splash until WebView loads /play
    AnimatedVisibility(
        visible = state.phase == GamePhase.INITIALIZING,
        enter = fadeIn(tween(100)),
        exit = fadeOut(tween(420))
    ) {
        TacticalLaunchSplash()
    }

    if (state.showLogger) {
        LoggerDialog(
            logs = state.logs,
            perfLogs = state.perfLogs,
            telemetry = state.telemetry,
            filter = state.logFilter,
            onSelectFilter = onSelectLogFilter,
            onClear = onClearLogs,
            onDismiss = onCloseLogger,
            formatForClipboard = formatLogsForClipboard
        )
    }

    UpdateDialog(
        updateState = state.updateState,
        currentVersion = state.currentVersionName,
        onConfirmDownload = onConfirmUpdateDownload,
        onCancelDownload = onCancelUpdateDownload,
        onOpenPermissionSettings = onOpenInstallPermission,
        onInstallApk = onInstallUpdateApk,
        onDismiss = onDismissUpdateDialog
    )

    if (state.showExitDialog) {
        AlertDialog(
            onDismissRequest = onDismissExitDialog,
            containerColor = PanelNavySolid,
            shape = RoundedCornerShape(3.dp),
            titleContentColor = TacticalText,
            textContentColor = TacticalTextMuted,
            title = {
                Text(
                    text = stringResource(R.string.exit_dialog_title),
                    style = MaterialTheme.typography.titleLarge
                )
            },
            text = {
                Text(
                    text = stringResource(R.string.exit_dialog_message),
                    style = MaterialTheme.typography.bodyMedium
                )
            },
            confirmButton = {
                Button(
                    onClick = onConfirmExit,
                    shape = RoundedCornerShape(2.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = OrderAmber,
                        contentColor = VoidNavy
                    ),
                    modifier = Modifier.testTag("confirm_exit_button")
                ) {
                    Text(stringResource(R.string.exit_confirm))
                }
            },
            dismissButton = {
                TextButton(
                    onClick = onDismissExitDialog,
                    modifier = Modifier.testTag("cancel_exit_button")
                ) {
                    Text(
                        text = stringResource(R.string.exit_cancel),
                        color = ElectricCyan
                    )
                }
            }
        )
    }
}

/**
 * Strike Tactics styled vertical zoom slider.
 * Dragging UP (towards '−') zooms OUT smoothly.
 * Dragging DOWN (towards '+') zooms IN smoothly.
 * Double-tap resets zoom to 1.0x.
 */
@Composable
private fun StrikeZoomSlider(
    position: Float,
    uiScale: Float,
    onPositionChange: (Float) -> Unit,
    onDoubleTapReset: () -> Unit
) {
    val zoomDesc = stringResource(R.string.cd_zoom_slider)
    val clampedScale = uiScale.coerceIn(0.45f, 1.15f)
    val trackHeightDp = (108f * (clampedScale / 0.64f).coerceIn(0.8f, 1.25f)).coerceIn(84f, 134f).dp
    val handleHeightDp = 20.dp
    var trackHeightPx by remember { mutableFloatStateOf(1f) }

    // Map position (0f = top/2.35 zoomed out, 1f = bottom/0.60 zoomed in) to display scale
    val n = 2.35f - position * (2.35f - 0.60f)
    val displayZoom = String.format("%.1fx", 1f / n)

    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        modifier = Modifier
            .width(48.dp)
            .clip(RoundedCornerShape(2.dp))
            .background(StrikePanelBg)
            .border(1.dp, StrikeBorder, RoundedCornerShape(2.dp))
            .padding(vertical = 4.dp)
            .semantics { contentDescription = zoomDesc }
            .testTag("zoom_slider")
    ) {
        Icon(
            imageVector = Icons.Filled.Remove,
            contentDescription = null,
            tint = TacticalTextMuted,
            modifier = Modifier.size(12.dp)
        )
        Text(
            text = displayZoom,
            style = MaterialTheme.typography.labelSmall.copy(fontSize = 8.sp),
            color = StrikeAccentGold
        )
        Spacer(modifier = Modifier.height(2.dp))

        Box(
            modifier = Modifier
                .width(44.dp)
                .height(trackHeightDp)
                .onSizeChanged { trackHeightPx = it.height.toFloat().coerceAtLeast(1f) }
                .pointerInput(Unit) {
                    detectTapGestures(
                        onDoubleTap = { onDoubleTapReset() },
                        onTap = { offset ->
                            val usable = (trackHeightPx - handleHeightDp.toPx()).coerceAtLeast(1f)
                            val newPos = ((offset.y - handleHeightDp.toPx() / 2f) / usable).coerceIn(0f, 1f)
                            onPositionChange(newPos)
                        }
                    )
                }
                .pointerInput(Unit) {
                    detectVerticalDragGestures { change, _ ->
                        change.consume()
                        val usable = (trackHeightPx - handleHeightDp.toPx()).coerceAtLeast(1f)
                        val newPos = ((change.position.y - handleHeightDp.toPx() / 2f) / usable).coerceIn(0f, 1f)
                        onPositionChange(newPos)
                    }
                }
        ) {
            // Tactical steel track + graduation ticks + steel-blue fill
            Canvas(modifier = Modifier.fillMaxSize()) {
                val cx = size.width / 2f
                val topPad = 10.dp.toPx()
                val bottomPad = size.height - 10.dp.toPx()
                val span = (bottomPad - topPad).coerceAtLeast(1f)
                val knobY = topPad + position * span

                for (i in 0..6) {
                    val ty = topPad + (i / 6f) * span
                    val halfW = if (i % 3 == 0) 9.dp.toPx() else 5.dp.toPx()
                    drawLine(
                        color = StrikeBorder.copy(alpha = if (i % 3 == 0) 0.72f else 0.35f),
                        start = Offset(cx - halfW, ty),
                        end = Offset(cx + halfW, ty),
                        strokeWidth = 1.dp.toPx()
                    )
                }
                drawLine(
                    color = HairlineBorder,
                    start = Offset(cx, topPad),
                    end = Offset(cx, bottomPad),
                    strokeWidth = 3.dp.toPx()
                )
                drawLine(
                    color = StrikeAccentBlue.copy(alpha = 0.78f),
                    start = Offset(cx, topPad),
                    end = Offset(cx, knobY),
                    strokeWidth = 3.dp.toPx()
                )
            }

            val usablePx = (trackHeightPx - with(androidx.compose.ui.platform.LocalDensity.current) { handleHeightDp.toPx() }).coerceAtLeast(0f)
            val yOffset = (position * usablePx).roundToInt()
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .offset { IntOffset(0, yOffset) }
                    .width(30.dp)
                    .height(handleHeightDp)
                    .clip(RoundedCornerShape(2.dp))
                    .background(
                        Brush.verticalGradient(
                            listOf(Color(0xFF283A52), Color(0xFF101824))
                        )
                    )
                    .border(1.dp, StrikeAccentGold.copy(alpha = 0.85f), RoundedCornerShape(2.dp))
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Box(modifier = Modifier.width(14.dp).height(1.dp).background(StrikeAccentGold))
                    Box(modifier = Modifier.width(14.dp).height(1.dp).background(StrikeAccentBlue.copy(alpha = 0.7f)))
                }
            }
        }

        Spacer(modifier = Modifier.height(2.dp))
        Icon(
            imageVector = Icons.Filled.Add,
            contentDescription = null,
            tint = StrikeAccentBlue,
            modifier = Modifier.size(12.dp)
        )
    }
}

@Composable
private fun CancelSelectionButton(
    hasSelection: Boolean,
    isPlacing: Boolean,
    selectionCount: Int,
    uiScale: Float,
    onClick: () -> Unit
) {
    val active = hasSelection || isPlacing
    val accent = when {
        isPlacing -> StrikeAccentGold
        hasSelection -> StrikeAccentBlue
        else -> TacticalTextMuted
    }
    val bg = when {
        isPlacing -> AmberMuted
        hasSelection -> Color(0xAA17314A)
        else -> StrikePanelBg
    }
    val btnSize = (50f * (uiScale / 0.64f).coerceIn(0.95f, 1.15f)).coerceAtLeast(48f).dp

    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .minimumInteractiveComponentSize()
            .size(btnSize)
            .clip(RoundedCornerShape(2.dp))
            .background(bg)
            .border(1.dp, if (active) accent else StrikeBorder, RoundedCornerShape(2.dp))
            .clickable(onClick = onClick)
            .testTag("cancel_selection_button")
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center
        ) {
            Icon(
                imageVector = if (isPlacing) Icons.Filled.Close else Icons.Filled.Deselect,
                contentDescription = stringResource(R.string.cd_cancel_selection),
                tint = accent,
                modifier = Modifier.size(18.dp)
            )
            Text(
                text = when {
                    isPlacing -> stringResource(R.string.btn_cancel_build)
                    selectionCount > 0 -> "${stringResource(R.string.btn_clear_sel)} $selectionCount"
                    else -> stringResource(R.string.btn_clear_sel)
                },
                style = MaterialTheme.typography.labelSmall.copy(fontSize = 8.sp),
                color = accent,
                maxLines = 1
            )
        }
    }
}

@Composable
private fun TacticalLaunchSplash() {
    val transition = rememberInfiniteTransition(label = "scanline")
    val progress by transition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 1200, easing = LinearEasing),
            repeatMode = RepeatMode.Restart
        ),
        label = "bar"
    )

    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .fillMaxSize()
            .background(
                Brush.radialGradient(
                    colors = listOf(Color(0xFF142442), VoidNavy)
                )
            )
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
            modifier = Modifier.padding(24.dp)
        ) {
            Image(
                painter = painterResource(id = R.drawable.ic_launcher_crest_1798152210412),
                contentDescription = stringResource(R.string.app_name),
                contentScale = ContentScale.Fit,
                modifier = Modifier
                    .size(92.dp)
                    .clip(RoundedCornerShape(8.dp))
                    .border(1.dp, ElectricCyan.copy(alpha = 0.5f), RoundedCornerShape(8.dp))
            )
            Spacer(modifier = Modifier.height(14.dp))
            Text(
                text = stringResource(R.string.loading_title),
                style = MaterialTheme.typography.displaySmall,
                color = TacticalText,
                textAlign = TextAlign.Center
            )
            Spacer(modifier = Modifier.height(4.dp))
            Text(
                text = stringResource(R.string.loading_subtitle),
                style = MaterialTheme.typography.labelMedium,
                color = ElectricCyan.copy(alpha = 0.85f),
                textAlign = TextAlign.Center
            )
            Spacer(modifier = Modifier.height(16.dp))
            Box(
                modifier = Modifier
                    .width(220.dp)
                    .height(3.dp)
                    .background(HairlineBorder)
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth(0.35f + 0.65f * progress)
                        .height(3.dp)
                        .background(Brush.horizontalGradient(listOf(ElectricCyan, OrderAmber)))
                )
            }
        }
    }
}
