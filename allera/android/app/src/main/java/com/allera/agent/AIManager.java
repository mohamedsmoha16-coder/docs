package com.allera.agent;

import android.content.Context;

/**
 * يملك Context التطبيق ومفتاح المزود الاختياري، ويمرر أوامر /execute إلى AlleraExecutionCore.
 * مفتاح المزود اختياري (SO-7): بدونه تُعاد رسالة واضحة من المحرك، ولا يُستخدم مفتاح مضمّن في الكود.
 */
public final class AIManager {

    public interface ResponseCallback {
        void onStatus(String status);
        void onToolResult(String name, String content);
        void onResponse(String text);
        void onError(String error);
    }

    private final Context context;
    private final String apiKey;

    public AIManager(Context context, String apiKey) {
        this.context = context.getApplicationContext();
        this.apiKey = apiKey == null ? "" : apiKey;
    }

    public Context getContext() { return context; }

    /** يعيد true إذا كانت الرسالة أمراً من أوامر المحرك وتمت معالجتها */
    public boolean handleExecuteCommand(String message, ResponseCallback callback) {
        return AlleraExecutionCore.handle(message, context, apiKey, callback);
    }
}
