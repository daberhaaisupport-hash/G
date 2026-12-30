package ai.daberha.android

import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * Lightweight, non-destructive live website update monitor.
 *
 * Checks the live HTTPS origin's HTTP headers (ETag / Last-Modified / Content-Length)
 * when the user opens the app or returns after background inactivity.
 *
 * - Never touches cookies, localStorage, or user sessions.
 * - Never force-reloads mid-conversation; reports update availability so the UI can
 *   prompt the user gracefully or refresh cleanly on launch.
 */
class AppUpdateMonitor(
    private val primaryUrl: String,
    private val minCheckIntervalMs: Long = 5 * 60 * 1000L
) {
    private val executor = Executors.newSingleThreadExecutor()

    @Volatile
    private var lastSignature: String? = null

    @Volatile
    private var lastCheckEpochMs: Long = 0L

    fun checkForLiveUpdate(force: Boolean = false, onUpdateAvailable: () -> Unit) {
        val now = System.currentTimeMillis()
        if (!force && (now - lastCheckEpochMs) < minCheckIntervalMs) {
            return
        }
        lastCheckEpochMs = now

        executor.execute {
            val remoteSig = fetchOriginSignature() ?: return@execute
            val previous = lastSignature
            lastSignature = remoteSig
            if (previous != null && previous != remoteSig) {
                onUpdateAvailable()
            }
        }
    }

    private fun fetchOriginSignature(): String? {
        var conn: HttpURLConnection? = null
        return try {
            val url = URL(primaryUrl)
            if (!"https".equals(url.protocol, ignoreCase = true)) return null
            conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "HEAD"
                connectTimeout = 6000
                readTimeout = 6000
                useCaches = false
                instanceFollowRedirects = true
                setRequestProperty("Cache-Control", "no-cache, no-store, must-revalidate")
                setRequestProperty("Pragma", "no-cache")
            }
            val code = conn.responseCode
            if (code !in 200..399) return null

            val etag = conn.getHeaderField("ETag")?.trim().orEmpty()
            val lastMod = conn.getHeaderField("Last-Modified")?.trim().orEmpty()
            val contentLen = conn.getHeaderField("Content-Length")?.trim().orEmpty()
            val sig = "$etag|$lastMod|$contentLen"
            if (sig == "||") null else sig
        } catch (_: Exception) {
            null
        } finally {
            conn?.disconnect()
        }
    }

    fun shutdown() {
        executor.shutdownNow()
    }
}
