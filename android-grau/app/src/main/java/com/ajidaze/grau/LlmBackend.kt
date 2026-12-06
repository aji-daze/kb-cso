package com.ajidaze.grau

/** 端末内 LLM の差し替え口。MediaPipe 以外（llama.cpp など）に変えるときはこの実装を足す。 */
interface LlmBackend {
    /** none / loading / ready / error */
    val state: String
    val message: String
    fun load(modelPath: String, onDone: (ok: Boolean) -> Unit)
    /** onToken(chunk, done)。失敗は onError。呼び出しスレッドは問わない（内部で別スレッドを使う） */
    fun generate(id: String, prompt: String, maxTokens: Int, temperature: Float,
                 onToken: (String, Boolean) -> Unit, onError: (String) -> Unit)
    fun cancel(id: String)
    fun close()
}
