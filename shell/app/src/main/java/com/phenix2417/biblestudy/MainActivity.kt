package com.phenix2417.biblestudy

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.core.content.FileProvider
import java.io.File

/**
 * The app: the Bible Study web app (mobile/, its web build) in a WebView, as the owner's android-hmi app shows its
 * screens. The page's files come from the phone — the copy in the APK (assets/ui) or newer ones downloaded from GitHub
 * (UiUpdater) — and are given to the WebView as if from the server's own address, so the page, its API calls and its
 * stored data all belong to the server's origin. Everything else (the API, the Bible and dictionary data) goes to the
 * server over the network as usual.
 *
 * What the page can't do in a WebView by itself is done here: choosing photos and files, taking pictures and videos,
 * the microphone for voice messages, downloads, full-screen video, opening outside links in the browser, the bars'
 * colours, installing the app's own new builds (Updater), and Android's back (button and edge swipe; a finger held at the
 * edge does nothing, BackGesture): the page decides what it does, as its own back arrows (mobile/src/lib/back.ts).
 */
class MainActivity : Activity() {

    companion object {
        const val SERVER = "https://bible-study-app-production.up.railway.app"
        val HOST: String = Uri.parse(SERVER).host!!
        private const val PICK = 1
        private const val PERMS = 2
        private const val EVERY = 60_000L
    }

    private lateinit var web: WebView
    private lateinit var root: FrameLayout
    private lateinit var ui: UiUpdater
    private lateinit var updater: Updater
    private val main = Handler(Looper.getMainLooper())

    private var filePick: ValueCallback<Array<Uri>>? = null
    private var cameraFile: Uri? = null
    private var afterPermissions: ((Boolean) -> Unit)? = null
    private var fullscreen: View? = null
    private var fullscreenDone: WebChromeClient.CustomViewCallback? = null

    private val tick = object : Runnable {
        override fun run() {
            ui.check()
            updater.check(ask = true)
            main.postDelayed(this, EVERY)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        ui = UiUpdater(this) { main.post { web.evaluateJavascript("window.__bsUiReady ? window.__bsUiReady() : location.reload()", null) } }
        updater = Updater(this)
        root = FrameLayout(this)
        web = WebView(this)
        root.addView(web, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        setContentView(root)

        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false // (Moments' videos play by themselves, muted)
            allowFileAccess = false
            allowContentAccess = true
            textZoom = 100 // (the page has its own text size)
            setSupportZoom(false)
            setSupportMultipleWindows(false)
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            userAgentString = "$userAgentString BibleStudyShell/${updater.installed}"
        }
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true) // (video and post embeds in chat)
        web.addJavascriptInterface(Bridge(), "BibleStudyShell")
        web.webViewClient = Client()
        web.webChromeClient = Chrome()
        web.setDownloadListener { url, userAgent, disposition, mime, _ -> download(url, userAgent, disposition, mime) }

        if (savedInstanceState != null) web.restoreState(savedInstanceState) else web.loadUrl("$SERVER/")
        BackGesture.register(this) { back() }
    }

