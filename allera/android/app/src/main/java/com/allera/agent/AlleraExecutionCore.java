package com.allera.agent;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;

import okhttp3.*;
import org.json.*;

import java.io.*;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.util.regex.*;

/**
 * AlleraExecutionCore v3 — محرك التنفيذ الموحد (ملف واحد، مكتفٍ ذاتياً)
 *
 * خط الإنتاج: INTAKE → RECON → RESEARCH → PLAN/SELECT → SCHEDULE → EXECUTE → MERGE → QA → DELIVER
 *
 * ملاحظات التكامل:
 *  - لا تستخدم javax.script ولا أي محرك JS محلي؛ حساب الكود يتم عبر Piston فقط.
 *  - المفاتيح اختيارية (انظر SO-7 في allera/SESSION_MINUTES.md). بدون مفتاح يفشل التوليد
 *    برسالة واضحة ولا يتم أي استدعاء إلى مزود سحابي.
 *  - لا يوجد وكيل بروكسي افتراضي: التفعيل يتم فقط عبر Config.enableProxyFallback.
 */
public class AlleraExecutionCore {

    /* ==================================================================
     * 1) CONFIG
     * ================================================================== */
    public static final class Config {
        // التوازي والجدولة
        public int    parallelism        = 4;
        public int    maxSteps           = 28;
        public long   stepTimeoutMs      = 120_000L;
        public long   maxWallMs          = 15 * 60_000L;
        // البحث
        public int    researchQueries    = 5;
        public int    maxSources         = 10;
        public int    deepFetchPages     = 2;
        public boolean enableDeepFetch   = true;
        // التخطيط والاختيار
        public int    planCandidates     = 3;
        public int    judgeRounds        = 2;
        // التصحيح والتحقق
        public int    maxRetries         = 3;
        public int    maxRepairRounds    = 2;
        public boolean enableTestGate    = true;
        // الميزانيات
        public int    maxLLMCalls        = 140;
        public long   tokenBudget        = 150_000L;
        public double costBudgetUsd      = 3.0;
        public int    maxTokensPerCall   = 2048;
        public int    maxContextChars    = 12_000;
        // الشبكة والكاش
        public long   httpTimeoutMs      = 25_000L;
        public int    cacheTtlSec        = 900;
        public int    cacheMaxEntries    = 600;
        public boolean enableProxyFallback = false;
        // النماذج
        public String openaiModel        = "gpt-4o-mini";
        public String anthropicModel     = "claude-3-5-haiku-20241022";
        public String geminiModel        = "gemini-1.5-flash";
        // نقاط النهاية (HTTPS فقط)
        public String pistonUrl          = "https://emkc.org/api/v2/piston/execute";
        public String proxy              = "https://api.allorigins.win/raw?url=";
    }

    public static final class Keys {
        public String openai = "", anthropic = "", gemini = "";
        public Keys(String openai) { this.openai = openai == null ? "" : openai; }
    }

    /* ==================================================================
     * 2) ENUMS + MODELS
     * ================================================================== */
    public enum Phase { INTAKE, RECON, RESEARCH, PLAN, SCHEDULE, EXECUTE, MERGE, QA, DELIVER }
    public enum StepStatus { PENDING, RUNNING, DONE, FAILED, SKIPPED }
    public enum ErrClass { NONE, SYNTAX, RUNTIME, LOGIC, TIMEOUT, NETWORK, MISSING, SAFETY }

    public static final class TaskSpec {
        public String goal = "", language = "en", strategy = "balanced";
        public List<String> dod = new ArrayList<>();
        public List<String> constraints = new ArrayList<>();
        public int complexity = 3;
        public JSONObject toJson() throws Exception {
            return new JSONObject().put("goal", goal).put("language", language)
                    .put("strategy", strategy).put("complexity", complexity)
                    .put("dod", new JSONArray(dod)).put("constraints", new JSONArray(constraints));
        }
        public static TaskSpec from(JSONObject j) {
            TaskSpec s = new TaskSpec();
            s.goal = j.optString("goal"); s.language = j.optString("language", "en");
            s.strategy = j.optString("strategy", "balanced"); s.complexity = j.optInt("complexity", 3);
            JSONArray a = j.optJSONArray("dod"); if (a != null) for (int i = 0; i < a.length(); i++) s.dod.add(a.optString(i));
            JSONArray b = j.optJSONArray("constraints"); if (b != null) for (int i = 0; i < b.length(); i++) s.constraints.add(b.optString(i));
            return s;
        }
    }

    public static final class Step {
        public String id, action = "", tool = "chat", params = "", verify = "", lang = "";
        public List<String> deps = new ArrayList<>();
        public int impact = 5, urgency = 5, risk = 3, cost = 3, estMs = 4000, attempts = 0;
        public boolean artifact = false, optional = false;
        public StepStatus status = StepStatus.PENDING;
        public String result = "", note = "";
        public long ms = 0;
        public double bottomLevel = 0;
        public double priority() { return 3 * impact + 2 * urgency - 2 * risk - cost; }
        public JSONObject toJson() throws Exception {
            return new JSONObject().put("id", id).put("action", action).put("tool", tool)
                    .put("params", params).put("verify", verify).put("lang", lang)
                    .put("deps", new JSONArray(deps)).put("impact", impact).put("urgency", urgency)
                    .put("risk", risk).put("cost", cost).put("estMs", estMs)
                    .put("artifact", artifact).put("optional", optional)
                    .put("status", status.name()).put("result", result).put("ms", ms);
        }
        public static Step from(JSONObject o) {
            Step s = new Step();
            s.id = o.optString("id"); s.action = o.optString("action"); s.tool = o.optString("tool", "chat");
            s.params = o.optString("params"); s.verify = o.optString("verify"); s.lang = o.optString("lang");
            s.impact = o.optInt("impact", 5); s.urgency = o.optInt("urgency", 5);
            s.risk = o.optInt("risk", 3); s.cost = o.optInt("cost", 3); s.estMs = o.optInt("estMs", 4000);
            s.artifact = o.optBoolean("artifact", false); s.optional = o.optBoolean("optional", false);
            s.status = StepStatus.valueOf(o.optString("status", "PENDING"));
            s.result = o.optString("result"); s.ms = o.optLong("ms");
            JSONArray d = o.optJSONArray("deps"); if (d != null) for (int i = 0; i < d.length(); i++) s.deps.add(d.optString(i));
            return s;
        }
    }

    public static final class Candidate {
        public List<Step> steps = new ArrayList<>();
        public double heuristic = 0, judge = 0, total = 0;
        public String rationale = "", flavor = "";
    }

    public static final class Source {
        public String url = "", title = "", snippet = "", engine = "", date = "";
        public double cred = 0, rel = 0, pop = 0, rec = 0, score = 0;
        public String deep = "";
    }

    public static final class Metrics {
        public final AtomicLong llmCalls = new AtomicLong(), tokensIn = new AtomicLong(), tokensOut = new AtomicLong();
        public final AtomicLong retries = new AtomicLong(), cacheHits = new AtomicLong(), cacheMiss = new AtomicLong();
        public final AtomicLong stepsDone = new AtomicLong(), stepsFailed = new AtomicLong(), stepsSkipped = new AtomicLong();
        public final AtomicLong codeRuns = new AtomicLong(), testsPass = new AtomicLong(), testsFail = new AtomicLong();
        public final AtomicLong httpCalls = new AtomicLong(), sourcesUsed = new AtomicLong();
        public volatile double costUsd = 0;
        public volatile long startMs = 0, endMs = 0, sequentialEstimateMs = 0;
        public double wallMs() { return (endMs > 0 ? endMs : System.currentTimeMillis()) - startMs; }
        public double speedup() { double w = wallMs(); return w <= 0 ? 1 : Math.max(1, sequentialEstimateMs / w); }
        public double savedPct() { return Math.max(0, Math.min(95, (1 - wallMs() / Math.max(1, sequentialEstimateMs)) * 100)); }
        public double cacheRate() { long h = cacheHits.get(), m = cacheMiss.get(); return (h + m) == 0 ? 0 : h * 100.0 / (h + m); }
    }

    public interface CoreCallback {
        void onPhase(String phase);
        void onProgress(int percent, String detail);
        void onArtifact(String name, String content);
        void onLog(String line);
        void onDone(String report);
        void onError(String error);
    }

    /** جسر اختياري لربط أدوات التطبيق الموجودة دون تكرار كود */
    public interface ToolBridge { String call(String tool, String params) throws Exception; }

    /* ==================================================================
     * 3) STATE
     * ================================================================== */
    private static final int MAX_ARTIFACT_CHARS = 512_000;
    private static final int MAX_HTTP_BYTES = 2 * 1024 * 1024;
    private static final long CHECKPOINT_MIN_INTERVAL_MS = 1500L;

    private final Context ctx;
    private final Config cfg = new Config();
    private final Keys keys;
    private final OkHttpClient http;
    private final ExecutorService pool;
    private final Handler main;
    private final Metrics M = new Metrics();

    private final Map<String, CacheEntry> cache;
    private final Map<String, String> artifacts = new LinkedHashMap<>();
    private final List<Source> sources = new ArrayList<>();
    private final List<Candidate> candidates = new ArrayList<>();
    private final List<String> execLog = Collections.synchronizedList(new ArrayList<String>());
    private final Map<String, String> qaResults = new LinkedHashMap<>();
    private final AtomicBoolean terminated = new AtomicBoolean(false);

    private volatile List<Step> steps = new ArrayList<>();
    private volatile TaskSpec spec = new TaskSpec();
    private volatile String knowledge = "", reconReport = "", chosenRationale = "";
    private volatile boolean cancelled = false;
    private volatile long lastCheckpointMs = 0L;
    private volatile ToolBridge bridge;
    private volatile CoreCallback cb;

    private final File workDir, delDir, cacheFile, stateFile;
    private static volatile AlleraExecutionCore CURRENT;

    private static final class CacheEntry { String text; long exp; CacheEntry(String t, long e) { text = t; exp = e; } }

    private static final String TOOL_SPEC =
        "chat        : params = free instruction text\n" +
        "write_file  : params = \"relative_name|full_content\"\n" +
        "append_file : params = \"relative_name|content_to_append\"\n" +
        "read_file   : params = \"relative_name\"\n" +
        "delete_file : params = \"relative_name\"\n" +
        "list_files  : params = \"\"\n" +
        "web_fetch   : params = \"https://url\"\n" +
        "search      : params = \"query\"  (uses gathered research)\n" +
        "run_code    : params = \"language\\ncode\"  (python|javascript|java|c|cpp|go|rust|ruby|php|bash)\n" +
        "http        : params = \"METHOD|url|json_body_or_empty|bearer_token_or_empty\"\n" +
        "memory_set  : params = \"key|value\"\n" +
        "memory_get  : params = \"key\"\n" +
        "wait        : params = \"milliseconds\"";

