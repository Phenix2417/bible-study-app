package com.phenix2417.biblestudy

import android.content.Context
import android.webkit.WebResourceResponse
import org.json.JSONObject
import java.io.File
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.zip.ZipInputStream

/**
 * The app's screens (the web app's build, mobile/dist), kept up to date without installing anything — as the owner's
 * android-hmi app does it.
 *
 * The APK carries a copy in assets/ui. Each push that changes the app publishes ui.zip and ui.json (its version — the
 * web app's APP_VERSION — and the zip's SHA-256) to the release "ui" of the public bible-study-releases repo
 * (.github/workflows/ui.yml); our server offers the same from its own build (/api/app/ui.json, /api/app/ui.zip). [check]
 * asks both; when one is newer than the screens in use it downloads the zip, checks its SHA-256, unpacks it into
 * files/ui/<version>, and calls [onNew] (the page reloads when that loses nothing). Without Internet the last
 * downloaded copy stays in use, or the APK's own.
 */
class UiUpdater(private val context: Context, private val onNew: () -> Unit) {

    companion object {
        const val RELEASES = "Phenix2417/bible-study-releases"
        private val SOURCES = listOf(
            "https://github.com/$RELEASES/releases/download/ui/ui.json" to "https://github.com/$RELEASES/releases/download/ui/ui.zip",
            "${MainActivity.SERVER}/api/app/ui.json" to "${MainActivity.SERVER}/api/app/ui.zip",
        )
        private val TYPES = mapOf(
            "html" to "text/html", "js" to "application/javascript", "mjs" to "application/javascript", "css" to "text/css",
            "json" to "application/json", "webmanifest" to "application/manifest+json", "svg" to "image/svg+xml",
            "png" to "image/png", "jpg" to "image/jpeg", "jpeg" to "image/jpeg", "gif" to "image/gif", "webp" to "image/webp",
            "ico" to "image/x-icon", "ttf" to "font/ttf", "otf" to "font/otf", "woff" to "font/woff", "woff2" to "font/woff2",
            "mp3" to "audio/mpeg", "wav" to "audio/wav", "txt" to "text/plain", "wasm" to "application/wasm",
        )
    }

    private val root = File(context.filesDir, "ui")
    @Volatile private var busy = false

    /** The version of the screens built into the APK (assets/ui/version.json), 0 when unknown. */
    val bundled: Long by lazy {
        try { JSONObject(context.assets.open("ui/version.json").bufferedReader().readText()).optLong("version", 0) } catch (_: Exception) { 0L }
    }

    /** The newest downloaded screens that are complete, and newer than the APK's; null when there are none. */
    private fun downloaded(): Long? {
        val v = try { File(root, "current").readText().trim().toLong() } catch (_: Exception) { return null }
        return if (v > bundled && File(root, "$v/index.html").exists()) v else null
    }

    val inUse: Long get() = downloaded() ?: bundled

    /** A file of the screens in use, for the WebView; null when they have no such file (it comes from the server). */
    fun respond(path: String): WebResourceResponse? {
        var rel = path.trimStart('/')
        if (rel.isEmpty() || !rel.substringAfterLast('/').contains('.')) rel = "index.html" // (the app's own pages)
        if (rel.contains("..")) return null
        val stream = open(rel) ?: return null
        val ext = rel.substringAfterLast('.', "").lowercase()
        val type = TYPES[ext] ?: "application/octet-stream"
        val text = type.startsWith("text/") || type.endsWith("javascript") || type.endsWith("json") || type.endsWith("xml")
        return WebResourceResponse(type, if (text) "utf-8" else null, stream).apply {
            responseHeaders = mapOf("Cache-Control" to if (rel.startsWith("_expo/static/")) "max-age=31536000, immutable" else "no-cache")
        }
    }

    private fun open(rel: String): InputStream? {
        downloaded()?.let { v ->
            val f = File(root, "$v/$rel")
            return if (f.isFile) f.inputStream() else null
        }
        return try { context.assets.open("ui/$rel") } catch (_: Exception) { null }
    }

    /** Looks for newer screens in the background; quiet when there are none or there is no Internet. */
    fun check() {
        if (busy) return
        busy = true
        Thread {
            try {
                var best: Triple<Long, String, String>? = null // version, sha256, zip address
                for ((json, zip) in SOURCES) {
                    try {
                        val info = JSONObject(fetch(json).toString(Charsets.UTF_8))
                        val v = info.getLong("version")
                        if (v > (best?.first ?: inUse)) best = Triple(v, info.getString("sha256"), zip)
                    } catch (_: Exception) { /* that one can't be reached (or has none yet) */ }
                }
                best?.let { (version, sha, url) ->
                    val bytes = fetch(url)
                    val got = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
                    if (!got.equals(sha, ignoreCase = true)) throw IllegalStateException("ui.zip does not match ui.json")
                    unpack(bytes, version)
                    onNew()
                }
            } catch (_: Exception) {
                // keep the screens in use
            } finally { busy = false }
        }.start()
    }

    private fun fetch(url: String): ByteArray {
        val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 10_000; c.readTimeout = 30_000; c.useCaches = false
        c.instanceFollowRedirects = true
        try {
            if (c.responseCode != 200) throw IllegalStateException("HTTP ${c.responseCode}")
            return c.inputStream.use { it.readBytes() }
        } finally { c.disconnect() }
    }

    /** Unpacks into files/ui/<version> (through a temporary folder), points "current" at it, and keeps only it and the one before. */
    private fun unpack(zip: ByteArray, version: Long) {
        root.mkdirs()
        val tmp = File(root, "$version.tmp"); tmp.deleteRecursively(); tmp.mkdirs()
        val base = tmp.canonicalPath + File.separator
        ZipInputStream(zip.inputStream()).use { z ->
            while (true) {
                val e = z.nextEntry ?: break
                val out = File(tmp, e.name)
                if (!out.canonicalPath.startsWith(base)) throw IllegalStateException("bad path in ui.zip")
                if (e.isDirectory) out.mkdirs() else { out.parentFile?.mkdirs(); out.outputStream().use { z.copyTo(it) } }
            }
        }
        if (!File(tmp, "index.html").exists()) throw IllegalStateException("ui.zip has no index.html")
        val dest = File(root, "$version"); dest.deleteRecursively()
        if (!tmp.renameTo(dest)) throw IllegalStateException("could not keep the new screens")
        val before = try { File(root, "current").readText().trim() } catch (_: Exception) { "" }
        File(root, "current.tmp").writeText("$version"); File(root, "current.tmp").renameTo(File(root, "current"))
        root.listFiles()?.forEach { f -> if (f.isDirectory && f.name != "$version" && f.name != before) f.deleteRecursively() }
    }
}
