package com.example.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable

private val TacticalDarkColorScheme = darkColorScheme(
    primary = ElectricCyan,
    onPrimary = VoidNavy,
    primaryContainer = CyanMuted,
    onPrimaryContainer = ElectricCyan,
    secondary = OrderAmber,
    onSecondary = VoidNavy,
    secondaryContainer = AmberMuted,
    onSecondaryContainer = OrderAmber,
    tertiary = PanEmerald,
    onTertiary = VoidNavy,
    background = VoidNavy,
    onBackground = TacticalText,
    surface = PanelNavySolid,
    onSurface = TacticalText,
    surfaceVariant = ElevatedSlate,
    onSurfaceVariant = TacticalTextMuted,
    outline = HairlineBorder,
    error = DangerRed
)

@Composable
fun StrikeTacticsTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = TacticalDarkColorScheme,
        typography = StrikeTypography,
        content = content
    )
}