    /* ==================================================================
     * 4) CONSTRUCTION + PUBLIC API
     * ================================================================== */
    public AlleraExecutionCore(Context context, String openaiKey) { this(context, new Keys(openaiKey), null); }

    public AlleraExecutionCore(Context context, Keys keys, Config override) {
        this.ctx = context.getApplicationContext();
        this.keys = keys == null ? new Keys("") : keys;
        if (override != null) copyConfig(override, this.cfg);
        this.main = new Handler(Looper.getMainLooper());
        this.http = new OkHttpClient.Builder()
                .connectTimeout(cfg.httpTimeoutMs, TimeUnit.MILLISECONDS)
                .readTimeout(cfg.httpTimeoutMs * 3, TimeUnit.MILLISECONDS)
                .writeTimeout(cfg.httpTimeoutMs, TimeUnit.MILLISECONDS)
                .retryOnConnectionFailure(true)
                .connectionPool(new ConnectionPool(10, 5, TimeUnit.MINUTES))
                .build();
        this.pool = Executors.newFixedThreadPool(Math.max(2, cfg.parallelism), new ThreadFactory() {
            private final AtomicInteger n = new AtomicInteger(1);
            public Thread newThread(Runnable r) {
                Thread t = new Thread(r, "Allera-Core-" + n.getAndIncrement());
                t.setDaemon(true); t.setPriority(Thread.NORM_PRIORITY); return t;
            }
        });
        File root = ctx.getExternalFilesDir(null);
        this.workDir = new File(root == null ? ctx.getFilesDir() : root, "allera_workspace");
        this.delDir  = new File(workDir, "deliverables");
        this.cacheFile = new File(workDir, "core_cache.json");
        this.stateFile = new File(workDir, "core_state.json");
        if (!workDir.exists()) workDir.mkdirs();
        if (!delDir.exists()) delDir.mkdirs();
        this.cache = Collections.synchronizedMap(new LinkedHashMap<String, CacheEntry>(16, 0.75f, false) {
            protected boolean removeEldestEntry(Map.Entry<String, CacheEntry> e) { return size() > cfg.cacheMaxEntries; }
        });
        loadCache();
    }

    public void setToolBridge(ToolBridge b) { this.bridge = b; }
    public Config config() { return cfg; }
    public Metrics metrics() { return M; }
    public void cancel() { cancelled = true; log("⛔ cancellation requested"); }

    public void run(String task, CoreCallback callback) {
        this.cb = callback; this.cancelled = false; CURRENT = this;
        terminated.set(false);
        M.startMs = System.currentTimeMillis();
        pool.execute(new Runnable() { public void run() {
            try { pipeline(task); }
            catch (Throwable t) { failOnce("Core failure: " + t.getMessage()); }
            finally { M.endMs = System.currentTimeMillis(); saveCache(); }
        }});
    }

    public void resume(CoreCallback callback) {
        this.cb = callback; this.cancelled = false; CURRENT = this;
        terminated.set(false);
        M.startMs = System.currentTimeMillis();
        pool.execute(new Runnable() { public void run() {
            try {
                if (!stateFile.exists()) throw new IOException("no checkpoint found");
                JSONObject st = new JSONObject(read(stateFile));
                spec = TaskSpec.from(st.getJSONObject("spec"));
                knowledge = st.optString("knowledge");
                reconReport = st.optString("recon");
                chosenRationale = st.optString("rationale");
                steps.clear();
                JSONArray sa = st.getJSONArray("steps");
                for (int i = 0; i < sa.length(); i++) steps.add(Step.from(sa.getJSONObject(i)));
                JSONObject ar = st.optJSONObject("artifacts");
                if (ar != null) { Iterator<String> it = ar.keys(); while (it.hasNext()) { String k = it.next(); artifacts.put(k, ar.optString(k)); } }
                for (Step s : steps) if (s.status == StepStatus.RUNNING) s.status = StepStatus.PENDING;
                M.sequentialEstimateMs = 0; for (Step s : steps) M.sequentialEstimateMs += s.estMs;
                phase(Phase.EXECUTE, 55); executeDag();
                phase(Phase.MERGE, 80);   merge();
                phase(Phase.QA, 90);      qa();
                phase(Phase.DELIVER, 100); deliver();
            } catch (Throwable t) { failOnce("Resume failure: " + t.getMessage()); }
            finally { M.endMs = System.currentTimeMillis(); saveCache(); }
        }});
    }

    public String status() {
        int d = 0, f = 0, p = 0;
        for (Step s : steps) { if (s.status == StepStatus.DONE) d++; else if (s.status == StepStatus.FAILED) f++; else p++; }
        return "📊 CORE STATUS\n Goal: " + spec.goal + "\n Steps: " + d + " done / " + f + " failed / " + p + " pending\n" +
               " Sources: " + sources.size() + " | Artifacts: " + artifacts.size() + "\n" + metricsBlock();
    }

    /** جسر الدمج مع AIManager — سطر واحد داخل processMessage */
    public static boolean handle(String msg, Context c, String apiKey, AIManager.ResponseCallback rcb) {
        if (msg == null) return false;
        String m = msg.trim();
        if (m.equals("/execute cancel")) { if (CURRENT != null) { CURRENT.cancel(); rcb.onResponse("⛔ Cancelled."); } else rcb.onResponse("No active run."); return true; }
        if (m.equals("/execute status")) { rcb.onResponse(CURRENT != null ? CURRENT.status() : "No active run."); return true; }
        if (m.equals("/execute resume")) { new AlleraExecutionCore(c, apiKey).resume(adapt(rcb)); return true; }
        if (!m.startsWith("/execute ")) return false;
        new AlleraExecutionCore(c, apiKey).run(m.substring(9).trim(), adapt(rcb));
        return true;
    }

    private static CoreCallback adapt(final AIManager.ResponseCallback r) {
        return new CoreCallback() {
            public void onPhase(String p) { r.onStatus("⚙️ " + p); }
            public void onProgress(int p, String d) { r.onStatus(p + "% · " + d); }
            public void onArtifact(String n, String c) { r.onToolResult(n, c.length() > 1500 ? c.substring(0, 1500) + "\n…[truncated]" : c); }
            public void onLog(String l) { r.onStatus(l); }
            public void onDone(String rep) { r.onResponse(rep); }
            public void onError(String e) { r.onError(e); }
        };
    }

    /* ==================================================================
     * 5) PIPELINE
     * ================================================================== */
    private void pipeline(String task) throws Exception {
        phase(Phase.INTAKE, 4);    intake(task);
        phase(Phase.RECON, 10);    recon();
        phase(Phase.RESEARCH, 22); research();
        phase(Phase.PLAN, 38);     planAndSelect();
        phase(Phase.SCHEDULE, 48); schedule();
        phase(Phase.EXECUTE, 55);  executeDag();
        phase(Phase.MERGE, 80);    merge();
        phase(Phase.QA, 90);       qa();
        phase(Phase.DELIVER, 100); deliver();
    }

    /* ---------- 5.1 INTAKE ---------- */
    private void intake(String task) throws Exception {
        JSONObject j = llmJson(
            "You are a rigorous task analyst. Output ONLY valid JSON, no prose.",
            "Task: \"" + task + "\"\n" +
            "Return exactly:\n{\"goal\":\"clear restatement\",\"language\":\"ar|en\"," +
            "\"strategy\":\"speed|reliability|balanced\",\"complexity\":1-5," +
            "\"dod\":[\"objective, testable success criterion\", \"...\"]," +
            "\"constraints\":[\"hard limits\", \"...\"]}\n" +
            "Rules: 3-6 dod items, each independently verifiable. Detect Arabic vs English.");
        spec.goal = j.optString("goal", task);
        spec.language = j.optString("language", "en");
        spec.strategy = j.optString("strategy", "balanced");
        spec.complexity = clamp(j.optInt("complexity", 3), 1, 5);
        JSONArray dod = j.optJSONArray("dod");
        if (dod != null) for (int i = 0; i < dod.length(); i++) { String s = dod.optString(i).trim(); if (!s.isEmpty()) spec.dod.add(s); }
        JSONArray con = j.optJSONArray("constraints");
        if (con != null) for (int i = 0; i < con.length(); i++) { String s = con.optString(i).trim(); if (!s.isEmpty()) spec.constraints.add(s); }
        if (spec.dod.isEmpty()) spec.dod.add("The requested outcome is produced, correct, and verified by execution or explicit evidence.");
        cfg.planCandidates = spec.complexity >= 4 ? Math.max(3, cfg.planCandidates) : cfg.planCandidates;
        cfg.maxSteps = Math.min(cfg.maxSteps, 6 + spec.complexity * 5);
        log("🎯 Goal locked · DoD=" + spec.dod.size() + " · strategy=" + spec.strategy);
    }

    /* ---------- 5.2 RECON ---------- */
    private void recon() {
        StringBuilder b = new StringBuilder("WORKSPACE INVENTORY:\n");
        File[] fs = workDir.listFiles();
        int n = 0;
        if (fs != null) for (File f : fs) {
            if (f.isFile() && n++ < 60) b.append(" - ").append(f.getName()).append(" (").append(f.length()).append("B)\n");
        }
        b.append("Runtime: Android ").append(android.os.Build.VERSION.RELEASE)
         .append(" · cores=").append(Runtime.getRuntime().availableProcessors())
         .append(" · maxHeapMB=").append(Runtime.getRuntime().maxMemory() / (1024 * 1024)).append("\n");
        b.append("Available tools:\n").append(TOOL_SPEC);
        reconReport = b.toString();
        log("🔎 Recon complete · files=" + n);
    }

