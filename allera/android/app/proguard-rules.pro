# OkHttp and Okio ship their own consumer rules; these keep reflection-free paths intact.
-dontwarn okhttp3.**
-dontwarn okio.**
-keep class okhttp3.** { *; }
-keep interface okhttp3.** { *; }
-keep class com.allera.agent.AlleraExecutionCore** { *; }
-keep class com.allera.agent.AIManager** { *; }
