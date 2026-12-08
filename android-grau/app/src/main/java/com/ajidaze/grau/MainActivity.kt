package com.ajidaze.grau

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.ViewGroup
import android.view.WindowInsets
import android.webkit.ConsoleMessage
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.app.Activity

/** Grau の外殻。assets/grau/index.html を全画面の WebView で開く。 */
class MainActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var bridge: GrauBridge
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    @Volatile private var pendingTalk: String? = null
    fun takePendingTalk(): String? { val t = pendingTalk; pendingTalk = null; return t }
    private val backend: LlmBackend by lazy { MediaPipeBackend(applicationContext) }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        val root = FrameLayout(this)
        root.setBackgroundColor(Color.parseColor("#1C2230"))
        web = WebView(this)
        web.setBackgroundColor(Color.parseColor("#1C2230"))
        root.addView(web, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        setContentView(root)
        pendingTalk = intent?.getStringExtra(Notifier.EXTRA_TALK)
        Notifier.ensureChannel(this)
        Notifier.schedule(this)

        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false)
            root.setOnApplyWindowInsetsListener { v, ins ->
                val i = ins.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.ime() or WindowInsets.Type.displayCutout())
                v.setPadding(i.left, i.top, i.right, i.bottom)
                WindowInsets.CONSUMED
            }
        }

        val s = web.settings
        s.javaScriptEnabled = true
        s.domStorageEnabled = true
        s.allowFileAccess = true
        @Suppress("DEPRECATION") run {
            s.allowFileAccessFromFileURLs = true       // iframe（grau3d.html）・persona.json を file:// で読む
            s.allowUniversalAccessFromFileURLs = true
        }
        s.mediaPlaybackRequiresUserGesture = false
        s.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW

        bridge = GrauBridge(this, web, backend)
        web.addJavascriptInterface(bridge, "GrauNative")
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, r: android.webkit.WebResourceRequest): Boolean {
                if (r.url.scheme == "file") return false
                try { startActivity(Intent(Intent.ACTION_VIEW, r.url)) } catch (_: Exception) {}
                return true
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(m: ConsoleMessage): Boolean {
                android.util.Log.d("GrauWeb", "${m.message()} (${m.sourceId()}:${m.lineNumber()})"); return true
            }
            override fun onShowFileChooser(v: WebView, cb: ValueCallback<Array<Uri>>, p: FileChooserParams): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = cb
                val i = Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                return try { startActivityForResult(i, 1); true } catch (e: Exception) { fileCallback = null; false }
            }
        }
        if (state != null) web.restoreState(state)
        if (web.url == null) web.loadUrl("file:///android_asset/grau/index.html")
        web.postDelayed({ Updater.check(this) }, 3000)
        Thread { bridge.autoLoad() }.start()
    }

    override fun onSaveInstanceState(out: Bundle) { super.onSaveInstanceState(out); web.saveState(out) }

    override fun onNewIntent(i: Intent) {
        super.onNewIntent(i)
        setIntent(i)
        val t = i.getStringExtra(Notifier.EXTRA_TALK)
        if (t != null) { pendingTalk = t; web.evaluateJavascript("window.grauCheckPending&&window.grauCheckPending()", null) }
    }

    override fun onResume() { super.onResume(); web.evaluateJavascript("window.grauOnShow&&window.grauOnShow()", null) }

    @Deprecated("Deprecated in Java")
    override fun onRequestPermissionsResult(code: Int, perms: Array<out String>, res: IntArray) {
        super.onRequestPermissionsResult(code, perms, res)
        Notifier.schedule(this)
    }

    override fun onPause() { super.onPause(); web.evaluateJavascript("window.grauOnHide&&window.grauOnHide()", null) }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(req: Int, res: Int, data: Intent?) {
        val uri = if (res == RESULT_OK) data?.data else null
        when (req) {
            1 -> { fileCallback?.onReceiveValue(if (uri != null) arrayOf(uri) else null); fileCallback = null }
            GrauBridge.REQ_MODEL -> bridge.onModelPicked(uri)
            GrauBridge.REQ_SAVE -> bridge.onSavePicked(uri)
            GrauBridge.REQ_CONTODO -> bridge.onContodoPicked(uri)
            GrauBridge.REQ_SYNC -> bridge.onSyncPicked(uri)
            else -> super.onActivityResult(req, res, data)
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        web.evaluateJavascript("(window.grauBack&&window.grauBack())||false") { r ->
            if (r != "true") finish()
        }
    }
}