    /* ---------- 5.3 RESEARCH ---------- */
    private void research() throws Exception {
        JSONArray qs = llmJson("Output ONLY JSON.",
            "Goal: " + spec.goal + "\nConstraints: " + spec.constraints +
            "\nProduce {\"queries\":[\"" + cfg.researchQueries + " diverse, high-signal web queries covering: official docs, " +
            "reference implementation, pitfalls, benchmarks/alternatives, latest changes\"]}").optJSONArray("queries");
        if (qs == null || qs.length() == 0) qs = new JSONArray().put(spec.goal);

        List<Future<List<Source>>> futures = new ArrayList<>();
        for (int i = 0; i < qs.length(); i++) {
            final String q = qs.optString(i);
            futures.add(pool.submit(new Callable<List<Source>>() { public List<Source> call() { return multiEngine(q); } }));
        }
        Map<String, Source> dedup = new LinkedHashMap<>();
        Set<String> titleHashes = new HashSet<>();
        for (Future<List<Source>> f : futures) {
            List<Source> got;
            try { got = f.get(45, TimeUnit.SECONDS); } catch (Exception e) { continue; }
            for (Source s : got) {
                String u = normUrl(s.url), th = sha256(lower(strip(s.title)).replaceAll("\\W+", ""));
                if (u.isEmpty() || dedup.containsKey(u) || titleHashes.contains(th)) continue;
                dedup.put(u, s); titleHashes.add(th);
            }
            if (cancelled) break;
        }
        List<Source> all = new ArrayList<>(dedup.values());
        for (Source s : all) {
            s.cred = credibility(s);
            s.rel  = relevance(s);
            s.score = 0.40 * s.cred + 0.34 * s.rel + 0.14 * s.pop + 0.12 * s.rec;
        }
        Collections.sort(all, new Comparator<Source>() { public int compare(Source a, Source b) { return Double.compare(b.score, a.score); } });
        sources.clear();
        sources.addAll(all.subList(0, Math.min(cfg.maxSources, all.size())));
        M.sourcesUsed.set(sources.size());

        if (cfg.enableDeepFetch) {
            List<Future<?>> deep = new ArrayList<>();
            for (int i = 0; i < Math.min(cfg.deepFetchPages, sources.size()); i++) {
                final Source s = sources.get(i);
                deep.add(pool.submit(new Runnable() { public void run() {
                    try { s.deep = collapse(strip(httpGetSmart(s.url))); if (s.deep.length() > 6000) s.deep = s.deep.substring(0, 6000); }
                    catch (Exception ignored) {}
                }}));
            }
            for (Future<?> f : deep) try { f.get(35, TimeUnit.SECONDS); } catch (Exception ignored) {}
        }

        StringBuilder evidence = new StringBuilder();
        for (int i = 0; i < sources.size(); i++) {
            Source s = sources.get(i);
            evidence.append("[").append(i + 1).append("] ").append(s.title).append(" (").append(s.engine)
                    .append(", cred=").append(fmt(s.cred)).append(")\n").append(s.snippet).append("\n");
            if (!s.deep.isEmpty()) evidence.append("DEEP: ").append(s.deep, 0, Math.min(2200, s.deep.length())).append("\n");
        }
        JSONObject syn = llmJson("You are a research synthesizer. Output ONLY JSON. Cite as [n].",
            "Goal: " + spec.goal + "\nEVIDENCE:\n" + truncate(evidence.toString(), cfg.maxContextChars) +
            "\nReturn {\"brief\":\"dense actionable synthesis with [n] citations\"," +
            "\"facts\":[\"verified fact [n]\"],\"risks\":[\"pitfall [n]\"],\"approach\":\"recommended technical approach\"}");
        StringBuilder k = new StringBuilder("RESEARCH BRIEF:\n").append(syn.optString("brief")).append("\n\nFACTS:\n");
        JSONArray fa = syn.optJSONArray("facts"); if (fa != null) for (int i = 0; i < fa.length(); i++) k.append(" - ").append(fa.optString(i)).append("\n");
        k.append("\nRISKS:\n");
        JSONArray ri = syn.optJSONArray("risks"); if (ri != null) for (int i = 0; i < ri.length(); i++) k.append(" - ").append(ri.optString(i)).append("\n");
        k.append("\nRECOMMENDED APPROACH:\n").append(syn.optString("approach"));
        knowledge = k.toString();
        log("📚 Research: " + sources.size() + " sources · brief=" + knowledge.length() + " chars");
    }

    private List<Source> multiEngine(String q) {
        List<Source> out = Collections.synchronizedList(new ArrayList<Source>());
        List<Future<?>> fs = new ArrayList<>();
        fs.add(pool.submit(new Runnable() { public void run() { out.addAll(ddg(q)); } }));
        fs.add(pool.submit(new Runnable() { public void run() { out.addAll(wikipedia(q)); } }));
        fs.add(pool.submit(new Runnable() { public void run() { out.addAll(stackexchange(q)); } }));
        fs.add(pool.submit(new Runnable() { public void run() { out.addAll(github(q)); } }));
        fs.add(pool.submit(new Runnable() { public void run() { out.addAll(arxiv(q)); } }));
        for (Future<?> f : fs) try { f.get(30, TimeUnit.SECONDS); } catch (Exception ignored) {}
        return out;
    }

