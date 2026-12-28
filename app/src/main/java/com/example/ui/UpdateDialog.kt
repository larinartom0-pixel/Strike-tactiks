package com.example.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.ErrorOutline
import androidx.compose.material.icons.filled.InstallMobile
import androidx.compose.material.icons.filled.Security
import androidx.compose.material.icons.filled.SystemUpdateAlt
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.example.R
import com.example.game.UpdateInfo
import com.example.game.UpdateState
import com.example.game.UpdateTransferPhase
import com.github.sisong.HPatch
import com.example.ui.theme.DangerRed
import com.example.ui.theme.ElectricCyan
import com.example.ui.theme.HairlineBorder
import com.example.ui.theme.OrderAmber
import com.example.ui.theme.PanEmerald
import com.example.ui.theme.PanelNavySolid
import com.example.ui.theme.TacticalText
import com.example.ui.theme.TacticalTextMuted
import com.example.ui.theme.VoidNavy
import java.io.File
import java.util.Locale

@Composable
fun UpdateDialog(
    updateState: UpdateState,
    currentVersion: String,
    onConfirmDownload: (UpdateInfo) -> Unit,
    onCancelDownload: () -> Unit,
    onOpenPermissionSettings: (UpdateInfo, File) -> Unit,
    onInstallApk: (UpdateInfo, File) -> Unit,
    onDismiss: () -> Unit
) {
    val shouldShow = when (updateState) {
        is UpdateState.Available,
        is UpdateState.Downloading,
        is UpdateState.NeedsPermission,
        is UpdateState.ReadyToInstall,
        is UpdateState.UpToDate,
        is UpdateState.Error -> true
        UpdateState.Idle,
        UpdateState.Checking -> false
    }
    if (!shouldShow) return

    val canDismissOutside = updateState !is UpdateState.Downloading

    Dialog(
        onDismissRequest = { if (canDismissOutside) onDismiss() },
        properties = DialogProperties(
            dismissOnBackPress = canDismissOutside,
            dismissOnClickOutside = canDismissOutside
        )
    ) {
        Surface(
            shape = RoundedCornerShape(4.dp),
            color = PanelNavySolid,
            border = BorderStroke(
                1.dp,
                when (updateState) {
                    is UpdateState.Error -> DangerRed.copy(alpha = 0.8f)
                    is UpdateState.ReadyToInstall,
                    is UpdateState.UpToDate -> PanEmerald.copy(alpha = 0.8f)
                    else -> OrderAmber.copy(alpha = 0.75f)
                }
            ),
            modifier = Modifier
                .fillMaxWidth()
                .testTag("update_dialog")
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(18.dp)
            ) {
                when (updateState) {
                    is UpdateState.Available -> {
                        val info = updateState.info
                        UpdateDialogHeader(
                            icon = Icons.Filled.SystemUpdateAlt,
                            tint = OrderAmber,
                            title = stringResource(R.string.update_available_title)
                        )
                        Spacer(modifier = Modifier.height(10.dp))
                        Text(
                            text = stringResource(
                                R.string.update_version_summary,
                                currentVersion,
                                info.versionName
                            ),
                            style = MaterialTheme.typography.bodyMedium,
                            color = ElectricCyan
                        )
                        val delta = info.deltaPatch
                        if (delta != null && delta.patchSizeBytes > 0L) {
                            Spacer(modifier = Modifier.height(4.dp))
                            Text(
                                text = stringResource(
                                    R.string.update_delta_size_label,
                                    formatSize(delta.patchSizeBytes),
                                    formatSize(info.apkSizeBytes)
                                ),
                                style = MaterialTheme.typography.labelMedium,
                                color = PanEmerald
                            )
                        } else if (info.apkSizeBytes > 0L) {
                            Spacer(modifier = Modifier.height(4.dp))
                            Text(
                                text = stringResource(
                                    R.string.update_size_label,
                                    formatSize(info.apkSizeBytes)
                                ),
                                style = MaterialTheme.typography.labelMedium,
                                color = TacticalTextMuted
                            )
                        }
                        if (info.releaseNotes.isNotBlank()) {
                            Spacer(modifier = Modifier.height(10.dp))
                            Surface(
                                color = VoidNavy,
                                shape = RoundedCornerShape(2.dp),
                                border = BorderStroke(1.dp, HairlineBorder),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .heightIn(max = 110.dp)
                            ) {
                                Text(
                                    text = info.releaseNotes,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = TacticalTextMuted,
                                    modifier = Modifier
                                        .verticalScroll(rememberScrollState())
                                        .padding(10.dp)
                                )
                            }
                        }
                        Spacer(modifier = Modifier.height(14.dp))
                        Row(
                            horizontalArrangement = Arrangement.End,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            TextButton(
                                onClick = onDismiss,
                                modifier = Modifier.testTag("update_later_button")
                            ) {
                                Text(
                                    text = stringResource(R.string.update_later),
                                    color = TacticalTextMuted
                                )
                            }
                            Spacer(modifier = Modifier.width(8.dp))
                            Button(
                                onClick = { onConfirmDownload(info) },
                                shape = RoundedCornerShape(2.dp),
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = OrderAmber,
                                    contentColor = VoidNavy
                                ),
                                modifier = Modifier.testTag("update_confirm_button")
                            ) {
                                Text(text = stringResource(R.string.update_confirm))
                            }
                        }
                    }

                    is UpdateState.Downloading -> {
                        val dlTitle = when (updateState.phase) {
                            UpdateTransferPhase.DOWNLOADING_DELTA ->
                                stringResource(R.string.update_downloading_delta_title, updateState.info.versionName)
                            UpdateTransferPhase.VERIFYING_DELTA ->
                                stringResource(R.string.update_verifying_delta_title)
                            UpdateTransferPhase.PATCHING ->
                                stringResource(R.string.update_patching_title)
                            UpdateTransferPhase.FALLBACK_FULL ->
                                stringResource(R.string.update_fallback_full_title, updateState.info.versionName)
                            UpdateTransferPhase.VERIFYING_FULL ->
                                stringResource(R.string.update_verifying_full_title)
                            UpdateTransferPhase.DOWNLOADING_FULL ->
                                stringResource(R.string.update_downloading_title, updateState.info.versionName)
                        }
                        UpdateDialogHeader(
                            icon = Icons.Filled.SystemUpdateAlt,
                            tint = ElectricCyan,
                            title = dlTitle
                        )
                        Spacer(modifier = Modifier.height(12.dp))
                        if (updateState.progress >= 0f && updateState.totalBytes > 0L) {
                            LinearProgressIndicator(
                                progress = { updateState.progress },
                                color = OrderAmber,
                                trackColor = HairlineBorder,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(6.dp)
                            )
                            Spacer(modifier = Modifier.height(8.dp))
                            val pct = (updateState.progress * 100f).toInt().coerceIn(0, 100)
                            Text(
                                text = "$pct%  •  ${formatMb(updateState.downloadedBytes)} / ${formatMb(updateState.totalBytes)} MB",
                                style = MaterialTheme.typography.labelMedium,
                                color = TacticalTextMuted
                            )
                        } else {
                            LinearProgressIndicator(
                                color = OrderAmber,
                                trackColor = HairlineBorder,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(6.dp)
                            )
                            if (updateState.downloadedBytes > 0L) {
                                Spacer(modifier = Modifier.height(8.dp))
                                Text(
                                    text = "${formatMb(updateState.downloadedBytes)} MB",
                                    style = MaterialTheme.typography.labelMedium,
                                    color = TacticalTextMuted
                                )
                            }
                        }
                        Spacer(modifier = Modifier.height(12.dp))
                        Row(
                            horizontalArrangement = Arrangement.End,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            TextButton(
                                onClick = onCancelDownload,
                                modifier = Modifier.testTag("update_cancel_download_button")
                            ) {
                                Text(
                                    text = stringResource(R.string.update_cancel),
                                    color = DangerRed
                                )
                            }
                        }
                    }

                    is UpdateState.NeedsPermission -> {
                        UpdateDialogHeader(
                            icon = Icons.Filled.Security,
                            tint = OrderAmber,
                            title = stringResource(R.string.update_permission_title)
                        )
                        Spacer(modifier = Modifier.height(10.dp))
                        Text(
                            text = stringResource(R.string.update_permission_message),
                            style = MaterialTheme.typography.bodyMedium,
                            color = TacticalTextMuted
                        )
                        Spacer(modifier = Modifier.height(14.dp))
                        Row(
                            horizontalArrangement = Arrangement.End,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            TextButton(
                                onClick = onDismiss,
                                modifier = Modifier.testTag("update_permission_later_button")
                            ) {
                                Text(
                                    text = stringResource(R.string.update_later),
                                    color = TacticalTextMuted
                                )
                            }
                            Spacer(modifier = Modifier.width(8.dp))
                            Button(
                                onClick = { onOpenPermissionSettings(updateState.info, updateState.apkFile) },
                                shape = RoundedCornerShape(2.dp),
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = OrderAmber,
                                    contentColor = VoidNavy
                                ),
                                modifier = Modifier.testTag("update_grant_permission_button")
                            ) {
                                Text(text = stringResource(R.string.update_grant_permission))
                            }
                        }
                    }

                    is UpdateState.ReadyToInstall -> {
                        UpdateDialogHeader(
                            icon = Icons.Filled.InstallMobile,
                            tint = PanEmerald,
                            title = stringResource(R.string.update_ready_title)
                        )
                        Spacer(modifier = Modifier.height(10.dp))
                        Text(
                            text = stringResource(R.string.update_ready_message, updateState.info.versionName),
                            style = MaterialTheme.typography.bodyMedium,
                            color = TacticalTextMuted
                        )
                        Spacer(modifier = Modifier.height(14.dp))
                        Row(
                            horizontalArrangement = Arrangement.End,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            TextButton(
                                onClick = onDismiss,
                                modifier = Modifier.testTag("update_install_later_button")
                            ) {
                                Text(
                                    text = stringResource(R.string.update_later),
                                    color = TacticalTextMuted
                                )
                            }
                            Spacer(modifier = Modifier.width(8.dp))
                            Button(
                                onClick = { onInstallApk(updateState.info, updateState.apkFile) },
                                shape = RoundedCornerShape(2.dp),
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = PanEmerald,
                                    contentColor = VoidNavy
                                ),
                                modifier = Modifier.testTag("update_install_button")
                            ) {
                                Text(text = stringResource(R.string.update_install))
                            }
                        }
                    }

                    is UpdateState.UpToDate -> {
                        UpdateDialogHeader(
                            icon = Icons.Filled.CheckCircle,
                            tint = PanEmerald,
                            title = stringResource(R.string.update_up_to_date_title)
                        )
                        Spacer(modifier = Modifier.height(10.dp))
                        Text(
                            text = stringResource(R.string.update_up_to_date_message, updateState.versionName),
                            style = MaterialTheme.typography.bodyMedium,
                            color = TacticalTextMuted
                        )
                        Spacer(modifier = Modifier.height(6.dp))
                        val deltaReady = HPatch.isAvailable()
                        Text(
                            text = stringResource(
                                if (deltaReady) R.string.update_delta_ready_status
                                else R.string.update_delta_unavailable_status
                            ),
                            style = MaterialTheme.typography.labelMedium,
                            color = if (deltaReady) PanEmerald else TacticalTextMuted
                        )
                        Spacer(modifier = Modifier.height(14.dp))
                        Row(
                            horizontalArrangement = Arrangement.End,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Button(
                                onClick = onDismiss,
                                shape = RoundedCornerShape(2.dp),
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = ElectricCyan,
                                    contentColor = VoidNavy
                                ),
                                modifier = Modifier.testTag("update_ok_button")
                            ) {
                                Text(text = stringResource(R.string.update_ok))
                            }
                        }
                    }

                    is UpdateState.Error -> {
                        UpdateDialogHeader(
                            icon = Icons.Filled.ErrorOutline,
                            tint = DangerRed,
                            title = stringResource(R.string.update_error_title)
                        )
                        Spacer(modifier = Modifier.height(10.dp))
                        Text(
                            text = updateState.message,
                            style = MaterialTheme.typography.bodyMedium,
                            color = TacticalTextMuted
                        )
                        Spacer(modifier = Modifier.height(14.dp))
                        Row(
                            horizontalArrangement = Arrangement.End,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            TextButton(
                                onClick = onDismiss,
                                modifier = Modifier.testTag("update_error_close_button")
                            ) {
                                Text(
                                    text = stringResource(R.string.update_close),
                                    color = TacticalTextMuted
                                )
                            }
                            if (updateState.info != null) {
                                Spacer(modifier = Modifier.width(8.dp))
                                Button(
                                    onClick = { onConfirmDownload(updateState.info) },
                                    shape = RoundedCornerShape(2.dp),
                                    colors = ButtonDefaults.buttonColors(
                                        containerColor = OrderAmber,
                                        contentColor = VoidNavy
                                    ),
                                    modifier = Modifier.testTag("update_retry_button")
                                ) {
                                    Text(text = stringResource(R.string.update_retry))
                                }
                            }
                        }
                    }

                    else -> Unit
                }
            }
        }
    }
}

@Composable
private fun UpdateDialogHeader(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    tint: androidx.compose.ui.graphics.Color,
    title: String
) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = tint,
            modifier = Modifier.size(22.dp)
        )
        Spacer(modifier = Modifier.width(8.dp))
        Text(
            text = title,
            style = MaterialTheme.typography.titleMedium,
            color = TacticalText
        )
    }
}

private fun formatSize(bytes: Long): String {
    val mb = bytes / (1024f * 1024f)
    return if (mb < 0.1f) {
        String.format(Locale.US, "%.2f", mb)
    } else {
        String.format(Locale.US, "%.1f", mb)
    }
}

private fun formatMb(bytes: Long): String = formatSize(bytes)
