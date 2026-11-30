(function () {
  "use strict";

  var STATUS_AR = { open: "مفتوحة", in_progress: "قيد التنفيذ", done: "منجزة", blocked: "معلّقة" };
  var PRIORITY_AR = { low: "منخفضة", normal: "عادية", high: "عالية", urgent: "عاجلة" };
  var NEXT = { open: "in_progress", in_progress: "done", done: "open", blocked: "open" };

  function $(id) { return document.getElementById(id); }

  function setText(el, text, cls) {
    el.textContent = "";
    var span = document.createElement("span");
    span.textContent = text;
    if (cls) span.className = cls;
    el.appendChild(span);
  }

  function api(method, path, body) {
    var opts = { method: method, headers: {} };
    if (body !== undefined) {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
    return fetch(path, opts).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) {
          var err = new Error(data.error || "تعذّر تنفيذ الطلب. أعد المحاولة.");
          err.status = res.status;
          throw err;
        }
        return data;
      });
    });
  }

  function renderStatus(s) {
    var box = $("status");
    box.textContent = "";
    function line(text, cls) {
      var d = document.createElement("div");
      d.textContent = text;
      if (cls) d.className = cls;
      box.appendChild(d);
    }
    var LTR = "\u2066", PDI = "\u2069";
    line(s.model.reachable
      ? "النموذج المحلي متصل (" + LTR + s.model.model + PDI + ")."
      : "النموذج المحلي غير متصل. التشغيل: allera/tools/start_local_llm.sh", s.model.reachable ? "ok" : "bad");
    line("عدد المهام: " + s.tasks.total);
    if (s.app && s.app.external_api === false) {
      line("يعمل محلياً دون أي مفتاح أو توكن، ولا يتصل بخدمة خارجية.", "ok");
    } else {
      line("يتصل بخدمة خارجية. راجع إعدادات الموصلات.", "bad");
    }
    if (s.build && s.build.checks) {
      var c = s.build.checks;
      line("آخر بناء: " + (s.build.generated_at || "غير معروف") + " على الفرع " + (s.build.commit || "؟") + ".");
      if (c.app_tests) line("اختبارات التطبيق: نجح " + c.app_tests.passed + "، فشل " + c.app_tests.failed + ".", c.app_tests.failed ? "bad" : "ok");
      if (c.core_tests) line("اختبارات النواة: نجح " + c.core_tests.passed + "، فشل " + c.core_tests.failed + ".", c.core_tests.failed ? "bad" : "ok");
      if (c.skills) line("المهارات المتحقق منها: " + c.skills.ok + " من " + c.skills.total + ".", c.skills.ok === c.skills.total ? "ok" : "bad");
    } else {
      line("لم يُبنَ تقرير الحالة بعد. شغّل tools/build_status.py.");
    }
  }

  function loadStatus() {
    return api("GET", "/api/status").then(renderStatus).catch(function (e) {
      setText($("status"), e.message, "bad");
    });
  }

  function renderTasks(items) {
    var list = $("task-list");
    list.textContent = "";
    if (!items.length) {
      var empty = document.createElement("li");
      empty.textContent = "لا توجد مهام بعد.";
      list.appendChild(empty);
      return;
    }
    items.forEach(function (t) {
      var li = document.createElement("li");
      var title = document.createElement("strong");
      title.textContent = t.title;
      var meta = document.createElement("span");
      meta.className = "meta";
      meta.textContent = (PRIORITY_AR[t.priority] || t.priority) + " · " + (STATUS_AR[t.status] || t.status);
      var btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = "التالية";
      btn.addEventListener("click", function () {
        api("POST", "/api/tasks/update", { id: t.id, status: NEXT[t.status] || "open" })
          .then(loadTasks)
          .catch(function (e) { setText($("task-err"), e.message, "err"); });
      });
      li.appendChild(title);
      li.appendChild(meta);
      li.appendChild(btn);
      list.appendChild(li);
    });
  }

  function loadTasks() {
    return api("GET", "/api/tasks").then(function (d) {
      $("task-err").textContent = "";
      renderTasks(d.tasks);
      return loadStatus();
    }).catch(function (e) { setText($("task-err"), e.message, "err"); });
  }

  function bindForm(formId, handler) {
    $(formId).addEventListener("submit", function (ev) {
      ev.preventDefault();
      var btn = this.querySelector("button[type=submit]");
      btn.disabled = true;
      Promise.resolve().then(handler).finally(function () { btn.disabled = false; });
    });
  }

  bindForm("ask-form", function () {
    var out = $("ask-out");
    setText(out, "جارٍ التوليد…");
    return api("POST", "/api/ask", { prompt: $("ask-text").value }).then(function (d) {
      out.textContent = "";
      var ans = document.createElement("div");
      ans.textContent = d.answer;
      var note = document.createElement("small");
      note.textContent = d.provenance + (d.latency_s ? " · " + d.latency_s + " ثانية" : "");
      out.appendChild(ans);
      out.appendChild(note);
    }).catch(function (e) { setText(out, e.message, "err"); });
  });

  bindForm("task-form", function () {
    var title = $("task-title").value.trim();
    if (!title) return;
    return api("POST", "/api/tasks", { title: title, priority: $("task-priority").value })
      .then(function () { $("task-title").value = ""; return loadTasks(); })
      .catch(function (e) { setText($("task-err"), e.message, "err"); });
  });

  bindForm("calc-form", function () {
    var out = $("calc-out");
    return api("POST", "/api/calc", { expression: $("calc-expr").value }).then(function (d) {
      setText(out, "النتيجة: " + d.result);
    }).catch(function (e) { setText(out, e.message, "err"); });
  });

  bindForm("scan-form", function () {
    var out = $("scan-out");
    return api("POST", "/api/scan", { text: $("scan-text").value }).then(function (d) {
      if (d.clean) {
        setText(out, "لم يُعثر على أنماط أسرار.", "ok");
      } else {
        var kinds = d.findings.map(function (f) { return f.kind + " (سطر " + f.line + ")"; }).join("، ");
        setText(out, "وُجدت أنماط محتملة: " + kinds + ". القيم لا تُعرض.", "err");
      }
      var note = document.createElement("small");
      note.textContent = d.note;
      out.appendChild(note);
    }).catch(function (e) { setText(out, e.message, "err"); });
  });

  loadStatus();
  loadTasks();
})();
