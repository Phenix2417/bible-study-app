package com.phenix2417.biblestudy

import android.app.Activity
import android.app.AlertDialog
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.widget.Toast
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale

/**
 * New builds of the app itself (the APK: only when its native part changes; the screens update without one).
 *
 * Every APK built by .github/workflows/apk.yml is release "build-N" (N = the run number = the APK's versionCode) of
 * the public bible-study-releases repo, and is also on our server (/api/app/latest says its build). [check] asks both;
 * when one has a higher N than the installed versionCode it asks "Install now?" (once per build each time the app is
 * opened), downloads the APK and hands it to Android's PackageInstaller (Android accepts it only when it's signed with
 * the same key). The first install asks for "Install unknown apps" for this app; later ones usually go through by
 * themselves on Android 12+. Installing closes the app.
 */
class Updater(private val activity: Activity) {

    companion object {
        private const val REPO = UiUpdater.RELEASES
        private const val ACTION = "com.phenix2417.biblestudy.UPDATE_RESULT"
    }

    private val ui = Handler(Looper.getMainLooper())
    @Volatile private var busy = false
    private var receiver: BroadcastReceiver? = null
    private var waitingFile: File? = null
    private var declined = 0L // (the build turned down with Later, until the app is opened again)

    private val zh get() = Locale.getDefault().language == "zh"
    private fun say(en: String, cn: String) = ui.post { Toast.makeText(activity, if (zh) cn else en, Toast.LENGTH_LONG).show() }

    /** The installed build number (the APK's versionCode). */
    val installed: Long
        get() {
            val info = activity.packageManager.getPackageInfo(activity.packageName, 0)
            return if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else @Suppress("DEPRECATION") info.versionCode.toLong()
        }

    /** Looks for a newer build; [ask]: offer it. [quiet] false: say so when there's none (asked for by hand). */
    fun check(ask: Boolean, quiet: Boolean = true) {
        if (busy) return
        busy = true
        Thread {
            try {
                val found = newest()
                when {
                    found == null || found.first <= installed -> if (!quiet) say("The app is up to date (build $installed)", "已是最新版本（$installed）")
                    !ask || (quiet && found.first == declined) -> {}
                    else -> { ui.post { offer(found.first, found.second) }; return@Thread }
                }
            } catch (e: Exception) {
                if (!quiet) say("Couldn't look for a new version", "无法检查新版本")
            }
            busy = false
        }.start()
    }

    /** The newest build anywhere: (build, APK address). */
    private fun newest(): Pair<Long, String>? {
        var best: Pair<Long, String>? = null
        try {
            val tag = latestTag()
            Regex("""build-(\d+)""").find(tag)?.groupValues?.get(1)?.toLong()?.let {
                best = it to "https://github.com/$REPO/releases/download/$tag/bible-study.apk"
            }
        } catch (_: Exception) { }
        try {
            val c = URL("${MainActivity.SERVER}/api/app/latest").openConnection() as HttpURLConnection
            c.connectTimeout = 10_000; c.readTimeout = 10_000
            try {
                if (c.responseCode == 200) {
                    val b = JSONObject(c.inputStream.bufferedReader().readText()).optString("build", "").toLongOrNull()
                    if (b != null && b > (best?.first ?: 0L)) best = b to "${MainActivity.SERVER}/api/app/apk"
                }
            } finally { c.disconnect() }
        } catch (_: Exception) { }
        return best
    }

    /** The newest release's tag, from the releases page's redirect (no hourly limit, unlike the API). */
    private fun latestTag(): String {
        val p = URL("https://github.com/$REPO/releases/latest").openConnection() as HttpURLConnection
        p.instanceFollowRedirects = false
        p.requestMethod = "HEAD"
        p.connectTimeout = 10_000; p.readTimeout = 10_000
        try {
            val tag = p.getHeaderField("Location")?.substringAfterLast("/tag/", "")
            if (p.responseCode in 300..399 && !tag.isNullOrEmpty()) return tag
            throw IllegalStateException("no release")
        } finally { p.disconnect() }
    }

    private fun offer(build: Long, url: String) {
        if (activity.isFinishing) { busy = false; return }
        AlertDialog.Builder(activity)
            .setTitle(if (zh) "有新版本的应用" else "A new version of the app")
            .setMessage(if (zh) "新版本（$build）已可安装。安装时应用会关闭，之后从图标重新打开。" else "Build $build is ready to install. The app closes while it installs; open it again from its icon.")
            .setNegativeButton(if (zh) "以后" else "Later") { _, _ -> declined = build; busy = false }
            .setPositiveButton(if (zh) "安装" else "Install") { _, _ ->
                say("Downloading the new version…", "正在下载新版本…")
                Thread {
                    try {
                        val file = download(url)
                        ui.post { busy = false; install(file) }
                    } catch (e: Exception) {
                        say("Couldn't download it: ${e.message}", "下载失败：${e.message}")
                        busy = false
                    }
                }.start()
            }
            .setOnCancelListener { declined = build; busy = false }
            .show()
    }

    /** Call from onResume: finishes an install that was waiting for the "Install unknown apps" permission. */
    fun resume() {
        val file = waitingFile ?: return
        if (activity.packageManager.canRequestPackageInstalls()) { waitingFile = null; install(file) }
    }

    fun close() {
        receiver?.let { runCatching { activity.unregisterReceiver(it) } }
        receiver = null
    }

    private fun download(url: String): File {
        val file = File(activity.cacheDir, "update.apk")
        val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 15_000; c.readTimeout = 60_000; c.instanceFollowRedirects = true
        try {
            if (c.responseCode != 200) throw IllegalStateException("HTTP ${c.responseCode}")
            c.inputStream.use { input -> file.outputStream().use { input.copyTo(it, 64 * 1024) } }
        } finally { c.disconnect() }
        return file
    }

    private fun install(file: File) {
        if (!activity.packageManager.canRequestPackageInstalls()) {
            waitingFile = file
            say("Allow “Install unknown apps” for Bible Study, then come back", "请允许“安装未知应用”，然后返回")
            activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${activity.packageName}")))
            return
        }
        listen()
        val installer = activity.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(activity.packageName)
            if (Build.VERSION.SDK_INT >= 31) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        }
        val id = installer.createSession(params)
        installer.openSession(id).use { session ->
            session.openWrite("bible-study.apk", 0, file.length()).use { out ->
                file.inputStream().use { it.copyTo(out) }
                session.fsync(out)
            }
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
            val result = PendingIntent.getBroadcast(activity, id, Intent(ACTION).setPackage(activity.packageName), flags)
            session.commit(result.intentSender)
        }
    }

    private fun listen() {
        if (receiver != null) return
        val r = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                when (val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
                    PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                        @Suppress("DEPRECATION")
                        val confirm = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
                        if (confirm != null) activity.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    }
                    PackageInstaller.STATUS_SUCCESS -> {}
                    PackageInstaller.STATUS_FAILURE_ABORTED -> {}
                    PackageInstaller.STATUS_FAILURE_CONFLICT, PackageInstaller.STATUS_FAILURE_INCOMPATIBLE ->
                        say("This version is signed with another key: uninstall the app once, then install the new APK.", "签名不同：请先卸载应用，再安装新版本。")
                    else -> say("The update failed ($status)", "更新失败（$status）")
                }
            }
        }
        if (Build.VERSION.SDK_INT >= 33) activity.registerReceiver(r, IntentFilter(ACTION), Context.RECEIVER_NOT_EXPORTED)
        else activity.registerReceiver(r, IntentFilter(ACTION))
        receiver = r
    }
}