    /** Android's back: full-screen video closes; else the page goes back (window.__bsBack), or says to leave the app. */
    private fun back() {
        if (fullscreen != null) { web.webChromeClient?.onHideCustomView(); return }
        // (Left in the background, not closed: opened again, it's where it was. "null" is an error in the page: stay.)
        web.evaluateJavascript("window.__bsBack ? window.__bsBack() : false") { if (it == "false") moveTaskToBack(true) }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    override fun onResume() {
        super.onResume()
        web.onResume()
        updater.resume()
        main.removeCallbacks(tick)
        main.postDelayed(tick, 3000)
    }

    override fun onPause() {
        main.removeCallbacks(tick)
        web.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        updater.close()
        web.destroy()
        super.onDestroy()
    }

    @Deprecated("Android 12 and older (later ones: BackGesture)")
    override fun onBackPressed() = back()

    /** window.BibleStudyShell, for the page (mobile/src/lib/shell.ts). */
    inner class Bridge {
        @JavascriptInterface fun build(): Long = updater.installed
        @JavascriptInterface fun uiVersion(): Long = ui.inUse
        @JavascriptInterface fun checkUpdates() { main.post { ui.check(); updater.check(ask = true, quiet = false) } }
        @JavascriptInterface fun setBars(top: String, bottom: String, dark: Boolean) {
            main.post { bars(top, bottom, dark) }
        }
    }

    @Suppress("DEPRECATION")
    private fun bars(top: String, bottom: String, dark: Boolean) {
        try {
            window.statusBarColor = Color.parseColor(top)
            window.navigationBarColor = Color.parseColor(bottom)
            root.setBackgroundColor(Color.parseColor(bottom))
        } catch (_: IllegalArgumentException) { return }
        if (Build.VERSION.SDK_INT >= 30) {
            window.insetsController?.setSystemBarsAppearance(
                if (dark) 0 else WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS,
                WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS or WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS,
            )
        } else {
            window.decorView.systemUiVisibility = if (dark) 0 else View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
        }
    }

    private inner class Client : WebViewClient() {
        // The page's own files from the phone, as if from the server (see the class comment); the rest from the network.
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
            val u = request.url
            if (u.host != HOST || request.method != "GET") return null
            val path = u.path ?: "/"
            if (path.startsWith("/api/")) return null
            return ui.respond(path)
        }

        // The app's own pages here; anything else (links in chat and notes) in the phone's browser.
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val u = request.url
            if (u.host == HOST && (u.scheme == "https" || u.scheme == "http")) {
                if (u.path == "/api/app/apk") { updater.check(ask = true, quiet = false); return true }
                return false
            }
            if (!request.isForMainFrame) return false
            try { startActivity(Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: ActivityNotFoundException) { }
            return true
        }

        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            // (The page's process was stopped by Android: start again rather than close.)
            recreate()
            return true
        }
    }

    private inner class Chrome : WebChromeClient() {
        override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
            filePick?.onReceiveValue(null)
            filePick = callback
            val accept = params.acceptTypes.flatMap { it.split(",") }.map { it.trim() }.filter { it.isNotEmpty() }
            val video = accept.any { it.startsWith("video") }
            val image = accept.isEmpty() || accept.any { it.startsWith("image") }
            if (params.isCaptureEnabled && (video || image)) {
                withPermissions(arrayOf(Manifest.permission.CAMERA) + if (video) arrayOf(Manifest.permission.RECORD_AUDIO) else emptyArray()) { ok ->
                    if (!ok) { filePick?.onReceiveValue(null); filePick = null; return@withPermissions }
                    capture(video && !image)
                }
                return true
            }
            val pick = Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).apply {
                type = if (accept.size == 1 && !accept[0].startsWith(".")) accept[0] else "*/*"
                val mimes = accept.filter { !it.startsWith(".") }
                if (mimes.size > 1) putExtra(Intent.EXTRA_MIME_TYPES, mimes.toTypedArray())
                if (params.mode == FileChooserParams.MODE_OPEN_MULTIPLE) putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
            }
            val choose = Intent.createChooser(pick, null)
            // (With a camera option for photos and videos.)
            if (image || video) {
                val extra = mutableListOf<Intent>()
                if (image) cameraIntent(false)?.let { extra += it }
                if (video) extra += Intent(MediaStore.ACTION_VIDEO_CAPTURE)
                if (extra.isNotEmpty() && hasCamera()) choose.putExtra(Intent.EXTRA_INITIAL_INTENTS, extra.toTypedArray())
            }
            return try { startActivityForResult(choose, PICK); true } catch (_: ActivityNotFoundException) { filePick = null; false }
        }

        override fun onPermissionRequest(request: PermissionRequest) {
            val wanted = mutableListOf<String>()
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE in request.resources) wanted += Manifest.permission.RECORD_AUDIO
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE in request.resources) wanted += Manifest.permission.CAMERA
            if (request.origin.host != HOST || wanted.isEmpty()) { request.deny(); return }
            main.post { withPermissions(wanted.toTypedArray()) { ok -> if (ok) request.grant(request.resources) else request.deny() } }
        }

        override fun onShowCustomView(view: View, callback: CustomViewCallback) {
            fullscreen?.let { onHideCustomView() }
            fullscreen = view
            fullscreenDone = callback
            root.addView(view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            if (Build.VERSION.SDK_INT >= 30) window.insetsController?.let {
                it.hide(WindowInsets.Type.systemBars())
                it.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            }
        }

        override fun onHideCustomView() {
            fullscreen?.let { root.removeView(it) }
            fullscreen = null
            fullscreenDone?.onCustomViewHidden()
            fullscreenDone = null
            if (Build.VERSION.SDK_INT >= 30) window.insetsController?.show(WindowInsets.Type.systemBars())
        }
    }

    private fun hasCamera() = packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)

    private fun cameraIntent(video: Boolean): Intent? {
        if (video) return Intent(MediaStore.ACTION_VIDEO_CAPTURE)
        val dir = File(cacheDir, "camera").apply { mkdirs() }
        val file = File(dir, "photo-${System.currentTimeMillis()}.jpg")
        val uri = FileProvider.getUriForFile(this, "$packageName.files", file)
        cameraFile = uri
        return Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, uri)
            .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }

    private fun capture(video: Boolean) {
        try { startActivityForResult(cameraIntent(video)!!, PICK) } catch (_: Exception) { filePick?.onReceiveValue(null); filePick = null }
    }

    @Deprecated("Activity results, as the framework gives them")
    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != PICK) return
        val cb = filePick ?: return
        filePick = null
        if (resultCode != RESULT_OK) { cb.onReceiveValue(null); cameraFile = null; return }
        val uris = mutableListOf<Uri>()
        data?.clipData?.let { c -> for (i in 0 until c.itemCount) uris += c.getItemAt(i).uri }
        data?.data?.let { if (it !in uris) uris += it }
        if (uris.isEmpty()) cameraFile?.let { uris += it } // (a photo taken: written where we asked)
        cameraFile = null
        cb.onReceiveValue(if (uris.isEmpty()) null else uris.toTypedArray())
    }

    private fun withPermissions(perms: Array<String>, then: (Boolean) -> Unit) {
        val missing = perms.filter { checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }
        if (missing.isEmpty()) { then(true); return }
        afterPermissions = then
        requestPermissions(missing.toTypedArray(), PERMS)
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode != PERMS) return
        val then = afterPermissions ?: return
        afterPermissions = null
        then(grantResults.isNotEmpty() && grantResults.all { it == PackageManager.PERMISSION_GRANTED })
    }

    /** A download the page started (Save Video, a file in chat): into Downloads, with the system's notice. */
    private fun download(url: String, userAgent: String, disposition: String?, mime: String?) {
        val u = Uri.parse(url)
        if (u.host == HOST && u.path == "/api/app/apk") { updater.check(ask = true, quiet = false); return }
        if (!url.startsWith("https://") && !url.startsWith("http://")) {
            Toast.makeText(this, "This file can't be saved here", Toast.LENGTH_SHORT).show()
            return
        }
        val name = URLUtil.guessFileName(url, disposition, mime)
        try {
            val req = DownloadManager.Request(u)
                .addRequestHeader("User-Agent", userAgent)
                .setTitle(name)
                .setMimeType(mime)
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name)
            (getSystemService(DOWNLOAD_SERVICE) as DownloadManager).enqueue(req)
            Toast.makeText(this, "Saving $name…", Toast.LENGTH_SHORT).show()
        } catch (e: Exception) {
            Toast.makeText(this, "Couldn't save: ${e.message}", Toast.LENGTH_LONG).show()
        }
    }
}
