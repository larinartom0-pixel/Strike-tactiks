package com.example.game

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.os.Build
import android.os.Debug
import android.os.PowerManager
import android.os.Process
import android.os.SystemClock

data class DeviceTelemetry(
    val usedRamMb: Int = 0,
    val totalRamMb: Int = 0,
    val availRamMb: Int = 0,
    val lowMemory: Boolean = false,
    val javaHeapUsedMb: Float = 0f,
    val javaHeapMaxMb: Float = 0f,
    val nativeHeapMb: Float = 0f,
    val processPssMb: Float = 0f,
    val cpuLoadPct: Float = 0f,
    val batteryPct: Int = -1,
    val batteryTempC: Float = -1f,
    val thermalStatus: String = "N/A"
)

class TelemetryCollector {
    private var lastCpuTimeMs: Long = -1L
    private var lastWallTimeMs: Long = -1L
    private var sampleCount: Int = 0
    private var cachedPssMb: Float = 0f
    private val coreCount: Int = Runtime.getRuntime().availableProcessors().coerceAtLeast(1)

    fun sample(context: Context): DeviceTelemetry {
        val am = context.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
        val memInfo = ActivityManager.MemoryInfo()
        var usedRamMb = 0
        var totalRamMb = 0
        var availRamMb = 0
        var lowMem = false
        if (am != null) {
            am.getMemoryInfo(memInfo)
            totalRamMb = (memInfo.totalMem / BYTES_PER_MB).toInt()
            availRamMb = (memInfo.availMem / BYTES_PER_MB).toInt()
            usedRamMb = (totalRamMb - availRamMb).coerceAtLeast(0)
            lowMem = memInfo.lowMemory
        }

        val rt = Runtime.getRuntime()
        val javaUsedMb = ((rt.totalMemory() - rt.freeMemory()).coerceAtLeast(0L)) / BYTES_PER_MB_F
        val javaMaxMb = rt.maxMemory().coerceAtLeast(1L) / BYTES_PER_MB_F
        val nativeMb = Debug.getNativeHeapAllocatedSize() / BYTES_PER_MB_F

        // Sample total process PSS every other tick to keep Binder overhead negligible
        if (am != null && sampleCount % 2 == 0) {
            try {
                val pssInfos = am.getProcessMemoryInfo(intArrayOf(Process.myPid()))
                if (pssInfos.isNotEmpty()) {
                    cachedPssMb = pssInfos[0].totalPss / 1024f
                }
            } catch (_: Exception) {
            }
        }
        sampleCount++

        val cpuNow = Process.getElapsedCpuTime()
        val wallNow = SystemClock.elapsedRealtime()
        var cpuPct = 0f
        if (lastCpuTimeMs >= 0L && wallNow > lastWallTimeMs) {
            val dCpu = (cpuNow - lastCpuTimeMs).coerceAtLeast(0L).toFloat()
            val dWall = (wallNow - lastWallTimeMs).toFloat()
            cpuPct = ((dCpu / (dWall * coreCount)) * 100f).coerceIn(0f, 100f)
        }
        lastCpuTimeMs = cpuNow
        lastWallTimeMs = wallNow

        var batteryPct = -1
        var batteryTempC = -1f
        try {
            val battIntent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
            if (battIntent != null) {
                val level = battIntent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
                val scale = battIntent.getIntExtra(BatteryManager.EXTRA_SCALE, -1)
                if (level >= 0 && scale > 0) {
                    batteryPct = ((level * 100f) / scale).toInt()
                }
                val tempTenths = battIntent.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, -1)
                if (tempTenths >= 0) {
                    batteryTempC = tempTenths / 10f
                }
            }
        } catch (_: Exception) {
        }

        val thermal = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
            when (pm?.currentThermalStatus) {
                PowerManager.THERMAL_STATUS_NONE -> "OK"
                PowerManager.THERMAL_STATUS_LIGHT -> "LIGHT"
                PowerManager.THERMAL_STATUS_MODERATE -> "MOD"
                PowerManager.THERMAL_STATUS_SEVERE -> "SEVERE"
                PowerManager.THERMAL_STATUS_CRITICAL -> "CRIT"
                PowerManager.THERMAL_STATUS_EMERGENCY -> "EMERG"
                PowerManager.THERMAL_STATUS_SHUTDOWN -> "SHUTDOWN"
                else -> "N/A"
            }
        } else {
            "N/A"
        }

        return DeviceTelemetry(
            usedRamMb = usedRamMb,
            totalRamMb = totalRamMb,
            availRamMb = availRamMb,
            lowMemory = lowMem,
            javaHeapUsedMb = javaUsedMb,
            javaHeapMaxMb = javaMaxMb,
            nativeHeapMb = nativeMb,
            processPssMb = cachedPssMb,
            cpuLoadPct = cpuPct,
            batteryPct = batteryPct,
            batteryTempC = batteryTempC,
            thermalStatus = thermal
        )
    }

    companion object {
        private const val BYTES_PER_MB = 1024L * 1024L
        private const val BYTES_PER_MB_F = 1024f * 1024f
    }
}