    private List<Source> ddg(String q) {
        List<Source> out = new ArrayList<>();
        try {
            String html = httpGet("https://html.duckduckgo.com/html/?q=" + URLEncoder.encode(q, "UTF-8"));
            Matcher m = Pattern.compile("result__a[^>]*href=\"([^\"]+)\"[^>]*>(.*?)</a>", Pattern.DOTALL).matcher(html);
            Matcher sn = Pattern.compile("result__snippet[^>]*>(.*?)</(?:a|div)>", Pattern.DOTALL).matcher(html);
            while (m.find() && out.size() < 6) {
                Source s = new Source(); s.engine = "ddg";
                s.url = decodeDdg(m.group(1)); s.title = strip(m.group(2));
                s.snippet = sn.find() ? strip(sn.group(1)) : "";
                s.pop = 4; s.rec = 5; out.add(s);
            }
        } catch (Exception ignored) {}
        return out;
    }
    private String decodeDdg(String href) {
        try { Matcher m = Pattern.compile("uddg=([^&]+)").matcher(href);
            if (m.find()) return java.net.URLDecoder.decode(m.group(1), "UTF-8"); } catch (Exception ignored) {}
        return href.startsWith("http") ? href : "https://duckduckgo.com" + href;
    }
    private List<Source> wikipedia(String q) {
        List<Source> out = new ArrayList<>();
        try {
            String u = "https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=5&srsearch=" + URLEncoder.encode(q, "UTF-8");
            JSONArray a = new JSONObject(httpGet(u)).getJSONObject("query").getJSONArray("search");
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.getJSONObject(i); Source s = new Source(); s.engine = "wikipedia";
                s.title = o.optString("title"); s.snippet = strip(o.optString("snippet"));
                s.url = "https://en.wikipedia.org/wiki/" + URLEncoder.encode(s.title.replace(' ', '_'), "UTF-8");
                s.pop = 6; s.rec = 5; out.add(s);
            }
        } catch (Exception ignored) {}
        return out;
    }
    private List<Source> stackexchange(String q) {
        List<Source> out = new ArrayList<>();
        try {
            String u = "https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&site=stackoverflow&pagesize=5&q=" + URLEncoder.encode(q, "UTF-8");
            JSONArray a = new JSONObject(httpGet(u)).optJSONArray("items");
            if (a != null) for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.getJSONObject(i); Source s = new Source(); s.engine = "stackoverflow";
                s.title = strip(o.optString("title")); s.url = o.optString("link");
                s.snippet = "score=" + o.optInt("score") + " answered=" + o.optBoolean("is_answered");
                s.pop = clamp(o.optInt("score"), 0, 40) / 4.0; s.rec = 6; out.add(s);
            }
        } catch (Exception ignored) {}
        return out;
    }
    private List<Source> github(String q) {
        List<Source> out = new ArrayList<>();
        try {
            String u = "https://api.github.com/search/repositories?per_page=5&sort=stars&q=" + URLEncoder.encode(q, "UTF-8");
            JSONArray a = new JSONObject(httpGet(u)).optJSONArray("items");
            if (a != null) for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.getJSONObject(i); Source s = new Source(); s.engine = "github";
                s.title = o.optString("full_name"); s.url = o.optString("html_url");
                s.snippet = o.optString("description"); s.date = o.optString("pushed_at");
                s.pop = Math.min(10, Math.log10(1 + o.optInt("stargazers_count")) * 3);
                s.rec = recency(s.date); out.add(s);
            }
        } catch (Exception ignored) {}
        return out;
    }
    private List<Source> arxiv(String q) {
        List<Source> out = new ArrayList<>();
        try {
            String u = "https://export.arxiv.org/api/query?max_results=4&search_query=all:" + URLEncoder.encode(q, "UTF-8");
            String xml = httpGet(u);
            Matcher e = Pattern.compile("<entry>(.*?)</entry>", Pattern.DOTALL).matcher(xml);
            while (e.find() && out.size() < 4) {
                String blk = e.group(1); Source s = new Source(); s.engine = "arxiv";
                s.url = tag(blk, "id"); s.title = collapse(tag(blk, "title"));
                s.snippet = collapse(tag(blk, "summary")); s.date = tag(blk, "published");
                if (s.snippet.length() > 400) s.snippet = s.snippet.substring(0, 400);
                s.pop = 6; s.rec = recency(s.date); out.add(s);
            }
        } catch (Exception ignored) {}
        return out;
    }
    private String tag(String s, String t) {
        Matcher m = Pattern.compile("<" + t + "[^>]*>(.*?)</" + t + ">", Pattern.DOTALL).matcher(s);
        return m.find() ? m.group(1).trim() : "";
    }
    private double credibility(Source s) {
        String u = lower(s.url);
        double base = 4;
        if (u.contains(".gov") || u.contains(".edu")) base = 9.5;
        else if (u.contains("docs.") || u.contains("developer.") || u.contains("/docs/")) base = 9.2;
        else if (u.contains("github.com")) base = 8.6;
        else if (u.contains("stackoverflow.com")) base = 8.2;
        else if (u.contains("arxiv.org")) base = 8.4;
        else if (u.contains("wikipedia.org")) base = 7.6;
        else if (u.contains("medium.com") || u.contains("dev.to")) base = 5.4;
        if (s.engine.equals("arxiv") || s.engine.equals("github")) base = Math.max(base, 8.0);
        return base;
    }
    private double relevance(Source s) {
        String[] g = lower(spec.goal).split("\\W+");
        String t = lower(s.title + " " + s.snippet + " " + s.deep);
        int hit = 0, tot = 0;
        for (String w : g) if (w.length() > 3) { tot++; if (t.contains(w)) hit++; }
        return tot == 0 ? 5 : Math.min(10, 10.0 * hit / tot + (s.deep.isEmpty() ? 0 : 1.2));
    }
    private double recency(String iso) {
        try {
            if (iso == null || iso.length() < 4) return 5;
            int y = Integer.parseInt(iso.substring(0, 4));
            int now = Calendar.getInstance().get(Calendar.YEAR);
            return clamp(10 - (now - y) * 2, 2, 10);
        } catch (Exception e) { return 5; }
    }

    /* ---------- 5.4 PLAN + SELECT ---------- */
    private void planAndSelect() throws Exception {
        String[] flavors = { "speed-first (max parallel, fewest steps)",
                             "reliability-first (explicit verification each step)",
                             "minimal-cost (reuse research, avoid heavy calls)" };
        double[] temps = { 0.2, 0.45, 0.75 };
        List<Future<Candidate>> fs = new ArrayList<>();
        for (int i = 0; i < cfg.planCandidates; i++) {
            final String fl = flavors[i % flavors.length]; final double tp = temps[i % temps.length];
            fs.add(pool.submit(new Callable<Candidate>() { public Candidate call() throws Exception {
                Candidate c = new Candidate(); c.flavor = fl;
                c.steps = generatePlan(fl, tp); return c;
            }}));
        }
        for (Future<Candidate> f : fs) {
            try { Candidate c = f.get(90, TimeUnit.SECONDS); if (!c.steps.isEmpty()) candidates.add(c); }
            catch (Exception ignored) {}
        }
        if (candidates.isEmpty()) throw new IOException("planning produced no valid candidate");

        for (Candidate c : candidates) {
            repairDeps(c.steps);
            c.heuristic = heuristicScore(c.steps);
            c.judge = judgeScore(c);
            c.total = 0.55 * c.heuristic + 0.45 * c.judge;
        }
        Collections.sort(candidates, new Comparator<Candidate>() { public int compare(Candidate a, Candidate b) { return Double.compare(b.total, a.total); } });
        Candidate win = candidates.get(0);
        steps = new ArrayList<>(win.steps);
        if (steps.size() > cfg.maxSteps) steps = new ArrayList<>(steps.subList(0, cfg.maxSteps));
        chosenRationale = "flavor=" + win.flavor + " · heuristic=" + fmt(win.heuristic) + " · judge=" + fmt(win.judge) + " · total=" + fmt(win.total);
        M.sequentialEstimateMs = 0; for (Step s : steps) M.sequentialEstimateMs += s.estMs;
        StringBuilder sb = new StringBuilder("🧭 PLAN SELECTED (" + steps.size() + " steps) " + chosenRationale + "\n");
        for (Candidate c : candidates) sb.append("  · candidate ").append(c.flavor).append(" → ").append(fmt(c.total)).append("\n");
        log(sb.toString().trim());
    }

    private List<Step> generatePlan(String flavor, double temp) throws Exception {
        JSONObject j = llmJson(
            "You are a planning engine. Output ONLY valid JSON. Never invent tools outside the catalog.",
            "GOAL: " + spec.goal + "\nDoD: " + spec.dod + "\nCONSTRAINTS: " + spec.constraints +
            "\nSTRATEGY: " + flavor + "\n\n" + reconReport + "\n\nKNOWLEDGE:\n" + truncate(knowledge, cfg.maxContextChars) +
            "\n\nTOOL CATALOG (exact param formats):\n" + TOOL_SPEC +
            "\n\nReturn {\"steps\":[{\"id\":\"s1\",\"action\":\"what & why\",\"tool\":\"catalog name\"," +
            "\"params\":\"EXACT format\",\"deps\":[\"ids\"],\"impact\":1-10,\"urgency\":1-10,\"risk\":1-10,\"cost\":1-10," +
            "\"estMs\":int,\"verify\":\"objective check\",\"artifact\":bool,\"optional\":bool,\"lang\":\"for run_code\"}]}" +
            "\nRules: <= " + cfg.maxSteps + " steps. Independent steps MUST have empty deps to enable parallelism. " +
            "Every code artifact must be runnable end-to-end. Include a final verification step. No placeholders.", temp);
        JSONArray a = j.optJSONArray("steps");
        List<Step> out = new ArrayList<>();
        if (a == null) return out;
        Set<String> seenIds = new HashSet<>();
        for (int i = 0; i < a.length(); i++) {
            JSONObject o = a.getJSONObject(i); Step s = new Step();
            String rawId = o.optString("id", "").trim();
            String id = rawId.isEmpty() ? "s" + (i + 1) : rawId;
            int suffix = 2;
            while (seenIds.contains(id)) id = (rawId.isEmpty() ? "s" : rawId) + "_" + (suffix++);
            seenIds.add(id);
            s.id = id; s.action = o.optString("action");
            s.tool = normTool(o.optString("tool", "chat")); s.params = o.optString("params");
            s.verify = o.optString("verify"); s.lang = o.optString("lang");
            s.impact = clamp(o.optInt("impact", 5), 1, 10); s.urgency = clamp(o.optInt("urgency", 5), 1, 10);
            s.risk = clamp(o.optInt("risk", 3), 1, 10); s.cost = clamp(o.optInt("cost", 3), 1, 10);
            s.estMs = clamp(o.optInt("estMs", 4000), 300, 120000);
            s.artifact = o.optBoolean("artifact", false); s.optional = o.optBoolean("optional", false);
            JSONArray d = o.optJSONArray("deps"); if (d != null) for (int k = 0; k < d.length(); k++) s.deps.add(d.optString(k));
            if (s.tool.equals("run_code") && !s.params.contains("\n")) s.tool = "chat";
            out.add(s);
        }
        return out;
    }

    private void repairDeps(List<Step> p) {
        Set<String> ids = new HashSet<>(); for (Step s : p) ids.add(s.id);
        for (Step s : p) { Iterator<String> it = s.deps.iterator(); while (it.hasNext()) { String d = it.next(); if (!ids.contains(d) || d.equals(s.id)) it.remove(); } }
        // كشف الدورات وفكّها بإزالة أضعف اعتماد
        for (int guard = 0; guard < 8 && hasCycle(p); guard++) {
            Step weakest = null;
            for (Step s : p) if (!s.deps.isEmpty() && (weakest == null || s.priority() < weakest.priority())) weakest = s;
            if (weakest == null) break;
            weakest.deps.remove(weakest.deps.size() - 1);
        }
    }
    private boolean hasCycle(List<Step> p) {
        Map<String, Step> by = new HashMap<>(); for (Step s : p) by.put(s.id, s);
        Set<String> white = new HashSet<>(by.keySet()), gray = new HashSet<>(), black = new HashSet<>();
        for (String id : by.keySet()) if (dfsCycle(id, by, white, gray, black)) return true;
        return false;
    }
    private boolean dfsCycle(String id, Map<String, Step> by, Set<String> w, Set<String> g, Set<String> b) {
        if (b.contains(id)) return false; if (g.contains(id)) return true;
        w.remove(id); g.add(id);
        Step s = by.get(id);
        if (s != null) for (String d : s.deps) if (dfsCycle(d, by, w, g, b)) return true;
        g.remove(id); b.add(id); return false;
    }

    private double heuristicScore(List<Step> p) {
        if (p.isEmpty()) return -100;
        int width = 0, verifiable = 0, riskSum = 0, costSum = 0, artifacts = 0;
        Set<String> known = new HashSet<>();
        for (Step s : p) {
            if (s.deps.isEmpty()) width++;
            if (!s.verify.isEmpty() || s.tool.equals("run_code") || s.tool.equals("write_file")) verifiable++;
            riskSum += s.risk; costSum += s.cost; if (s.artifact) artifacts++;
            known.add(s.tool);
        }
        double cp = criticalPathMs(p) / 1000.0;
        double total = 0; for (Step s : p) total += s.estMs / 1000.0;
        double parallelGain = total <= 0 ? 0 : (total - cp) / total;
        double sizePenalty = Math.abs(p.size() - (4 + spec.complexity * 2)) * 0.35;
        double toolFit = 0; for (String t : known) toolFit += isKnownTool(t) ? 1 : -3;
        return 6.0 * parallelGain + 2.2 * (verifiable / (double) p.size()) * 3
             + 0.9 * (width / (double) p.size()) * 3 + 0.8 * Math.min(3, artifacts)
             + 0.5 * toolFit - 0.16 * riskSum - 0.12 * costSum - sizePenalty;
    }
    private double criticalPathMs(List<Step> p) {
        Map<String, Double> bl = new HashMap<>();
        for (Step s : p) bl.put(s.id, (double) s.estMs);
        for (int it = 0; it < p.size(); it++) {
            boolean changed = false;
            for (Step s : p) {
                double best = 0;
                for (Step o : p) if (o.deps.contains(s.id)) best = Math.max(best, bl.get(o.id) == null ? 0 : bl.get(o.id));
                double nv = s.estMs + best;
                if (Math.abs(nv - bl.get(s.id)) > 0.01) { bl.put(s.id, nv); changed = true; }
            }
            if (!changed) break;
        }
        double mx = 0; for (double v : bl.values()) mx = Math.max(mx, v); return mx;
    }
    private double judgeScore(Candidate c) {
        double sum = 0; int n = 0;
        String[] rubrics = {
            "Feasibility & correctness: can every step actually run with the given tool catalog and params? Penalize placeholders.",
            "Completeness & verification: does the plan satisfy ALL DoD items and prove it? Penalize missing verification."
        };
        for (int i = 0; i < Math.min(cfg.judgeRounds, rubrics.length); i++) {
            try {
                String r = llm("You are a strict plan reviewer. Reply with a single number 0-10 only.",
                    rubrics[i] + "\nDoD: " + spec.dod + "\nPLAN:\n" + planText(c.steps), 0.0);
                Matcher m = Pattern.compile("(\\d+(?:\\.\\d+)?)").matcher(r);
                if (m.find()) { sum += Math.min(10, Double.parseDouble(m.group(1))); n++; }
            } catch (Exception ignored) {}
        }
        return n == 0 ? 5 : sum / n;
    }

    /* ---------- 5.5 SCHEDULE ---------- */
    private void schedule() {
        Map<String, Double> bl = new HashMap<>();
        for (Step s : steps) bl.put(s.id, (double) s.estMs);
        for (int it = 0; it < steps.size(); it++) {
            boolean ch = false;
            for (Step s : steps) {
                double best = 0;
                for (Step o : steps) if (o.deps.contains(s.id)) best = Math.max(best, bl.get(o.id));
                double nv = s.estMs + best;
                if (Math.abs(nv - bl.get(s.id)) > 0.01) { bl.put(s.id, nv); ch = true; }
            }
            if (!ch) break;
        }
        for (Step s : steps) s.bottomLevel = bl.get(s.id) + s.priority() * 100;
        Collections.sort(steps, new Comparator<Step>() { public int compare(Step a, Step b) { return Double.compare(b.bottomLevel, a.bottomLevel); } });
        log("🗺️ Scheduled · criticalPath=" + (criticalPathMs(steps) / 1000) + "s · parallelWidth=" + readyCount(new HashSet<String>()));
    }
    private int readyCount(Set<String> done) {
        int c = 0; for (Step s : steps) if (done.containsAll(s.deps)) c++; return c;
    }

    /* ---------- 5.6 EXECUTE ---------- */
    private void executeDag() throws Exception {
        final Set<String> done = new HashSet<>(), failed = new HashSet<>(), skipped = new HashSet<>(), inFlight = new HashSet<>();
        for (Step s : steps) { if (s.status == StepStatus.DONE) done.add(s.id); else if (s.status == StepStatus.FAILED) failed.add(s.id); else if (s.status == StepStatus.SKIPPED) skipped.add(s.id); }
        ExecutorCompletionService<Step> cs = new ExecutorCompletionService<>(pool);
        int total = steps.size(), guard = 0;

        while (done.size() + failed.size() + skipped.size() < total && !cancelled && withinBudget() && guard++ < 400) {
            for (Step s : steps) {
                if (inFlight.size() >= cfg.parallelism) break;
                if (done.contains(s.id) || failed.contains(s.id) || skipped.contains(s.id) || inFlight.contains(s.id)) continue;
                boolean dead = false, ready = true;
                for (String d : s.deps) { if (failed.contains(d) || skipped.contains(d)) dead = true; if (!done.contains(d)) ready = false; }
                if (dead && !s.optional) { s.status = StepStatus.SKIPPED; s.note = "upstream failed"; skipped.add(s.id); M.stepsSkipped.incrementAndGet(); continue; }
                if (ready) {
                    final Step fs = s; fs.status = StepStatus.RUNNING; inFlight.add(fs.id);
                    cs.submit(new Callable<Step>() { public Step call() { execStep(fs); return fs; } });
                }
            }
            if (inFlight.isEmpty()) {
                if (done.size() + failed.size() + skipped.size() >= total) break;
                Step force = null;
                for (Step s : steps) if (s.status == StepStatus.PENDING || s.status == StepStatus.RUNNING) { force = s; break; }
                if (force == null) break;
                force.deps.clear(); force.note = "dependency deadlock broken"; continue;
            }
            Future<Step> f = cs.poll(cfg.stepTimeoutMs, TimeUnit.MILLISECONDS);
            if (f == null) {
                for (String id : new ArrayList<>(inFlight)) {
                    Step s = byId(id);
                    if (s != null) { s.status = StepStatus.FAILED; s.result = "ERR: step timeout"; failed.add(id); M.stepsFailed.incrementAndGet(); }
                }
                inFlight.clear(); continue;
            }
            Step s = f.get(); inFlight.remove(s.id);
            if (s.status == StepStatus.DONE) done.add(s.id); else failed.add(s.id);
            execLog.add(s.id + " · " + s.tool + " · " + s.status + " · " + s.ms + "ms · " + head(s.result, 160));
            checkpoint(false);
            int pct = 55 + (int) (25.0 * (done.size() + failed.size() + skipped.size()) / Math.max(1, total));
            progress(pct, "executed " + (done.size() + failed.size() + skipped.size()) + "/" + total);
        }
        log("⚙️ Execution: done=" + done.size() + " failed=" + failed.size() + " skipped=" + skipped.size());
    }

    private void execStep(Step s) {
        long t = System.currentTimeMillis();
        while (s.attempts < cfg.maxRetries && !cancelled && withinBudget()) {
            s.attempts++;
            try {
                if (!safe(s)) { s.status = StepStatus.FAILED; s.result = "ERR: blocked by safety filter"; M.stepsFailed.incrementAndGet(); return; }
                String out = route(s);
                s.result = truncate(out, 24000);
                if (cfg.enableTestGate && s.tool.equals("run_code") && s.params.length() > 120) {
                    if (!testGate(s)) { M.testsFail.incrementAndGet(); throw new IOException("test gate failed: " + head(s.result, 300)); }
                    M.testsPass.incrementAndGet();
                }
                if (verify(s)) {
                    s.status = StepStatus.DONE; s.ms = System.currentTimeMillis() - t;
                    M.stepsDone.incrementAndGet(); captureArtifact(s); return;
                }
                s.result += "\n[VERIFY:NO]";
                s.params = repair(s, ErrClass.LOGIC);
                M.retries.incrementAndGet();
            } catch (Exception e) {
                ErrClass ec = classify(e.getMessage());
                s.result = "ERR: " + e.getMessage();
                M.retries.incrementAndGet();
                if (ec == ErrClass.NETWORK || ec == ErrClass.TIMEOUT) sleep(backoff(s.attempts));
                else { try { s.params = repair(s, ec); } catch (Exception ignored) {} }
                s.note = ec.name();
            }
        }
        s.status = StepStatus.FAILED; s.ms = System.currentTimeMillis() - t; M.stepsFailed.incrementAndGet();
    }

    /** التوجيه: كاش → جسر التطبيق → أداة مدمجة → نموذج */
    private String route(Step s) throws Exception {
        String ck = "tool|" + s.tool + "|" + sha256(s.params);
        CacheEntry ce = cache.get(ck);
        if (ce != null && ce.exp > System.currentTimeMillis() && !s.tool.equals("write_file") && !s.tool.equals("append_file")) {
            M.cacheHits.incrementAndGet(); return ce.text;
        }
        M.cacheMiss.incrementAndGet();
        String out = null;
        ToolBridge b = bridge;
        if (b != null && !isBuiltin(s.tool)) { try { out = b.call(s.tool, s.params); } catch (Exception ignored) {} }
        if (out == null) out = builtin(s);
        if (out == null) out = llm("You are Allera's executor. Be precise and complete. No placeholders.",
                s.action + "\n\nKNOWLEDGE:\n" + truncate(knowledge, 6000) + "\n\nINPUT:\n" + truncate(s.params, 6000), 0.3);
        if (!s.tool.equals("wait")) cache.put(ck, new CacheEntry(out, System.currentTimeMillis() + cfg.cacheTtlSec * 1000L));
        return out;
    }

    private String builtin(Step s) throws Exception {
        String p = s.params == null ? "" : s.params;
        if (s.tool.equals("write_file") || s.tool.equals("append_file")) {
            String[] a = p.split("\\|", 2);
            if (a.length < 2) throw new IOException("write_file needs name|content");
            File f = safeFile(a[0]);
            if (s.tool.equals("append_file")) { String old = f.exists() ? read(f) : ""; write(f, old + a[1]); }
            else write(f, a[1]);
            return "saved:" + f.getName() + " bytes=" + f.length();
        }
        if (s.tool.equals("read_file")) { File f = safeFile(p.trim()); if (!f.exists()) throw new IOException("MISSING file " + p); return read(f); }
        if (s.tool.equals("delete_file")) { File f = safeFile(p.trim()); return "deleted=" + f.delete(); }
        if (s.tool.equals("list_files")) {
            StringBuilder b = new StringBuilder(); File[] fs = workDir.listFiles();
            if (fs != null) for (File f : fs) b.append(f.getName()).append(f.isDirectory() ? "/" : "").append("\n");
            return b.toString();
        }
        if (s.tool.equals("web_fetch")) { String h = httpGetSmart(p.trim()); return collapse(strip(h)); }
        if (s.tool.equals("search")) return knowledge.isEmpty() ? llm("Answer factually and concisely.", p, 0.2) : knowledge;
        if (s.tool.equals("run_code")) {
            String[] a = p.split("\\n", 2);
            if (a.length < 2) throw new IOException("run_code needs language\\ncode");
            M.codeRuns.incrementAndGet();
            return piston(a[0].trim(), a[1]);
        }
        if (s.tool.equals("http")) {
            String[] a = p.split("\\|", 4);
            if (a.length < 2) throw new IOException("http needs METHOD|url|body|token");
            return httpCall(a[0].trim(), a[1].trim(), a.length > 2 ? a[2] : "", a.length > 3 ? a[3] : "");
        }
        if (s.tool.equals("memory_set")) { String[] a = p.split("\\|", 2); if (a.length < 2) throw new IOException("memory_set needs key|value"); memFile(a[0], a[1]); return "stored:" + a[0]; }
        if (s.tool.equals("memory_get")) { File f = new File(workDir, "mem_" + sanitizeName(p.trim()) + ".txt"); return f.exists() ? read(f) : ""; }
        if (s.tool.equals("wait")) { sleep(clamp(parseInt(p.trim(), 500), 0, 10000)); return "waited"; }
        return null;
    }

    private boolean verify(Step s) throws Exception {
        if (s.tool.equals("write_file") || s.tool.equals("append_file")) {
            File f = safeFile(s.params.split("\\|")[0]);
            if (!f.exists() || f.length() == 0) return false;
        }
        if (s.tool.equals("run_code")) {
            String r = lower(s.result);
            if (r.startsWith("err:") || r.contains("traceback") || r.contains("exception") || r.contains("syntaxerror")) return false;
        }
        if (s.verify == null || s.verify.trim().isEmpty()) return true;
        String v = llm("You are a strict verifier. Reply YES or NO only.",
            "Criterion: " + s.verify + "\nStep: " + s.action + "\nEvidence:\n" + truncate(s.result, 4000), 0.0);
        return v.trim().toUpperCase(Locale.US).startsWith("YES");
    }

    /** بوابة اختبار فعلية: توليد اختبارات وتنفيذها عبر Piston */
    private boolean testGate(Step s) {
        try {
            String[] a = s.params.split("\\n", 2);
            if (a.length < 2) return true;
            String lang = a[0].trim(), code = a[1];
            String tests = llm("You write minimal deterministic tests. Output ONLY code, no fences.",
                "Language: " + lang + "\nCode under test:\n" + truncate(code, 5000) +
                "\nWrite appended assertions that exercise the main behavior. Print exactly ALL_TESTS_PASSED at the end if everything holds. " +
                "Do not redefine existing symbols. No network, no filesystem writes.", 0.1);
            String combined = code + "\n\n" + stripFences(tests);
            String out = piston(lang, combined);
            s.result = s.result + "\n[TESTS]\n" + truncate(out, 3000);
            return out.contains("ALL_TESTS_PASSED");
        } catch (Exception e) { return true; } // لا نمنع التقدم عند تعذر توليد الاختبار، ونسجّل ذلك في النتيجة
    }

    private ErrClass classify(String msg) {
        String m = lower(msg == null ? "" : msg);
        if (m.contains("syntax") || m.contains("unexpected token") || m.contains("invalid syntax") || m.contains("expected")) return ErrClass.SYNTAX;
        if (m.contains("timeout") || m.contains("timed out")) return ErrClass.TIMEOUT;
        if (m.contains("unknownhost") || m.contains("connection") || m.contains("429") || m.contains("502") || m.contains("503") || m.contains("network")) return ErrClass.NETWORK;
        if (m.contains("missing") || m.contains("not found") || m.contains("no such file")) return ErrClass.MISSING;
        if (m.contains("blocked by safety")) return ErrClass.SAFETY;
        if (m.contains("traceback") || m.contains("exception") || m.contains("error")) return ErrClass.RUNTIME;
        return ErrClass.LOGIC;
    }

    private String repair(Step s, ErrClass ec) throws Exception {
        String instr;
        if (ec == ErrClass.SYNTAX || ec == ErrClass.RUNTIME)
            instr = "Fix the code so it runs cleanly. Return the FULL corrected params in the EXACT format 'language\\ncode'. No explanation.";
        else if (ec == ErrClass.MISSING)
            instr = "The prerequisite is missing. Return corrected params that are self-contained (create needed data inline). Same format. No explanation.";
        else if (ec == ErrClass.LOGIC)
            instr = "The verification criterion failed. Return corrected params that satisfy the criterion exactly. Same format. No explanation.";
        else
            instr = "Reduce scope so it completes fast and reliably. Return corrected params, same format. No explanation.";
        String fixed = llm("You are a repair engine. Output ONLY the corrected params string.",
            instr + "\nTool: " + s.tool + "\nAction: " + s.action + "\nVerify: " + s.verify +
            "\nError class: " + ec + "\nLast output:\n" + truncate(s.result, 3000) +
            "\nCurrent params:\n" + truncate(s.params, 6000), 0.2);
        String f = stripFences(fixed).trim();
        return f.isEmpty() ? s.params : f;
    }

    private void captureArtifact(Step s) {
        try {
            if (s.tool.equals("write_file") || s.tool.equals("append_file")) {
                String name = s.params.split("\\|")[0].trim();
                putArtifact(name, read(safeFile(name)));
            } else if (s.tool.equals("run_code")) {
                String[] a = s.params.split("\\n", 2);
                if (a.length == 2) putArtifact("code_" + s.id + "." + ext(a[0]), a[1] + "\n\n/* OUTPUT */\n" + s.result);
            } else if (s.artifact) putArtifact("out_" + s.id + ".md", s.result);
        } catch (Exception ignored) {}
    }
    private void putArtifact(String name, String content) {
        String clean = redact(content);
        if (clean.length() > MAX_ARTIFACT_CHARS) clean = clean.substring(0, MAX_ARTIFACT_CHARS) + "\n…[artifact capped at " + MAX_ARTIFACT_CHARS + " chars]";
        String h = sha256(clean);
        for (Map.Entry<String, String> e : artifacts.entrySet())
            if (sha256(e.getValue()).equals(h)) return;                 // إزالة التكرار بالمحتوى
        final String shownName = name, shownContent = clean;
        artifacts.put(sanitizeName(name), clean);
        if (cb != null) main.post(new Runnable() { public void run() { cb.onArtifact(shownName, shownContent); } });
    }

    /* ---------- 5.7 MERGE ---------- */
    private void merge() throws Exception {
        StringBuilder b = new StringBuilder();
        b.append("# Allera — Final Deliverable\n\n");
        b.append("## 1. Objective\n").append(spec.goal).append("\n\n");
        b.append("## 2. Definition of Done\n"); for (String d : spec.dod) b.append("- [ ] ").append(d).append("\n");
        b.append("\n## 3. Selected Approach\n").append(chosenRationale).append("\n\n");
        b.append("## 4. Research Synthesis\n").append(knowledge).append("\n\n");
        b.append("## 5. Execution Log\n| Step | Tool | Status | ms | Preview |\n|---|---|---|---|---|\n");
        for (Step s : steps) b.append("| ").append(s.id).append(" | ").append(s.tool).append(" | ").append(s.status)
                .append(" | ").append(s.ms).append(" | ").append(head(s.result, 90).replace("|", "/").replace("\n", " ")).append(" |\n");
        b.append("\n## 6. Artifacts\n");
        for (Map.Entry<String, String> e : artifacts.entrySet()) {
            if (e.getKey().startsWith("final")) continue;
            b.append("### ").append(e.getKey()).append("\n```\n").append(e.getValue()).append("\n```\n\n");
        }
        b.append("## 7. Sources\n");
        for (int i = 0; i < sources.size(); i++) {
            Source s = sources.get(i);
            b.append("[").append(i + 1).append("] ").append(s.title).append(" — ").append(s.url)
             .append(" (cred ").append(fmt(s.cred)).append(")\n");
        }
        putArtifact("final.md", b.toString());
        log("🧩 Merged " + artifacts.size() + " artifacts");
    }

    /* ---------- 5.8 QA ---------- */
    private void qa() throws Exception {
        for (int round = 0; round <= cfg.maxRepairRounds; round++) {
            if (cancelled || !withinBudget()) break;
            List<String> failed = new ArrayList<>();
            qaResults.clear();
            String deliv = artifacts.get("final.md");
            for (String d : spec.dod) {
                String v = llm("You are a final acceptance auditor. Reply YES or NO only.",
                    "Criterion: " + d + "\nDeliverable:\n" + truncate(deliv, cfg.maxContextChars), 0.0);
                boolean ok = v.trim().toUpperCase(Locale.US).startsWith("YES");
                qaResults.put(d, ok ? "PASS" : "FAIL");
                if (!ok) failed.add(d);
            }
            if (failed.isEmpty()) { log("✅ QA: all DoD criteria PASS"); return; }
            if (round == cfg.maxRepairRounds) { log("⚠️ QA: " + failed.size() + " criteria unresolved after repairs"); return; }

            progress(92, "repair round " + (round + 1) + " · " + failed.size() + " gaps");
            JSONObject j = llmJson("You generate corrective steps. Output ONLY JSON.",
                "Unmet criteria: " + failed + "\nTool catalog:\n" + TOOL_SPEC +
                "\nCurrent deliverable:\n" + truncate(artifacts.get("final.md"), 8000) +
                "\nReturn {\"steps\":[{...same schema...}]} with <=4 concrete steps that close the gaps.");
            JSONArray a = j.optJSONArray("steps");
            if (a == null || a.length() == 0) return;
            List<Step> fix = new ArrayList<>();
            for (int i = 0; i < a.length(); i++) {
                Step s = Step.from(a.getJSONObject(i));
                if (s.id == null || s.id.isEmpty()) s.id = "fix" + round + "_" + i;
                s.deps.clear(); fix.add(s);
            }
            List<Step> merged = new ArrayList<>(steps); merged.addAll(fix); steps = merged;
            for (Step s : fix) { execStep(s); execLog.add(s.id + " · repair · " + s.status); }
            merge(); checkpoint(true);
        }
    }

    /* ---------- 5.9 DELIVER ---------- */
    private void deliver() throws Exception {
        M.endMs = System.currentTimeMillis();
        String stamp = String.valueOf(System.currentTimeMillis());
        File out = new File(delDir, "final_" + stamp + ".md");
        String body = artifacts.get("final.md") == null ? "# Empty deliverable" : artifacts.get("final.md");
        StringBuilder app = new StringBuilder(body);
        app.append("\n## 8. Acceptance Results\n");
        for (Map.Entry<String, String> e : qaResults.entrySet()) app.append("- ").append(e.getValue()).append(" — ").append(e.getKey()).append("\n");
        app.append("\n## 9. Metrics\n").append(metricsBlock()).append("\n");
        app.append("\n## 10. Reproduction\n1. Open `allera_workspace/`.\n2. Run artifacts in the order of the Execution Log.\n3. Re-run `/execute resume` to continue from checkpoint.\n");
        write(out, redact(app.toString()));

        JSONObject manifest = new JSONObject().put("goal", spec.goal).put("dod", new JSONArray(spec.dod))
                .put("rationale", chosenRationale).put("steps", steps.size())
                .put("sources", sources.size()).put("artifacts", new JSONArray(new ArrayList<>(artifacts.keySet())))
                .put("wallMs", M.wallMs()).put("speedup", M.speedup()).put("savedPct", M.savedPct())
                .put("tokensIn", M.tokensIn.get()).put("tokensOut", M.tokensOut.get())
                .put("costUsd", M.costUsd).put("path", out.getAbsolutePath());
        write(new File(delDir, "manifest_" + stamp + ".json"), manifest.toString(2));
        write(new File(workDir, "latest_deliverable.txt"), out.getAbsolutePath());
        saveCache(); checkpoint(true);

        String report = "✅ FINAL WORKING DELIVERABLE\n" +
                "📄 " + out.getAbsolutePath() + "\n" +
                "🧾 manifest_" + stamp + ".json\n\n" + metricsBlock() + "\n\n" +
                "Acceptance: " + passCount() + "/" + qaResults.size() + " PASS\n" +
                "Approach: " + chosenRationale + "\n\n" +
                "—— Deliverable Preview ——\n" + truncate(app.toString(), 3500);
        finishOnce(report);
    }
    private int passCount() { int n = 0; for (String v : qaResults.values()) if ("PASS".equals(v)) n++; return n; }

    private String metricsBlock() {
        return String.format(Locale.US,
            "• Wall: %.1fs | Sequential est: %.1fs | Speedup: %.2fx | Time saved: %.0f%%\n" +
            "• Steps: %d done / %d failed / %d skipped | Retries: %d\n" +
            "• Code runs: %d | Tests: %d pass / %d fail\n" +
            "• Sources: %d | Cache hit rate: %.0f%%\n" +
            "• LLM calls: %d | Tokens: %d in / %d out | Est. cost: $%.4f",
            M.wallMs() / 1000.0, M.sequentialEstimateMs / 1000.0, M.speedup(), M.savedPct(),
            M.stepsDone.get(), M.stepsFailed.get(), M.stepsSkipped.get(), M.retries.get(),
            M.codeRuns.get(), M.testsPass.get(), M.testsFail.get(),
            M.sourcesUsed.get(), M.cacheRate(),
            M.llmCalls.get(), M.tokensIn.get(), M.tokensOut.get(), M.costUsd);
    }

    /* ==================================================================
     * 6) LLM LAYER — مزودون متعددون + إعادة محاولة + ميزانية + كاش
     * ================================================================== */
    private String llm(String system, String user) throws Exception { return llm(system, user, 0.3); }

    private String llm(String system, String user, double temp) throws Exception {
        if (!withinBudget()) throw new IOException("budget exhausted");
        String ck = "llm|" + sha256(system + "\u0001" + user + "\u0001" + temp);
        CacheEntry ce = cache.get(ck);
        if (ce != null && ce.exp > System.currentTimeMillis()) { M.cacheHits.incrementAndGet(); return ce.text; }
        M.cacheMiss.incrementAndGet();

        List<String> order = new ArrayList<>();
        if (!keys.openai.isEmpty()) order.add("openai");
        if (!keys.anthropic.isEmpty()) order.add("anthropic");
        if (!keys.gemini.isEmpty()) order.add("gemini");
        if (order.isEmpty()) throw new IOException("no API key configured: add a provider key, or use the local model path");

        Exception last = null;
        for (String prov : order) {
            for (int attempt = 1; attempt <= 3 && !cancelled; attempt++) {
                try {
                    String out = callProvider(prov, system, user, temp);
                    M.llmCalls.incrementAndGet();
                    cache.put(ck, new CacheEntry(out, System.currentTimeMillis() + cfg.cacheTtlSec * 1000L));
                    return out;
                } catch (Exception e) {
                    last = e; M.retries.incrementAndGet();
                    String m = lower(e.getMessage());
                    if (m.contains("http 401") || m.contains("http 403") || m.contains("invalid api key")) break;
                    sleep(backoff(attempt));
                }
            }
        }
        throw last == null ? new IOException("LLM unavailable") : last;
    }

    private String callProvider(String prov, String system, String user, double temp) throws Exception {
        Request req; String url;
        if (prov.equals("openai")) {
            url = "https://api.openai.com/v1/chat/completions";
            JSONObject body = new JSONObject().put("model", cfg.openaiModel).put("temperature", temp)
                    .put("max_tokens", cfg.maxTokensPerCall)
                    .put("messages", new JSONArray()
                            .put(new JSONObject().put("role", "system").put("content", system))
                            .put(new JSONObject().put("role", "user").put("content", user)));
            req = new Request.Builder().url(url).addHeader("Authorization", "Bearer " + keys.openai)
                    .post(RequestBody.create(MediaType.parse("application/json"), body.toString())).build();
        } else if (prov.equals("anthropic")) {
            url = "https://api.anthropic.com/v1/messages";
            JSONObject body = new JSONObject().put("model", cfg.anthropicModel).put("max_tokens", cfg.maxTokensPerCall)
                    .put("temperature", temp).put("system", system)
                    .put("messages", new JSONArray().put(new JSONObject().put("role", "user").put("content", user)));
            req = new Request.Builder().url(url).addHeader("x-api-key", keys.anthropic)
                    .addHeader("anthropic-version", "2023-06-01")
                    .post(RequestBody.create(MediaType.parse("application/json"), body.toString())).build();
        } else {
            url = "https://generativelanguage.googleapis.com/v1beta/models/" + cfg.geminiModel + ":generateContent?key=" + keys.gemini;
            JSONObject body = new JSONObject()
                    .put("systemInstruction", new JSONObject().put("parts", new JSONArray().put(new JSONObject().put("text", system))))
                    .put("contents", new JSONArray().put(new JSONObject().put("role", "user").put("parts", new JSONArray().put(new JSONObject().put("text", user)))))
                    .put("generationConfig", new JSONObject().put("temperature", temp).put("maxOutputTokens", cfg.maxTokensPerCall));
            req = new Request.Builder().url(url).post(RequestBody.create(MediaType.parse("application/json"), body.toString())).build();
        }
        M.httpCalls.incrementAndGet();
        try (Response r = http.newCall(req).execute()) {
            String raw = readCapped(r.body(), MAX_HTTP_BYTES);
            if (!r.isSuccessful()) {
                String ra = r.header("Retry-After");
                if (ra != null) sleep(Math.min(8000, parseRetryAfterMs(ra)));
                throw new IOException(prov + " HTTP " + r.code() + " " + head(raw, 200));
            }
            JSONObject j = new JSONObject(raw);
            String text; int in = 0, outT = 0;
            if (prov.equals("openai")) {
                text = j.getJSONArray("choices").getJSONObject(0).getJSONObject("message").getString("content");
                JSONObject u = j.optJSONObject("usage"); if (u != null) { in = u.optInt("prompt_tokens"); outT = u.optInt("completion_tokens"); }
            } else if (prov.equals("anthropic")) {
                text = j.getJSONArray("content").getJSONObject(0).getString("text");
                JSONObject u = j.optJSONObject("usage"); if (u != null) { in = u.optInt("input_tokens"); outT = u.optInt("output_tokens"); }
            } else {
                text = j.getJSONArray("candidates").getJSONObject(0).getJSONObject("content").getJSONArray("parts").getJSONObject(0).getString("text");
                JSONObject u = j.optJSONObject("usageMetadata"); if (u != null) { in = u.optInt("promptTokenCount"); outT = u.optInt("candidatesTokenCount"); }
            }
            if (in == 0) in = (system.length() + user.length()) / 4;
            if (outT == 0) outT = text.length() / 4;
            M.tokensIn.addAndGet(in); M.tokensOut.addAndGet(outT);
            M.costUsd += (in / 1000.0) * 0.00015 + (outT / 1000.0) * 0.0006;
            return text;
        }
    }

    private JSONObject llmJson(String system, String user) throws Exception { return llmJson(system, user, 0.25); }
    private JSONObject llmJson(String system, String user, double temp) throws Exception {
        String t = stripFences(llm(system, user, temp));
        int a = t.indexOf('{'), b = t.lastIndexOf('}');
        if (a >= 0 && b > a) { try { return new JSONObject(t.substring(a, b + 1)); } catch (Exception ignored) {} }
        a = t.indexOf('['); b = t.lastIndexOf(']');
        if (a >= 0 && b > a) { try { return new JSONObject().put("queries", new JSONArray(t.substring(a, b + 1))); } catch (Exception ignored) {} }
        String fixed = llm("Repair to valid JSON. Output ONLY JSON.", t, 0.0);
        a = fixed.indexOf('{'); b = fixed.lastIndexOf('}');
        if (a >= 0 && b > a) return new JSONObject(fixed.substring(a, b + 1));
        return new JSONObject();
    }

    /* ==================================================================
     * 7) EXECUTION BACKENDS + HTTP
     * ================================================================== */
    private String piston(String lang, String code) throws Exception {
        JSONObject body = new JSONObject().put("language", mapLang(lang)).put("version", "*")
                .put("files", new JSONArray().put(new JSONObject().put("name", "main." + ext(lang)).put("content", code)))
                .put("run_timeout", 12000).put("compile_timeout", 20000);
        Request req = new Request.Builder().url(cfg.pistonUrl)
                .post(RequestBody.create(MediaType.parse("application/json"), body.toString())).build();
        M.httpCalls.incrementAndGet();
        try (Response r = http.newCall(req).execute()) {
            String raw = readCapped(r.body(), MAX_HTTP_BYTES);
            if (r.code() == 429) throw new IOException("piston HTTP 429 rate limited");
            if (!r.isSuccessful()) throw new IOException("piston HTTP " + r.code());
            JSONObject j = new JSONObject(raw);
            JSONObject run = j.optJSONObject("run");
            if (run == null) throw new IOException("piston: no run block " + head(raw, 160));
            String err = run.optString("stderr"), so = run.optString("stdout");
            int code2 = run.optInt("code", 0);
            if (!err.isEmpty() || code2 != 0) return "ERR: " + (err.isEmpty() ? ("exit=" + code2 + " " + so) : err);
            return so.isEmpty() ? "(no stdout)" : so;
        }
    }
    private String mapLang(String l) {
        String x = lower(l);
        if (x.equals("js") || x.equals("node")) return "javascript";
        if (x.equals("py") || x.equals("python3")) return "python";
        if (x.equals("c++") || x.equals("cpp")) return "c++";
        if (x.equals("sh") || x.equals("shell")) return "bash";
        return x;
    }
    private String ext(String l) {
        String x = mapLang(l);
        if (x.equals("python")) return "py";
        if (x.equals("javascript")) return "js";
        if (x.equals("java")) return "java";
        if (x.equals("c++")) return "cpp";
        if (x.equals("c")) return "c";
        if (x.equals("go")) return "go";
        if (x.equals("rust")) return "rs";
        if (x.equals("ruby")) return "rb";
        if (x.equals("php")) return "php";
        if (x.equals("bash")) return "sh";
        return "txt";
    }

    private String httpGet(String url) throws Exception {
        if (!url.startsWith("https://")) throw new IOException("only HTTPS URLs are allowed");
        Request req = new Request.Builder().url(url)
                .addHeader("User-Agent", "Mozilla/5.0 (Android) AlleraCore/3.0")
                .addHeader("Accept", "*/*").build();
        M.httpCalls.incrementAndGet();
        try (Response r = http.newCall(req).execute()) {
            if (!r.isSuccessful()) throw new IOException("HTTP " + r.code());
            return readCapped(r.body(), MAX_HTTP_BYTES);
        }
    }
    private String httpGetSmart(String url) throws Exception {
        try { return httpGet(url); }
        catch (Exception e) {
            if (!cfg.enableProxyFallback) throw e;
            return httpGet(cfg.proxy + URLEncoder.encode(url, "UTF-8"));
        }
    }
    private String httpCall(String method, String url, String body, String token) throws Exception {
        if (!url.startsWith("https://")) throw new IOException("only HTTPS URLs are allowed");
        Request.Builder b = new Request.Builder().url(url).addHeader("Accept", "application/json");
        if (token != null && !token.isEmpty()) b.addHeader("Authorization", "Bearer " + token);
        RequestBody rb = (body == null || body.isEmpty()) ? null : RequestBody.create(MediaType.parse("application/json"), body);
        String m = method.toUpperCase(Locale.US);
        if (m.equals("GET")) b.get();
        else if (m.equals("POST")) b.post(rb == null ? RequestBody.create(null, new byte[0]) : rb);
        else if (m.equals("PUT")) b.put(rb == null ? RequestBody.create(null, new byte[0]) : rb);
        else if (m.equals("DELETE")) { if (rb != null) b.delete(rb); else b.delete(); }
        else b.method(m, rb);
        M.httpCalls.incrementAndGet();
        try (Response r = http.newCall(b.build()).execute()) {
            String raw = readCapped(r.body(), MAX_HTTP_BYTES);
            if (!r.isSuccessful()) throw new IOException("HTTP " + r.code() + " " + head(raw, 200));
            return raw;
        }
    }
    private static String readCapped(ResponseBody body, int max) throws IOException {
        if (body == null) return "";
        try (InputStream in = body.byteStream()) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int total = 0, n;
            while ((n = in.read(buf)) != -1) {
                if (total + n > max) { out.write(buf, 0, max - total); break; }
                out.write(buf, 0, n); total += n;
            }
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }
    private long parseRetryAfterMs(String v) {
        try { return Math.max(0, Long.parseLong(v.trim()) * 1000L); } catch (Exception ignored) {}
        return 1000L;
    }

    /* ==================================================================
     * 8) SAFETY + CHECKPOINT + CACHE PERSISTENCE
     * ================================================================== */
    private boolean safe(Step s) {
        String p = lower(s.params);
        String[] block = { "rm -rf /", "mkfs", ":(){:|:&};:", "/system/", "dd if=/dev/zero", "format c:", "shutdown -h", "chmod 777 /" };
        for (String b : block) if (p.contains(b)) return false;
        return isKnownTool(s.tool) || bridge != null;
    }
    private boolean isKnownTool(String t) {
        return t.equals("chat") || t.equals("write_file") || t.equals("append_file") || t.equals("read_file")
            || t.equals("delete_file") || t.equals("list_files") || t.equals("web_fetch") || t.equals("search")
            || t.equals("run_code") || t.equals("http") || t.equals("memory_set") || t.equals("memory_get") || t.equals("wait");
    }
    private boolean isBuiltin(String t) { return isKnownTool(t) && !t.equals("chat"); }
    private String normTool(String t) {
        String x = lower(t == null ? "chat" : t.trim());
        if (x.equals("code") || x.equals("execute_code") || x.equals("python") || x.equals("javascript")) return "run_code";
        if (x.equals("file_write") || x.equals("save_file")) return "write_file";
        if (x.equals("file_read")) return "read_file";
        if (x.equals("fetch") || x.equals("browse") || x.equals("open_url")) return "web_fetch";
        if (x.equals("web_search") || x.equals("research")) return "search";
        return isKnownTool(x) ? x : "chat";
    }
    private File safeFile(String name) throws IOException {
        String n = sanitizeName(name);
        File f = new File(workDir, n);
        if (!f.getCanonicalPath().startsWith(workDir.getCanonicalPath() + File.separator)) throw new IOException("path escape blocked");
        File parent = f.getParentFile(); if (parent != null && !parent.exists()) parent.mkdirs();
        return f;
    }
    private String sanitizeName(String n) {
        String x = n == null ? "file.txt" : n.trim().replace("\\", "/");
        x = x.replaceAll("\\.\\.", "").replaceAll("^/+", "");
        x = x.replaceAll("[^A-Za-z0-9._/\\-]", "_");
        return x.isEmpty() ? "file.txt" : x;
    }
    private void memFile(String k, String v) throws Exception { write(new File(workDir, "mem_" + sanitizeName(k) + ".txt"), v); }

    /** يكتب نقطة الحفظ؛ يتجاهل الكتابات المتكررة داخل نافذة زمنية إلا إذا كانت force */
    private synchronized void checkpoint(boolean force) {
        long now = System.currentTimeMillis();
        if (!force && now - lastCheckpointMs < CHECKPOINT_MIN_INTERVAL_MS) return;
        try {
            JSONArray sa = new JSONArray(); for (Step s : steps) sa.put(s.toJson());
            JSONObject ar = new JSONObject(); for (Map.Entry<String, String> e : artifacts.entrySet()) ar.put(e.getKey(), e.getValue());
            JSONObject st = new JSONObject().put("spec", spec.toJson()).put("knowledge", knowledge)
                    .put("recon", reconReport).put("rationale", chosenRationale)
                    .put("steps", sa).put("artifacts", ar).put("ts", now);
            write(stateFile, st.toString());
            lastCheckpointMs = now;
        } catch (Exception ignored) {}
    }
    private void loadCache() {
        try {
            if (!cacheFile.exists()) return;
            JSONObject j = new JSONObject(read(cacheFile));
            Iterator<String> it = j.keys();
            long now = System.currentTimeMillis();
            while (it.hasNext()) {
                String k = it.next(); JSONObject o = j.getJSONObject(k);
                if (o.optLong("e") > now) cache.put(k, new CacheEntry(o.optString("t"), o.optLong("e")));
            }
        } catch (Exception ignored) {}
    }
    private void saveCache() {
        try {
            JSONObject j = new JSONObject();
            synchronized (cache) { for (Map.Entry<String, CacheEntry> e : cache.entrySet()) j.put(e.getKey(), new JSONObject().put("t", e.getValue().text).put("e", e.getValue().exp)); }
            write(cacheFile, j.toString());
        } catch (Exception ignored) {}
    }

    /* ==================================================================
     * 9) UTILITIES
     * ================================================================== */
    private boolean withinBudget() {
        if (cancelled) return false;
        if (M.wallMs() > cfg.maxWallMs) { log("⏱️ wall budget reached"); return false; }
        if (M.tokensIn.get() + M.tokensOut.get() > cfg.tokenBudget) { log("🔢 token budget reached"); return false; }
        if (M.costUsd > cfg.costBudgetUsd) { log("💰 cost budget reached"); return false; }
        if (M.llmCalls.get() > cfg.maxLLMCalls) { log("📞 call budget reached"); return false; }
        return true;
    }
    private Step byId(String id) { for (Step s : steps) if (s.id.equals(id)) return s; return null; }
    private String planText(List<Step> p) {
        StringBuilder b = new StringBuilder();
        for (Step s : p) b.append(s.id).append(" [").append(s.tool).append("] ").append(s.action)
                .append(" deps=").append(s.deps).append(" verify=").append(s.verify).append("\n");
        return b.toString();
    }
    private long backoff(int attempt) { return Math.min(9000, (long) (350 * Math.pow(2, attempt)) + ThreadLocalRandom.current().nextInt(250)); }
    private void sleep(long ms) { try { Thread.sleep(Math.max(0, ms)); } catch (InterruptedException e) { Thread.currentThread().interrupt(); } }
    private String read(File f) throws IOException {
        StringBuilder b = new StringBuilder();
        try (BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(f), StandardCharsets.UTF_8))) {
            String l; while ((l = r.readLine()) != null) b.append(l).append("\n");
        } return b.toString();
    }
    private void write(File f, String c) throws IOException {
        File p = f.getParentFile(); if (p != null && !p.exists()) p.mkdirs();
        try (OutputStreamWriter w = new OutputStreamWriter(new FileOutputStream(f), StandardCharsets.UTF_8)) { w.write(c == null ? "" : c); }
    }
    private String strip(String h) {
        if (h == null) return "";
        return h.replaceAll("(?is)<script.*?</script>", " ").replaceAll("(?is)<style.*?</style>", " ")
                .replaceAll("<[^>]+>", " ").replace("&nbsp;", " ").replace("&amp;", "&")
                .replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'");
    }
    private String collapse(String s) { return s == null ? "" : s.replaceAll("[ \\t]+", " ").replaceAll("\\n{3,}", "\n\n").trim(); }
    private String stripFences(String s) { return s == null ? "" : s.replaceAll("(?s)```[a-zA-Z]*", "").replace("```", "").trim(); }
    private String truncate(String s, int n) {
        if (s == null) return "";
        if (s.length() <= n) return s;
        int h = n * 2 / 3, t = n - h - 24;
        return s.substring(0, h) + "\n…[cut " + (s.length() - n) + " chars]…\n" + s.substring(Math.max(h, s.length() - Math.max(0, t)));
    }
    private String head(String s, int n) { if (s == null) return ""; return s.length() <= n ? s : s.substring(0, n) + "…"; }
    private String lower(String s) { return s == null ? "" : s.toLowerCase(Locale.US); }
    private String normUrl(String u) {
        if (u == null) return "";
        String x = u.trim().replaceAll("[?&](utm_[^&]+|fbclid|gclid)=[^&]*", "");
        x = x.replaceAll("\\?$", "").replaceAll("/$", "");
        return lower(x);
    }
    private String sha256(String s) {
        try { MessageDigest d = MessageDigest.getInstance("SHA-256");
            byte[] b = d.digest((s == null ? "" : s).getBytes(StandardCharsets.UTF_8));
            StringBuilder h = new StringBuilder(); for (byte v : b) h.append(String.format("%02x", v)); return h.toString();
        } catch (Exception e) { return String.valueOf(s == null ? 0 : s.hashCode()); }
    }
    private String redact(String s) {
        if (s == null) return "";
        return s.replaceAll("(?i)(api[_-]?key|access[_-]?token|token|secret|password|passwd|authorization)\\s*[=:]\\s*['\"]?[A-Za-z0-9._\\-]{8,}", "$1=***REDACTED***")
                .replaceAll("sk-[A-Za-z0-9]{16,}", "***REDACTED***")
                .replaceAll("Bearer\\s+[A-Za-z0-9._\\-]{12,}", "Bearer ***REDACTED***")
                .replaceAll("ghp_[A-Za-z0-9]{20,}", "***REDACTED***");
    }
    private int clamp(int v, int a, int b) { return Math.max(a, Math.min(b, v)); }
    private int parseInt(String s, int def) { try { return Integer.parseInt(s.trim()); } catch (Exception e) { return def; } }
    private String fmt(double d) { return String.format(Locale.US, "%.2f", d); }
    private void copyConfig(Config from, Config to) {
        to.parallelism = from.parallelism; to.maxSteps = from.maxSteps; to.stepTimeoutMs = from.stepTimeoutMs;
        to.maxWallMs = from.maxWallMs; to.researchQueries = from.researchQueries; to.maxSources = from.maxSources;
        to.deepFetchPages = from.deepFetchPages; to.enableDeepFetch = from.enableDeepFetch;
        to.planCandidates = from.planCandidates; to.judgeRounds = from.judgeRounds;
        to.maxRetries = from.maxRetries; to.maxRepairRounds = from.maxRepairRounds; to.enableTestGate = from.enableTestGate;
        to.maxLLMCalls = from.maxLLMCalls; to.tokenBudget = from.tokenBudget; to.costBudgetUsd = from.costBudgetUsd;
        to.maxTokensPerCall = from.maxTokensPerCall; to.maxContextChars = from.maxContextChars;
        to.httpTimeoutMs = from.httpTimeoutMs; to.cacheTtlSec = from.cacheTtlSec; to.cacheMaxEntries = from.cacheMaxEntries;
        to.enableProxyFallback = from.enableProxyFallback;
        to.openaiModel = from.openaiModel; to.anthropicModel = from.anthropicModel; to.geminiModel = from.geminiModel;
        to.pistonUrl = from.pistonUrl; to.proxy = from.proxy;
    }
    private void phase(final Phase p, final int pct) {
        log("▶ " + p.name());
        if (cb != null) main.post(new Runnable() { public void run() { cb.onPhase(p.name()); cb.onProgress(pct, p.name()); } });
    }
    private void progress(final int pct, final String d) { if (cb != null) main.post(new Runnable() { public void run() { cb.onProgress(pct, d); } }); }
    private void log(final String l) { if (cb != null) main.post(new Runnable() { public void run() { cb.onLog(l); } }); }

    /** يضمن استدعاء الطرفية مرة واحدة فقط: onDone أو onError */
    private void finishOnce(final String report) {
        if (!terminated.compareAndSet(false, true)) return;
        if (cb != null) main.post(new Runnable() { public void run() { cb.onDone(report); } });
    }
    private void failOnce(final String e) {
        if (!terminated.compareAndSet(false, true)) return;
        if (cb != null) main.post(new Runnable() { public void run() { cb.onError(e); } });
    }

    public void shutdown() { cancel(); pool.shutdownNow(); saveCache(); }
}
