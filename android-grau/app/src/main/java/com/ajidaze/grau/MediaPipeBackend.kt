package com.ajidaze.grau

import android.content.Context
import com.google.mediapipe.tasks.genai.llminference.LlmInference
import com.google.mediapipe.tasks.genai.llminference.LlmInferenceSession
import java.util.concurrent.Executors

class MediaPipeBackend(private val ctx: Context) : LlmBackend {
    @Volatile override var state = "none"; private set
    @Volatile override var message = ""; private set

    private val exec = Executors.newSingleThreadExecutor()   // 推論は1本ずつ・メインスレッド外
    private var llm: LlmInference? = null
    @Volatile private var session: LlmInferenceSession? = null
    @Volatile private var cancelled = HashSet<String>()

    override fun load(modelPath: String, onDone: (Boolean) -> Unit) {
        state = "loading"; message = ""
        exec.execute {
            try {
                llm?.close(); llm = null
                val opts = LlmInference.LlmInferenceOptions.builder()
                    .setModelPath(modelPath)
                    .setMaxTokens(3072)
                    .build()
                llm = LlmInference.createFromOptions(ctx, opts)
                state = "ready"
                onDone(true)
            } catch (e: Throwable) {
                state = "error"; message = e.message ?: e.toString()
                onDone(false)
            }
        }
    }

    override fun generate(id: String, prompt: String, maxTokens: Int, temperature: Float,
                          onToken: (String, Boolean) -> Unit, onError: (String) -> Unit) {
        exec.execute {
            val engine = llm
            if (engine == null) { onError("モデルが読み込まれていません"); return@execute }
            synchronized(cancelled) { cancelled.remove(id) }
            val lock = Object()
            var finished = false
            var chars = 0
            val cap = maxTokens * 3   // 出力の長さを文字数でゆるく制限
            try {
                val sopts = LlmInferenceSession.LlmInferenceSessionOptions.builder()
                    .setTemperature(temperature)
                    .setTopK(40)
                    .build()
                val s = LlmInferenceSession.createFromOptions(engine, sopts)
                session = s
                s.addQueryChunk(prompt)
                s.generateResponseAsync { partial, done ->
                    val stop = synchronized(cancelled) { cancelled.contains(id) }
                    chars += partial.length
                    if (!stop) onToken(partial, done)
                    if ((stop || chars > cap) && !done) {
                        try { s.cancelGenerateResponseAsync() } catch (_: Throwable) {}
                        onToken("", true)
                        synchronized(lock) { finished = true; lock.notifyAll() }
                    } else if (done) {
                        synchronized(lock) { finished = true; lock.notifyAll() }
                    }
                }
                // 1件ずつ処理するため、終わるまでこのスレッドで待つ
                val deadline = System.currentTimeMillis() + 180_000   // 応答が来ないまま固まるのを防ぐ
                synchronized(lock) { while (!finished && System.currentTimeMillis() < deadline) lock.wait(500) }
                if (!finished) {
                    try { s.cancelGenerateResponseAsync() } catch (_: Throwable) {}
                    onError("ローカルモデルの応答が3分以内に終わりませんでした")
                }
                s.close(); session = null
            } catch (e: Throwable) {
                onError(e.message ?: e.toString())
            }
        }
    }

    override fun cancel(id: String) {
        synchronized(cancelled) { cancelled.add(id) }
        try { session?.cancelGenerateResponseAsync() } catch (_: Throwable) {}
    }

    override fun close() {
        try { llm?.close() } catch (_: Throwable) {}
        llm = null; state = "none"
    }
}
