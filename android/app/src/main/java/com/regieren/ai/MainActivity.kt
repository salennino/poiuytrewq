package com.regieren.ai

import android.annotation.SuppressLint
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.provider.DocumentsContract
import android.util.Base64
import android.view.View
import android.webkit.CookieManager
import android.webkit.DownloadListener
import android.webkit.MimeTypeMap
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.net.toUri
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

class MainActivity : AppCompatActivity() {
    private lateinit var webView: WebView
    private lateinit var swipeRefresh: SwipeRefreshLayout
    private lateinit var loadingView: View
    private lateinit var errorView: View
    private var fileCallback: ValueCallback<Array<Uri>>? = null

    private val filePicker = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val uris = if (result.resultCode == RESULT_OK) {
            WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
        } else null
        fileCallback?.onReceiveValue(uris)
        fileCallback = null
    }

    private val folderPicker = registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
        if (uri == null) return@registerForActivityResult
        val flags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
        try { contentResolver.takePersistableUriPermission(uri, flags) } catch (_: Exception) { }
        readProjectFolder(uri)
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        webView = findViewById(R.id.webView)
        swipeRefresh = findViewById(R.id.swipeRefresh)
        loadingView = findViewById(R.id.loadingView)
        errorView = findViewById(R.id.errorView)

        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, false)
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            loadsImagesAutomatically = true
            mediaPlaybackRequiresUserGesture = true
            builtInZoomControls = false
            displayZoomControls = false
            setSupportZoom(false)
            allowFileAccess = false
            allowContentAccess = true
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            userAgentString = "$userAgentString RegierenAI-Android/1.0"
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            webView.settings.safeBrowsingEnabled = true
        }

        swipeRefresh.setColorSchemeColors(0xFFFFFFFF.toInt())
        swipeRefresh.setProgressBackgroundColorSchemeColor(0xFF202020.toInt())
        swipeRefresh.setOnRefreshListener {
            loadWorkspace("file:///android_asset/index.html")
        }
        webView.setOnScrollChangeListener { _, _, scrollY, _, _ ->
            swipeRefresh.isEnabled = scrollY == 0
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                view: WebView?,
                callback: ValueCallback<Array<Uri>>?,
                params: FileChooserParams?
            ): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = callback ?: return false
                return try {
                    val intent = params?.createIntent() ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                        type = "image/*"
                        addCategory(Intent.CATEGORY_OPENABLE)
                    }
                    filePicker.launch(intent)
                    true
                } catch (_: ActivityNotFoundException) {
                    fileCallback = null
                    Toast.makeText(this@MainActivity, "No file picker is available", Toast.LENGTH_SHORT).show()
                    false
                }
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val url = request?.url ?: return false
                return if (url.scheme == "file") false else {
                    openExternal(url)
                    true
                }
            }

            override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                loadingView.visibility = View.VISIBLE
                errorView.visibility = View.GONE
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                loadingView.visibility = View.GONE
                errorView.visibility = View.GONE
                webView.visibility = View.VISIBLE
                swipeRefresh.isRefreshing = false
            }

            override fun onReceivedError(view: WebView?, request: WebResourceRequest?, error: android.webkit.WebResourceError?) {
                if (request?.isForMainFrame == true) showOffline()
            }

            override fun onRenderProcessGone(view: WebView?, detail: android.webkit.RenderProcessGoneDetail?): Boolean {
                if (view !== webView) return false
                webView.destroy()
                showError(getString(R.string.offline_title), "The workspace renderer stopped unexpectedly. Tap Try again to reopen Regieren AI.")
                return true
            }
        }

        webView.setDownloadListener(DownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            handleDownload(url, userAgent, contentDisposition, mimeType)
        })

        findViewById<View>(R.id.retryButton).setOnClickListener { loadWorkspace("file:///android_asset/index.html") }
        findViewById<View>(R.id.browserButton).setOnClickListener {
            loadWorkspace("file:///android_asset/index.html")
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) webView.goBack() else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })

        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 101)
        }

        webView.addJavascriptInterface(object : Any() {
            @android.webkit.JavascriptInterface
            fun notify(title: String, body: String) {
                runOnUiThread { Toast.makeText(this@MainActivity, "$title — $body", Toast.LENGTH_LONG).show() }
            }
            @android.webkit.JavascriptInterface
            fun requestProjectFolder() {
                runOnUiThread { folderPicker.launch(null) }
            }
            @android.webkit.JavascriptInterface
            fun requestNotifications() {
                runOnUiThread {
                    if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                        requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 102)
                    }
                }
            }
        }, "RegierenNative")

        if (savedInstanceState != null) webView.restoreState(savedInstanceState)
        else loadWorkspace("file:///android_asset/index.html")
    }

    private fun loadWorkspace(url: String) {
        errorView.visibility = View.GONE
        loadingView.visibility = View.VISIBLE
        webView.visibility = View.VISIBLE
        webView.loadUrl(url)
        loadingView.postDelayed({
            if (loadingView.visibility == View.VISIBLE) {
                loadingView.visibility = View.GONE
                webView.visibility = View.VISIBLE
            }
        }, 6000)
    }

    private fun showOffline() {
        swipeRefresh.isRefreshing = false
        showError(getString(R.string.offline_title), getString(R.string.offline_message))
    }

    private fun showError(title: String, message: String) {
        loadingView.visibility = View.GONE
        webView.visibility = View.GONE
        errorView.visibility = View.VISIBLE
        findViewById<TextView>(R.id.errorTitle).text = title
        findViewById<TextView>(R.id.errorMessage).text = message
    }

    private fun handleDownload(url: String, userAgent: String?, contentDisposition: String?, mimeType: String?) {
        when {
            url.startsWith("data:") -> saveDataUrl(url, contentDisposition, mimeType)
            url.startsWith("blob:") -> {
                val script = """
                    (async () => {
                      try {
                        const response = await fetch(${JSONObject.quote(url)});
                        const blob = await response.blob();
                        return await new Promise((resolve, reject) => {
                          const reader = new FileReader();
                          reader.onload = () => resolve(reader.result);
                          reader.onerror = reject;
                          reader.readAsDataURL(blob);
                        });
                      } catch (_) { return ""; }
                    })()
                """.trimIndent()
                webView.evaluateJavascript(script) { encoded ->
                    try {
                        val dataUrl = JSONArray("[$encoded]").getString(0)
                        if (dataUrl.startsWith("data:")) saveDataUrl(dataUrl, contentDisposition, mimeType)
                        else Toast.makeText(this, "This download is no longer available", Toast.LENGTH_SHORT).show()
                    } catch (_: Exception) {
                        Toast.makeText(this, "Could not read the generated file", Toast.LENGTH_SHORT).show()
                    }
                }
            }
            url.startsWith("https://") || url.startsWith("http://") -> try {
                val request = DownloadManager.Request(url.toUri()).apply {
                    setMimeType(mimeType)
                    addRequestHeader("User-Agent", userAgent)
                    addRequestHeader("Cookie", CookieManager.getInstance().getCookie(url))
                    setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, URLUtil.guessFileName(url, contentDisposition, mimeType))
                    setTitle("Regieren AI")
                    setDescription("Saving your generated file")
                }
                getSystemService(DownloadManager::class.java).enqueue(request)
                Toast.makeText(this, "Download started", Toast.LENGTH_SHORT).show()
            } catch (_: Exception) {
                openExternal(url.toUri())
            }
            else -> openExternal(url.toUri())
        }
    }

    private fun saveDataUrl(dataUrl: String, contentDisposition: String?, mimeType: String?) {
        try {
            val comma = dataUrl.indexOf(',')
            require(comma > 0 && dataUrl.substring(0, comma).endsWith(";base64"))
            val resolvedMime = dataUrl.substring(5, comma).substringBefore(';').ifBlank { mimeType ?: "application/octet-stream" }
            val bytes = Base64.decode(dataUrl.substring(comma + 1), Base64.DEFAULT)
            val extension = MimeTypeMap.getSingleton().getExtensionFromMimeType(resolvedMime) ?: "bin"
            val filename = if (contentDisposition?.contains("filename=") == true) {
                URLUtil.guessFileName("", contentDisposition, resolvedMime)
            } else "regieren-${System.currentTimeMillis()}.$extension"

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val values = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, filename)
                    put(MediaStore.Downloads.MIME_TYPE, resolvedMime)
                    put(MediaStore.Downloads.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/Regieren AI")
                    put(MediaStore.Downloads.IS_PENDING, 1)
                }
                val uri = contentResolver.insert(MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), values)
                    ?: error("Could not create download")
                contentResolver.openOutputStream(uri)?.use { it.write(bytes) } ?: error("Could not open download")
                values.clear()
                values.put(MediaStore.Downloads.IS_PENDING, 0)
                contentResolver.update(uri, values, null, null)
            } else {
                val directory = File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "Regieren AI").apply { mkdirs() }
                File(directory, filename).outputStream().use { it.write(bytes) }
            }
            Toast.makeText(this, getString(R.string.download_complete), Toast.LENGTH_SHORT).show()
        } catch (_: Exception) {
            Toast.makeText(this, "Could not save the generated file", Toast.LENGTH_SHORT).show()
        }
    }

    private fun openExternal(uri: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, "No application can open this link", Toast.LENGTH_SHORT).show()
        }
    }

    private fun isOnline(): Boolean {
        val manager = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val network = manager.activeNetwork ?: return false
        val capabilities = manager.getNetworkCapabilities(network) ?: return false
        return capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    private fun readProjectFolder(root: Uri) {
        val parts = mutableListOf<String>()
        fun visit(folderUri: Uri, prefix: String) {
            if (parts.joinToString("\n").length > 300_000) return
            val documentId = DocumentsContract.getDocumentId(folderUri)
            val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(root, documentId)
            contentResolver.query(childrenUri, arrayOf(DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_MIME_TYPE), null, null, null)?.use { cursor ->
                val idIndex = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DOCUMENT_ID)
                val nameIndex = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DISPLAY_NAME)
                val mimeIndex = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_MIME_TYPE)
                while (cursor.moveToNext()) {
                    if (parts.joinToString("\n").length > 300_000) break
                    val id = cursor.getString(idIndex)
                    val name = cursor.getString(nameIndex) ?: continue
                    val mime = cursor.getString(mimeIndex) ?: ""
                    val path = if (prefix.isBlank()) name else "$prefix/$name"
                    if (mime == DocumentsContract.Document.MIME_TYPE_DIR) {
                        if (name != "node_modules" && name != ".git" && name != "build" && name != "dist") {
                            visit(DocumentsContract.buildDocumentUriUsingTree(root, id), path)
                        }
                    } else if (name.matches(Regex("(?i).*\\.(txt|md|html?|css|js|jsx|ts|tsx|json|xml|ya?ml|env|kts?|java|py|php|c|cpp|h|sh|csv|rtf|odt)$"))) {
                        val uri = DocumentsContract.buildDocumentUriUsingTree(root, id)
                        try {
                            contentResolver.openInputStream(uri)?.bufferedReader()?.use { reader ->
                                val text = reader.readText().take(40_000)
                                parts.add("--- $path ---\n$text")
                            }
                        } catch (_: Exception) { }
                    }
                }
            }
        }
        visit(root, "")
        val context = parts.joinToString("\n\n").take(300_000)
        runOnUiThread {
            val json = JSONObject.quote(context)
            webView.evaluateJavascript("window.dispatchEvent(new CustomEvent('regieren-project-folder',{detail:{text:$json}}))", null)
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        webView.saveState(outState)
        super.onSaveInstanceState(outState)
    }

    override fun onDestroy() {
        fileCallback?.onReceiveValue(null)
        fileCallback = null
        if (::webView.isInitialized) {
            webView.stopLoading()
            webView.webChromeClient = null
            webView.destroy()
        }
        super.onDestroy()
    }
}
