window.__PLATFORM_CONFIG__ = window.__PLATFORM_CONFIG__ || {
  SUPABASE_URL: localStorage.getItem("platform_supabase_url") || "https://usvhlrihggbyzhhytjgv.supabase.co",
  SUPABASE_ANON_KEY: localStorage.getItem("platform_supabase_anon_key") || "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVzdmhscmloZ2dieXpoaHl0amd2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY3NDY0ODIsImV4cCI6MjExMjMyMjQ4Mn0.smqtGVl_rfOcKoQjAPFssYZ88ejOccmlEsdDOGaIrjo"
};

(() => {
  "use strict";

  /* ---------------------------------------------------------
     1. ValidationManager
     --------------------------------------------------------- */
  const ValidationManager = {
    settings: {
      national_id_length: 10,
      national_id_digits_only: true
    },
    normalizeNationalId(val) {
      return String(val ?? "").trim();
    },
    validateNationalId(nid) {
      const clean = this.normalizeNationalId(nid);
      if (!clean) return "الرجاء إدخال رقم الهوية.";
      if (!/^\d{10}$/.test(clean)) {
        return "رقم الهوية يجب أن يتكون من 10 أرقام فقط.";
      }
      return null;
    },
    bindDigitsOnly10(inputEl) {
      if (!inputEl) return;
      inputEl.addEventListener("input", () => {
        const digits = inputEl.value.replace(/\D/g, "").slice(0, 10);
        if (inputEl.value !== digits) inputEl.value = digits;
      });
    },
    isUuid(val) {
      return typeof val === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(val.trim());
    }
  };

  /* ---------------------------------------------------------
     2. UIManager (XSS-safe DOM creation, Modals, Toasts, Theme)
     --------------------------------------------------------- */
  const UIManager = {
    el(tag, attrs = {}, children = []) {
      const node = document.createElement(tag);
      for (const [k, v] of Object.entries(attrs)) {
        if (k === "className") node.className = v;
        else if (k === "text") node.textContent = v;
        else if (k.startsWith("on") && typeof v === "function") {
          node.addEventListener(k.slice(2).toLowerCase(), v);
        } else if (v !== null && v !== undefined) {
          node.setAttribute(k, String(v));
        }
      }
      for (const child of Array.isArray(children) ? children : [children]) {
        if (child !== null && child !== undefined) {
          node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
        }
      }
      return node;
    },
    clear(container) {
      while (container.firstChild) container.removeChild(container.firstChild);
    },
    toast(message, type = "info") {
      const region = document.getElementById("toast-region");
      const item = this.el("div", { className: `toast ${type}`, text: message });
      region.appendChild(item);
      if (typeof region.showPopover === "function") {
        try {
          if (!region.matches(":popover-open")) region.showPopover();
        } catch {}
      }

      let timer = null;
      let removed = false;
      const dismiss = () => {
        if (removed) return;
        removed = true;
        item.classList.add("is-leaving");
        setTimeout(() => {
          item.remove();
          if (!region.childElementCount && typeof region.hidePopover === "function") {
            try {
              if (region.matches(":popover-open")) region.hidePopover();
            } catch {}
          }
        }, 200);
      };
      const schedule = (ms = 4200) => {
        clearTimeout(timer);
        timer = setTimeout(dismiss, ms);
      };
      item.addEventListener("mouseenter", () => clearTimeout(timer));
      item.addEventListener("mouseleave", () => schedule(2500));
      schedule(4200);
    },
    showAlert(el, message, type = "danger") {
      el.className = `alert alert-${type}`;
      el.textContent = message;
      el.classList.remove("hidden");
    },
    hideAlert(el) {
      el.classList.add("hidden");
      el.textContent = "";
    },
    confirm(title, message, okText = "تأكيد", isDanger = false) {
      return new Promise((resolve) => {
        const dialog = document.getElementById("confirm-dialog");
        document.getElementById("confirm-dialog-title").textContent = title;
        document.getElementById("confirm-dialog-message").textContent = message;
        const okBtn = document.getElementById("confirm-dialog-ok-btn");
        okBtn.textContent = okText;
        okBtn.className = isDanger ? "btn btn-danger" : "btn btn-primary";

        const onClose = () => {
          const val = dialog.returnValue;
          dialog.returnValue = "";
          dialog.removeEventListener("close", onClose);
          resolve(val === "confirm");
        };
        dialog.addEventListener("close", onClose);
        dialog.showModal();
      });
    },
    formatDate(iso) {
      if (!iso) return "—";
      try {
        return new Intl.DateTimeFormat("ar-SA", {
          year: "numeric",
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit"
        }).format(new Date(iso));
      } catch {
        return iso;
      }
    },
    statusBadge(status) {
      const map = {
        draft: ["مسودة", "badge-draft"],
        published: ["مفتوح", "badge-published"],
        closed: ["مغلق", "badge-closed"]
      };
      const [label, cls] = map[status] || [status, "badge-draft"];
      return this.el("span", { className: `badge ${cls}`, text: label });
    },
    refreshIcons(root = document) {
      if (window.lucide && typeof window.lucide.createIcons === "function") {
        try {
          window.lucide.createIcons(root && root !== document ? { root } : undefined);
        } catch {
          window.lucide.createIcons();
        }
      }
    },
    debounce(fn, waitMs = 280) {
      let timer = null;
      return (...args) => {
        clearTimeout(timer);
        timer = setTimeout(() => fn(...args), waitMs);
      };
    },
    createSpinner() {
      const ns = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(ns, "svg");
      svg.setAttribute("class", "btn-spinner");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("fill", "none");
      svg.setAttribute("aria-hidden", "true");
      const track = document.createElementNS(ns, "circle");
      track.setAttribute("class", "btn-spinner-track");
      track.setAttribute("cx", "12");
      track.setAttribute("cy", "12");
      track.setAttribute("r", "9");
      track.setAttribute("stroke-width", "3");
      const arc = document.createElementNS(ns, "circle");
      arc.setAttribute("class", "btn-spinner-arc");
      arc.setAttribute("cx", "12");
      arc.setAttribute("cy", "12");
      arc.setAttribute("r", "9");
      arc.setAttribute("stroke-width", "3");
      svg.appendChild(track);
      svg.appendChild(arc);
      return svg;
    },
    loadingRow(colSpan, text = "جاري التحميل...") {
      return this.el("tr", {}, this.el("td", { colSpan: String(colSpan), className: "table-loading-cell" }, [
        this.el("div", { className: "table-loading-wrap" }, [
          this.createSpinner(),
          this.el("span", { text })
        ])
      ]));
    },
    setButtonLoading(btn, isLoading) {
      if (!btn) return;
      if (isLoading) {
        if (btn.classList.contains("is-loading")) return;
        btn.disabled = true;
        btn.setAttribute("aria-busy", "true");
        btn.classList.add("is-loading");
        btn.prepend(this.createSpinner());
      } else {
        btn.classList.remove("is-loading");
        btn.removeAttribute("aria-busy");
        btn.querySelectorAll(":scope > svg.btn-spinner").forEach((el) => el.remove());
        btn.disabled = false;
      }
    },
    async withButtonLoading(btn, fn) {
      if (btn && btn.classList.contains("is-loading")) return;
      this.setButtonLoading(btn, true);
      try {
        return await fn();
      } finally {
        this.setButtonLoading(btn, false);
      }
    }
  };

  let _xlsxLoadPromise = null;
  function loadXlsxLibrary() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    if (_xlsxLoadPromise) return _xlsxLoadPromise;
    _xlsxLoadPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js";
      script.async = true;
      script.onload = () => (window.XLSX ? resolve(window.XLSX) : reject(new Error("تعذر تهيئة مكتبة Excel.")));
      script.onerror = () => {
        _xlsxLoadPromise = null;
        reject(new Error("تعذر تحميل مكتبة Excel. تحقق من اتصال الإنترنت."));
      };
      document.head.appendChild(script);
    });
    return _xlsxLoadPromise;
  }

  /* ---------------------------------------------------------
     3. SupabaseClient (Edge Function Gateway with Cache & Timeouts)
     --------------------------------------------------------- */
  const SupabaseClient = {
    _cache: new Map(),
    _inflight: new Map(),
    getConfig() {
      return window.__PLATFORM_CONFIG__ || { SUPABASE_URL: "", SUPABASE_ANON_KEY: "" };
    },
    invalidateCache(prefix = "") {
      if (!prefix) {
        this._cache.clear();
        return;
      }
      for (const key of this._cache.keys()) {
        if (key.startsWith(prefix)) this._cache.delete(key);
      }
    },
    async callFunction(name, payload = {}, { authToken = null, timeoutMs = 20000, signal = null, cacheTtlMs = 0, forceRefresh = false } = {}) {
      const cfg = this.getConfig();
      if (!cfg.SUPABASE_URL) {
        throw new Error("لم يتم ضبط رابط Supabase في الإعدادات.");
      }

      const cacheKey = cacheTtlMs > 0 ? `${name}:${JSON.stringify(payload)}` : null;
      if (cacheKey && !forceRefresh) {
        const cached = this._cache.get(cacheKey);
        if (cached && Date.now() - cached.ts < cacheTtlMs) {
          return cached.data;
        }
        const pending = this._inflight.get(cacheKey);
        if (pending) return pending;
      }

      const url = `${cfg.SUPABASE_URL.replace(/\/+$/, "")}/functions/v1/${name}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const onExternalAbort = () => controller.abort();
      if (signal) {
        if (signal.aborted) controller.abort();
        else signal.addEventListener("abort", onExternalAbort, { once: true });
      }

      const headers = {
        "Content-Type": "application/json"
      };
      if (cfg.SUPABASE_ANON_KEY) {
        headers["apikey"] = cfg.SUPABASE_ANON_KEY;
      }
      if (authToken) {
        headers["Authorization"] = `Bearer ${authToken}`;
      } else if (cfg.SUPABASE_ANON_KEY) {
        headers["Authorization"] = `Bearer ${cfg.SUPABASE_ANON_KEY}`;
      }

      const execPromise = (async () => {
        try {
          const res = await fetch(url, {
            method: "POST",
            headers,
            body: JSON.stringify(payload),
            signal: controller.signal
          });
          const json = await res.json().catch(() => null);
          if (!res.ok || !json?.ok) {
            const errMsg = json?.error?.message || `فشل الطلب (${res.status})`;
            const err = new Error(errMsg);
            err.code = json?.error?.code || "HTTP_ERROR";
            err.status = res.status;
            throw err;
          }
          if (cacheKey) {
            this._cache.set(cacheKey, { data: json.data, ts: Date.now() });
          }
          return json.data;
        } catch (err) {
          if (err.name === "AbortError") {
            if (signal?.aborted) {
              const abortErr = new Error("تم إلغاء الطلب.");
              abortErr.code = "ABORTED";
              throw abortErr;
            }
            const timeoutErr = new Error("انتهت مهلة الاتصال بالخادم، يرجى المحاولة مرة أخرى.");
            timeoutErr.code = "TIMEOUT";
            throw timeoutErr;
          }
          if (err instanceof TypeError) {
            const netErr = new Error("تعذر الاتصال بالخادم. تحقق من اتصال الإنترنت.");
            netErr.code = "NETWORK_ERROR";
            throw netErr;
          }
          throw err;
        } finally {
          clearTimeout(timer);
          if (signal) signal.removeEventListener("abort", onExternalAbort);
          if (cacheKey) this._inflight.delete(cacheKey);
        }
      })();

      if (cacheKey) {
        this._inflight.set(cacheKey, execPromise);
      }
      return execPromise;
    },
    async _fetchRest(path, { method = "GET", body = null, authToken = null, timeoutMs = 15000, signal = null, count = false, head = false } = {}) {
      const cfg = this.getConfig();
      if (!cfg.SUPABASE_URL) {
        throw new Error("لم يتم ضبط رابط Supabase في الإعدادات.");
      }
      const url = `${cfg.SUPABASE_URL.replace(/\/+$/, "")}/rest/v1/${path}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const onExternalAbort = () => controller.abort();
      if (signal) {
        if (signal.aborted) controller.abort();
        else signal.addEventListener("abort", onExternalAbort, { once: true });
      }

      const headers = {
        apikey: cfg.SUPABASE_ANON_KEY || "",
        Authorization: `Bearer ${authToken || cfg.SUPABASE_ANON_KEY || ""}`
      };
      if (method === "POST") headers["Content-Type"] = "application/json";
      if (count) headers["Prefer"] = "count=exact";

      try {
        const res = await fetch(url, {
          method: head ? "HEAD" : method,
          headers,
          body: body !== null ? JSON.stringify(body) : undefined,
          signal: controller.signal
        });
        if (!res.ok) {
          const errJson = await res.json().catch(() => null);
          const err = new Error(errJson?.message || `فشل الطلب (${res.status})`);
          err.status = res.status;
          err.code = res.status === 401 ? "UNAUTHORIZED" : "REST_ERROR";
          throw err;
        }
        let total = null;
        if (count) {
          const cr = res.headers.get("content-range") || "";
          const m = cr.match(/\/(\d+)$/);
          if (m) total = Number(m[1]);
        }
        if (head) return { data: null, total };
        const data = await res.json();
        return { data, total };
      } catch (err) {
        if (err.name === "AbortError") {
          if (signal?.aborted) {
            const abortErr = new Error("تم إلغاء الطلب.");
            abortErr.code = "ABORTED";
            throw abortErr;
          }
          const timeoutErr = new Error("انتهت مهلة الاتصال بالخادم، يرجى المحاولة مرة أخرى.");
          timeoutErr.code = "TIMEOUT";
          throw timeoutErr;
        }
        if (err instanceof TypeError) {
          const netErr = new Error("تعذر الاتصال بالخادم. تحقق من اتصال الإنترنت.");
          netErr.code = "NETWORK_ERROR";
          throw netErr;
        }
        throw err;
      } finally {
        clearTimeout(timer);
        if (signal) signal.removeEventListener("abort", onExternalAbort);
      }
    },
    restGet(path, opts = {}) {
      return this._fetchRest(path, { ...opts, method: "GET" });
    },
    async rpc(fnName, params = {}, opts = {}) {
      const { data } = await this._fetchRest(`rpc/${fnName}`, { ...opts, method: "POST", body: params });
      return data;
    },
    async callCached(cacheKey, fetcher, { cacheTtlMs = 25000, forceRefresh = false } = {}) {
      if (!forceRefresh) {
        const cached = this._cache.get(cacheKey);
        if (cached && Date.now() - cached.ts < cacheTtlMs) {
          return cached.data;
        }
        const pending = this._inflight.get(cacheKey);
        if (pending) return pending;
      }
      const p = (async () => {
        try {
          const data = await fetcher();
          this._cache.set(cacheKey, { data, ts: Date.now() });
          return data;
        } finally {
          this._inflight.delete(cacheKey);
        }
      })();
      this._inflight.set(cacheKey, p);
      return p;
    },
    async fetchPublicPublishedExams() {
      const cfg = this.getConfig();
      if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) return [];
      const url = `${cfg.SUPABASE_URL.replace(/\/+$/, "")}/rest/v1/exams?select=id,title,status&status=eq.published&order=created_at.desc`;
      const res = await fetch(url, {
        headers: {
          apikey: cfg.SUPABASE_ANON_KEY,
          Authorization: `Bearer ${cfg.SUPABASE_ANON_KEY}`
        }
      });
      if (!res.ok) return [];
      return res.json();
    },
    async fetchPublicSettings() {
      const CACHE_KEY = "si_public_settings_v1";
      const cfg = this.getConfig();
      if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) return null;
      const url = `${cfg.SUPABASE_URL.replace(/\/+$/, "")}/rest/v1/platform_settings?select=*&id=eq.1`;
      try {
        const res = await fetch(url, {
          headers: {
            apikey: cfg.SUPABASE_ANON_KEY,
            Authorization: `Bearer ${cfg.SUPABASE_ANON_KEY}`
          }
        });
        if (!res.ok) return null;
        const rows = await res.json();
        const row = rows[0] || null;
        if (row) {
          try { sessionStorage.setItem(CACHE_KEY, JSON.stringify(row)); } catch {}
        }
        return row;
      } catch {
        return null;
      }
    },
    getCachedPublicSettings() {
      try {
        const raw = sessionStorage.getItem("si_public_settings_v1");
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null;
      }
    }
  };

  /* ---------------------------------------------------------
     4. AuthManager
     --------------------------------------------------------- */
  const AuthManager = {
    STORAGE_KEY: "si_admin_session",
    getSession() {
      try {
        const raw = sessionStorage.getItem(this.STORAGE_KEY);
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null;
      }
    },
    getToken() {
      return this.getSession()?.access_token || null;
    },
    setSession(session) {
      sessionStorage.setItem(this.STORAGE_KEY, JSON.stringify(session));
    },
    clearSession() {
      sessionStorage.removeItem(this.STORAGE_KEY);
    },
    async login(username, password) {
      const data = await SupabaseClient.callFunction("admin-login", { username, password });
      this.setSession(data);
      return data;
    },
    logout() {
      this.clearSession();
      AppRouter.showAdminLogin();
    }
  };

  /* ---------------------------------------------------------
     5. ExcelImportManager (SheetJS)
     --------------------------------------------------------- */
  const ExcelImportManager = {
    async ensureXlsx() {
      return loadXlsxLibrary();
    },
    async parseQuestionsFile(file) {
      const XLSX = await this.ensureXlsx();
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(sheet, { defval: "", raw: false });

      if (rows.length !== 10) {
        throw new Error(`يجب أن يحتوي ملف الأسئلة على 10 أسئلة بالضبط (الحالي: ${rows.length}).`);
      }

      return rows.map((r, i) => {
        const num = i + 1;
        const question = String(r.question ?? "").trim();
        const optionA = String(r.option_a ?? "").trim();
        const optionB = String(r.option_b ?? "").trim();
        const optionC = String(r.option_c ?? "").trim();
        const optionD = String(r.option_d ?? "").trim();
        const correct = String(r.correct_answer ?? "").trim().toUpperCase();

        if (!question) throw new Error(`السؤال رقم ${num} فارغ.`);
        if (!optionA || !optionB) throw new Error(`الاختيار A و B مطلوبان في السؤال ${num}.`);

        const isTF = !optionC && !optionD;
        if (!isTF && (!optionC || !optionD)) {
          throw new Error(`السؤال ${num} يجب أن يحتوي على 4 اختيارات أو اختيارين (صح/خطأ).`);
        }
        if (isTF && !["A", "B"].includes(correct)) {
          throw new Error(`السؤال ${num} (صح/خطأ): الإجابة الصحيحة يجب أن تكون A أو B.`);
        }
        if (!isTF && !["A", "B", "C", "D"].includes(correct)) {
          throw new Error(`السؤال ${num}: الإجابة الصحيحة يجب أن تكون A أو B أو C أو D.`);
        }

        return {
          question_text: question,
          option_a: optionA,
          option_b: optionB,
          option_c: isTF ? null : optionC,
          option_d: isTF ? null : optionD,
          question_type: isTF ? "true_false" : "mcq",
          correct_answer: correct
        };
      });
    },
    async parseStudentsFile(file) {
      const XLSX = await this.ensureXlsx();
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(sheet, { defval: "", raw: false });

      const accepted = [];
      const rejected = [];
      const seen = new Set();
      let duplicates = 0;

      rows.forEach((r, idx) => {
        const nid = ValidationManager.normalizeNationalId(r.national_id);
        const name = String(r.student_name ?? r.full_name ?? "").trim();
        const err = ValidationManager.validateNationalId(nid);
        if (err) {
          rejected.push({ row: idx + 2, national_id: nid, reason: err });
          return;
        }
        if (name.length < 2) {
          rejected.push({ row: idx + 2, national_id: nid, reason: "اسم الطالب مطلوب" });
          return;
        }
        if (seen.has(nid)) {
          duplicates++;
          return;
        }
        seen.add(nid);
        accepted.push({ national_id: nid, full_name: name });
      });

      return { total: rows.length, accepted, rejected, duplicates };
    }
  };

  /* ---------------------------------------------------------
     6. ExcelExportManager (SheetJS Multi-Sheet Export)
     --------------------------------------------------------- */
  const ExcelExportManager = {
    async exportExamResults(exam, stats, rows, includeExamCol = false) {
      const XLSX = await loadXlsxLibrary();

      // Sheet 1: Student Results (blank score for non-attenders, NEVER 0)
      const headers = includeExamCol
        ? ["رقم الهوية", "اسم الطالب", "اسم الاختبار", "الدرجة", "حالة الاختبار", "تاريخ الإرسال"]
        : ["رقم الهوية", "اسم الطالب", "الدرجة", "حالة الاختبار", "تاريخ الإرسال"];
      const sheet1Data = [
        headers,
        ...rows.map((r) => {
          const base = [{ t: "s", v: String(r.national_id) }, r.full_name];
          if (includeExamCol) base.push(r.exam_title || "");
          base.push(
            r.score === null || r.score === undefined ? "" : Number(r.score),
            r.status_label,
            r.submitted_at ? UIManager.formatDate(r.submitted_at) : ""
          );
          return base;
        })
      ];
      const ws1 = XLSX.utils.aoa_to_sheet(sheet1Data);
      ws1["!cols"] = includeExamCol
        ? [{ wch: 18 }, { wch: 30 }, { wch: 28 }, { wch: 12 }, { wch: 20 }, { wch: 24 }]
        : [{ wch: 18 }, { wch: 30 }, { wch: 12 }, { wch: 20 }, { wch: 24 }];

      // Sheet 2: Summary Statistics
      const sheet2Data = [
        ["الإحصائية", "القيمة"],
        ["اسم الاختبار", exam.title],
        ["عدد الطلاب المصرح لهم", Number(stats.authorized_count ?? 0)],
        ["عدد الطلاب الذين أكملوا الاختبار", Number(stats.completed_count ?? 0)],
        ["عدد الطلاب الذين لم يؤدوا الاختبار", Number(stats.pending_count ?? 0)],
        ["نسبة المشاركة (%)", Number(stats.participation_rate ?? 0)],
        ["متوسط الدرجات", Number(stats.average_score ?? 0)],
        ["أعلى درجة", Number(stats.highest_score ?? 0)],
        ["أقل درجة", Number(stats.lowest_score ?? 0)]
      ];
      const ws2 = XLSX.utils.aoa_to_sheet(sheet2Data);
      ws2["!cols"] = [{ wch: 32 }, { wch: 28 }];

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws1, "النتائج");
      XLSX.utils.book_append_sheet(wb, ws2, "الإحصائيات");

      const safeName = exam.title.replace(/[\\/:*?"<>|]/g, "_");
      XLSX.writeFile(wb, `نتائج_${safeName}.xlsx`);
    },
    async downloadQuestionsTemplate() {
      const XLSX = await loadXlsxLibrary();
      const rows = [
        ["question", "option_a", "option_b", "option_c", "option_d", "correct_answer"],
        ["ما المقصود بالتخطيط الاستراتيجي في الإدارة الحديثة؟", "تحديد الأهداف بعيدة المدى ووسائل تحقيقها", "تنفيذ المهام اليومية الروتينية فقط", "مراقبة الحضور والانصراف", "إعداد كشوف الرواتب الشهرية", "A"],
        ["أي من العناصر التالية يُعد من وظائف الإدارة الأساسية؟", "التخطيط والتنظيم والتوجيه والرقابة", "التسويق والإعلان فقط", "الشحن والتخليص الجمركي", "الصيانة الكهربائية", "A"],
        ["تهدف الرقابة الإدارية إلى التأكد من سير العمل وفق الخطط الموضوعة.", "صح", "خطأ", "", "", "A"],
        ["ما هي الوحدة الأساسية لقياس سرعة المعالج في الحاسب الآلي؟", "الجيجابايت", "الجيجاهيرتز", "البيكسل", "الواط", "B"],
        ["يُعد بروتوكول HTTPS غير مشفر ولا يصلح للمنصات التعليمية.", "صح", "خطأ", "", "", "B"],
        ["أي من قواعد البيانات التالية تُصنف ضمن قواعد البيانات العلائقية؟", "MongoDB", "Redis", "PostgreSQL", "Memcached", "C"],
        ["ما المقصود بالنسخ الاحتياطي التزايدي (Incremental Backup)؟", "نسخ جميع الملفات في كل مرة", "نسخ الملفات التي تغيرت منذ آخر نسخ احتياطي", "حذف الملفات القديمة تلقائيًا", "نقل النظام إلى خادم آخر", "B"],
        ["التواصل الفعّال داخل بيئة العمل يقلل من الأخطاء التشغيلية.", "صح", "خطأ", "", "", "A"],
        ["أي مما يلي يُعد من مهارات إدارة الوقت؟", "تأجيل المهام المهمة", "تحديد الأولويات وجدولة المهام", "العمل دون أهداف محددة", "تجاهل المواعيد النهائية", "B"],
        ["ما الهدف الرئيسي من تحليل المخاطر في المشاريع؟", "زيادة تكلفة المشروع", "توقع المشكلات المحتملة ووضع خطط للتعامل معها", "إلغاء مرحلة الاختبار", "تقليل عدد الموظفين", "B"]
      ];
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet(rows);
      ws["!cols"] = [{ wch: 52 }, { wch: 36 }, { wch: 36 }, { wch: 30 }, { wch: 30 }, { wch: 16 }];
      XLSX.utils.book_append_sheet(wb, ws, "الأسئلة");
      XLSX.writeFile(wb, "exam-template.xlsx");
    },
    async downloadStudentsTemplate() {
      const XLSX = await loadXlsxLibrary();
      const rows = [
        ["national_id", "student_name"],
        [{ t: "s", v: "1000000001" }, "أحمد محمد العتيبي"],
        [{ t: "s", v: "1000000002" }, "سارة عبدالله القحطاني"],
        [{ t: "s", v: "0123456789" }, "خالد فهد الدوسري"]
      ];
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet(rows);
      ws["!cols"] = [{ wch: 18 }, { wch: 32 }];
      XLSX.utils.book_append_sheet(wb, ws, "الطلاب");
      XLSX.writeFile(wb, "students-template.xlsx");
    }
  };

  /* ---------------------------------------------------------
     7. AdminDashboard
     --------------------------------------------------------- */
  const AdminDashboard = {
    async load() {
      const token = AuthManager.getToken();
      if (!token) return;
      try {
        const data = await SupabaseClient.callFunction(
          "get-exam-results",
          { action: "dashboard" },
          { authToken: token }
        );
        if (data.settings) {
          AppRouter.applySettings(data.settings);
        }
      } catch (err) {
        if (err.status === 401) AuthManager.logout();
      }
    }
  };

  /* ---------------------------------------------------------
     8. ExamManager
     --------------------------------------------------------- */
  const ExamManager = {
    page: 1,
    pageSize: 20,
    parsedQuestions: null,
    parsedStudents: null,

    init() {
      document.getElementById("goto-create-exam-btn").addEventListener("click", () => {
        AppRouter.switchAdminTab("create-exam");
      });
      document.getElementById("download-questions-template-btn").addEventListener("click", (e) => {
        const btn = e.currentTarget;
        UIManager.withButtonLoading(btn, async () => {
          try {
            await ExcelExportManager.downloadQuestionsTemplate();
          } catch (err) {
            UIManager.toast(err.message, "error");
          }
        });
      });
      document.getElementById("download-students-template-btn").addEventListener("click", (e) => {
        const btn = e.currentTarget;
        UIManager.withButtonLoading(btn, async () => {
          try {
            await ExcelExportManager.downloadStudentsTemplate();
          } catch (err) {
            UIManager.toast(err.message, "error");
          }
        });
      });

      // Create Exam File Inputs & Dropzones
      const bindDropzone = (zoneId, inputId, labelId, defaultText) => {
        const zone = document.getElementById(zoneId);
        const input = document.getElementById(inputId);
        const label = document.getElementById(labelId);
        const updateLabel = (file) => {
          if (file) {
            label.textContent = file.name;
            zone.classList.add("has-file");
          } else {
            label.textContent = defaultText;
            zone.classList.remove("has-file");
          }
        };
        input.addEventListener("change", () => updateLabel(input.files?.[0]));
        zone.addEventListener("dragover", (e) => { e.preventDefault(); zone.classList.add("dragover"); });
        zone.addEventListener("dragleave", () => zone.classList.remove("dragover"));
        zone.addEventListener("drop", (e) => {
          e.preventDefault();
          zone.classList.remove("dragover");
          if (e.dataTransfer?.files?.length) {
            input.files = e.dataTransfer.files;
            input.dispatchEvent(new Event("change"));
          }
        });
      };
      bindDropzone("questions-dropzone", "questions-excel-input", "questions-file-label", "اضغط لاختيار ملف الأسئلة (.xlsx)");
      bindDropzone("students-dropzone", "students-excel-input", "students-file-label", "اضغط لاختيار ملف الطلاب (.xlsx)");

      document.getElementById("questions-excel-input").addEventListener("change", async (e) => {
        const saveBtn = document.getElementById("save-new-exam-btn");
        this.parsedQuestions = null;
        saveBtn.disabled = true;

        const file = e.target.files?.[0];
        if (!file) return;
        try {
          const qs = await ExcelImportManager.parseQuestionsFile(file);
          this.parsedQuestions = qs;
          saveBtn.disabled = false;
          UIManager.toast(`تم تحميل ${qs.length} أسئلة بنجاح`, "success");
        } catch (err) {
          UIManager.toast(err.message, "error");
        }
      });

      document.getElementById("students-excel-input").addEventListener("change", async (e) => {
        this.parsedStudents = null;

        const file = e.target.files?.[0];
        if (!file) return;
        try {
          const res = await ExcelImportManager.parseStudentsFile(file);
          this.parsedStudents = res.accepted;
          UIManager.toast(`تم تجهيز ${res.accepted.length} طالب للاستيراد`, "success");
        } catch (err) {
          UIManager.toast(err.message, "error");
        }
      });

      document.getElementById("create-exam-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        await this.handleCreateExam();
      });
    },

    async handleCreateExam() {
      const title = document.getElementById("new-exam-title").value.trim();
      const btn = document.getElementById("save-new-exam-btn");

      if (title.length < 2) {
        UIManager.toast("اسم الاختبار يجب أن لا يقل عن حرفين.", "warning");
        return;
      }
      if (!this.parsedQuestions || this.parsedQuestions.length !== 10) {
        UIManager.toast("الرجاء رفع ملف أسئلة صحيح يحتوي على 10 أسئلة.", "warning");
        return;
      }

      let created = false;
      await UIManager.withButtonLoading(btn, async () => {
        try {
          await SupabaseClient.callFunction("create-exam", {
            title,
            questions: this.parsedQuestions,
            students: this.parsedStudents || []
          }, { authToken: AuthManager.getToken() });

          SupabaseClient.invalidateCache();
          UIManager.toast("تم إنشاء الاختبار وفتحه بنجاح", "success");
          document.getElementById("create-exam-form").reset();
          document.getElementById("questions-file-label").textContent = "اضغط لاختيار ملف الأسئلة (.xlsx)";
          document.getElementById("students-file-label").textContent = "اضغط لاختيار ملف الطلاب (.xlsx)";
          document.getElementById("questions-dropzone").classList.remove("has-file");
          document.getElementById("students-dropzone").classList.remove("has-file");
          this.parsedQuestions = null;
          this.parsedStudents = null;
          created = true;
          AppRouter.switchAdminTab("exams");
        } catch (err) {
          UIManager.toast(err.message, "error");
        }
      });
      if (created) btn.disabled = true;
    },

    _loadedOnce: false,
    async ensureExamsLoaded() {
      if (this._loadedOnce) return;
      await this.loadList();
    },
    async loadList(forceRefresh = false) {
      const tbody = document.getElementById("exams-table-body");
      if (!this._loadedOnce || forceRefresh) {
        UIManager.clear(tbody);
        tbody.appendChild(UIManager.loadingRow(2));
      }

      try {
        const token = AuthManager.getToken();
        const offset = (this.page - 1) * this.pageSize;
        const cacheKey = `rest:exams:${this.page}:${this.pageSize}`;

        const data = await SupabaseClient.callCached(cacheKey, async () => {
          const { data: exams, total } = await SupabaseClient.restGet(
            `exams?select=id,title,status,created_at,published_at,closed_at&order=created_at.desc&offset=${offset}&limit=${this.pageSize}`,
            { authToken: token, count: true }
          );
          const examIds = (exams || []).map((e) => e.id);
          const countsMap = {};
          if (examIds.length > 0) {
            const counts = await SupabaseClient.rpc("fn_get_exam_counts", { p_exam_ids: examIds }, { authToken: token });
            for (const c of counts || []) {
              countsMap[c.exam_id] = c;
            }
          }
          const enriched = (exams || []).map((e) => {
            const c = countsMap[e.id] || {};
            const q = Number(c.questions_count ?? 0);
            const auth = Number(c.authorized_count ?? 0);
            const sub = Number(c.submitted_count ?? 0);
            return {
              ...e,
              questions_count: q,
              authorized_count: auth,
              submitted_count: sub,
              pending_count: Math.max(0, auth - sub)
            };
          });
          return {
            exams: enriched,
            pagination: { page: this.page, page_size: this.pageSize, total: total ?? enriched.length }
          };
        }, { cacheTtlMs: 30000, forceRefresh });

        this._loadedOnce = true;
        this.renderTable(data.exams || []);
        this.renderPagination(data.pagination);
        this.populateExamSelects(data.exams || []);
        UIManager.refreshIcons(tbody);
      } catch (err) {
        if (err.status === 401) { AuthManager.logout(); return; }
        UIManager.toast(err.message, "error");
      }
    },

    populateExamSelects(exams) {
      const selects = [
        { el: document.getElementById("results-exam-select"), emptyLabel: "جميع الاختبارات" }
      ];
      selects.forEach(({ el, emptyLabel }) => {
        if (!el) return;
        const current = el.value;
        UIManager.clear(el);
        el.appendChild(UIManager.el("option", { value: "", text: emptyLabel }));
        exams.forEach((ex) => {
          el.appendChild(UIManager.el("option", { value: ex.id, text: ex.title }));
        });
        if (current) el.value = current;
      });
    },

    renderTable(exams) {
      const tbody = document.getElementById("exams-table-body");
      UIManager.clear(tbody);
      if (exams.length === 0) {
        tbody.appendChild(UIManager.el("tr", {}, UIManager.el("td", { colSpan: "2", className: "empty-state", text: "لا توجد اختبارات حاليًا." })));
        return;
      }

      const iconBtn = (cls, icon, label, onClick) =>
        UIManager.el("button", { type: "button", className: `btn ${cls} btn-sm`, onClick }, [
          UIManager.el("i", { "data-lucide": icon, style: "width:14px; height:14px;" }),
          UIManager.el("span", { text: label })
        ]);

      const frag = document.createDocumentFragment();
      exams.forEach((ex) => {
        const actions = UIManager.el("div", { className: "exam-actions-cell" });

        if (ex.status === "draft" || ex.status === "closed") {
          actions.appendChild(iconBtn("btn-soft-primary", "play", "فتح", (e) => this.publishExam(ex, e.currentTarget)));
        }
        if (ex.status === "published") {
          actions.appendChild(iconBtn("btn-soft-warning", "pause", "إغلاق", (e) => this.closeExam(ex, e.currentTarget)));
        }

        actions.appendChild(iconBtn("btn-secondary", "list-checks", "الأسئلة", (e) => this.previewQuestions(ex, e.currentTarget)));
        actions.appendChild(iconBtn("btn-secondary", "users", "الطلاب", (e) => StudentManager.openForExam(ex, e.currentTarget)));
        actions.appendChild(iconBtn("btn-secondary", "bar-chart-2", "النتائج", () => {
          document.getElementById("results-exam-select").value = ex.id;
          ResultsManager.examId = ex.id;
          ResultsManager.page = 1;
          AppRouter.switchAdminTab("results");
        }));
        actions.appendChild(iconBtn("btn-secondary", "pencil", "تعديل الاسم", () => this.renameExam(ex)));
        actions.appendChild(iconBtn("btn-soft-danger", "trash-2", "حذف", (e) => this.deleteExam(ex, e.currentTarget)));

        const metaItems = [
          UIManager.el("span", { className: "exam-meta-pill", text: `الأسئلة: ${ex.questions_count ?? 10}` }),
          UIManager.el("span", { className: "exam-meta-pill", text: `المصرح لهم: ${ex.authorized_count ?? 0}` }),
          UIManager.el("span", { className: "exam-meta-pill", text: `المكتملون: ${ex.submitted_count ?? 0}` }),
          UIManager.el("span", { className: "exam-meta-pill", text: `المتبقي: ${ex.pending_count ?? 0}` })
        ];

        const titleAndStatus = UIManager.el("div", { className: "exam-title-cell" }, [
          UIManager.el("div", { className: "exam-title-row" }, [
            UIManager.el("span", { style: "font-weight:700; color:var(--text-primary);", text: ex.title }),
            UIManager.statusBadge(ex.status)
          ]),
          UIManager.el("div", { className: "exam-meta-row" }, metaItems)
        ]);

        frag.appendChild(UIManager.el("tr", {}, [
          UIManager.el("td", { "data-label": "الاختبار" }, titleAndStatus),
          UIManager.el("td", { "data-label": "الإجراءات" }, actions)
        ]));
      });
      tbody.appendChild(frag);
    },

    renderPagination(pag) {
      const box = document.getElementById("exams-pagination");
      UIManager.clear(box);
      if (!pag || pag.total <= pag.page_size) return;
      const totalPages = Math.ceil(pag.total / pag.page_size);
      box.appendChild(UIManager.el("span", { text: `صفحة ${pag.page} من ${totalPages} (الإجمالي: ${pag.total})` }));
      const btns = UIManager.el("div", { style: "display:flex; gap:0.5rem;" }, [
        UIManager.el("button", {
          type: "button",
          className: "btn btn-secondary btn-sm",
          text: "السابق",
          disabled: pag.page <= 1 ? "disabled" : null,
          onClick: (e) => UIManager.withButtonLoading(e.currentTarget, () => { this.page--; return this.loadList(); })
        }),
        UIManager.el("button", {
          type: "button",
          className: "btn btn-secondary btn-sm",
          text: "التالي",
          disabled: pag.page >= totalPages ? "disabled" : null,
          onClick: (e) => UIManager.withButtonLoading(e.currentTarget, () => { this.page++; return this.loadList(); })
        })
      ]);
      box.appendChild(btns);
    },

    async publishExam(ex, btn) {
      const ok = await UIManager.confirm("فتح الاختبار", `هل تريد فتح اختبار "${ex.title}" للطلاب الآن؟`, "فتح الاختبار");
      if (!ok) return;
      await UIManager.withButtonLoading(btn, async () => {
        try {
          await SupabaseClient.callFunction("publish-exam", { exam_id: ex.id }, { authToken: AuthManager.getToken() });
          SupabaseClient.invalidateCache();
          UIManager.toast("تم فتح الاختبار بنجاح", "success");
          this.loadList(true);
        } catch (err) {
          UIManager.toast(err.message, "error");
        }
      });
    },

    async closeExam(ex, btn) {
      const ok = await UIManager.confirm("إغلاق الاختبار", `هل تريد إغلاق اختبار "${ex.title}" ومنع أي محاولات جديدة؟`, "إغلاق الاختبار", true);
      if (!ok) return;
      await UIManager.withButtonLoading(btn, async () => {
        try {
          await SupabaseClient.callFunction("close-exam", { exam_id: ex.id }, { authToken: AuthManager.getToken() });
          SupabaseClient.invalidateCache();
          UIManager.toast("تم إغلاق الاختبار", "success");
          this.loadList(true);
        } catch (err) {
          UIManager.toast(err.message, "error");
        }
      });
    },

    async deleteExam(ex, btn) {
      const ok = await UIManager.confirm(
        "حذف الاختبار نهائيًا",
        `تحذير: سيتم حذف اختبار "${ex.title}" وجميع أسئلته ونتائج الطلاب المرتبطة به نهائيًا ولا يمكن التراجع. هل تريد المتابعة؟`,
        "نعم، حذف نهائي",
        true
      );
      if (!ok) return;
      await UIManager.withButtonLoading(btn, async () => {
        try {
          await SupabaseClient.callFunction("update-exam", { action: "delete", exam_id: ex.id }, { authToken: AuthManager.getToken() });
          SupabaseClient.invalidateCache();
          UIManager.toast("تم حذف الاختبار بنجاح", "success");
          this.loadList(true);
          AdminDashboard.load();
        } catch (err) {
          UIManager.toast(err.message, "error");
        }
      });
    },

    async renameExam(ex) {
      const dialog = document.getElementById("generic-dialog");
      document.getElementById("generic-dialog-title").textContent = "تعديل اسم الاختبار";
      const body = document.getElementById("generic-dialog-body");
      UIManager.clear(body);
      const input = UIManager.el("input", { type: "text", className: "form-input", value: ex.title });
      const saveBtn = UIManager.el("button", {
        type: "button",
        className: "btn btn-primary",
        style: "margin-top:0.75rem;",
        text: "حفظ الاسم الجديد",
        onClick: () => {
          const title = input.value.trim();
          if (title.length < 2) return UIManager.toast("الاسم قصير جدًا", "error");
          return UIManager.withButtonLoading(saveBtn, async () => {
            try {
              await SupabaseClient.callFunction("update-exam", { action: "rename", exam_id: ex.id, title }, { authToken: AuthManager.getToken() });
              SupabaseClient.invalidateCache();
              dialog.close();
              UIManager.toast("تم تحديث اسم الاختبار", "success");
              this.loadList(true);
            } catch (err) {
              UIManager.toast(err.message, "error");
            }
          });
        }
      });
      body.appendChild(UIManager.el("div", { className: "form-group" }, [
        UIManager.el("label", { className: "form-label", text: "اسم الاختبار" }),
        input,
        saveBtn
      ]));
      dialog.showModal();
    },

    async previewQuestions(ex, btn) {
      await UIManager.withButtonLoading(btn, async () => {
        try {
          const token = AuthManager.getToken();
          const [{ data: questions }, { total: attemptTotal }] = await Promise.all([
            SupabaseClient.restGet(
              `exam_questions?select=*&exam_id=eq.${ex.id}&order=sort_order.asc`,
              { authToken: token }
            ),
            SupabaseClient.restGet(
              `exam_attempts?select=id&exam_id=eq.${ex.id}&limit=1`,
              { authToken: token, count: true, head: true }
            )
          ]);
          const data = { questions: questions || [], has_attempts: (attemptTotal ?? 0) > 0 };

          const dialog = document.getElementById("generic-dialog");
          document.getElementById("generic-dialog-title").textContent = `معاينة وتعديل أسئلة: ${ex.title}`;
          const body = document.getElementById("generic-dialog-body");
          UIManager.clear(body);

          if (data.has_attempts) {
            body.appendChild(UIManager.el("div", {
              className: "alert alert-info",
              text: "ملاحظة: توجد محاولات مسجلة مسبقًا؛ أي تعديل على الأسئلة سيُطبق على الطلاب الجدد فقط دون تغيير درجات من أتموا الاختبار."
            }));
          }

          {
            const editors = [];
            (data.questions || []).forEach((q) => {
              const isTF = q.question_type === "true_false";
              const qInput = UIManager.el("input", { type: "text", className: "form-input", value: q.question_text });
              const aInput = UIManager.el("input", { type: "text", className: "form-input", value: q.option_a });
              const bInput = UIManager.el("input", { type: "text", className: "form-input", value: q.option_b });
              const cInput = isTF ? null : UIManager.el("input", { type: "text", className: "form-input", value: q.option_c || "" });
              const dInput = isTF ? null : UIManager.el("input", { type: "text", className: "form-input", value: q.option_d || "" });

              const corrSelect = UIManager.el("select", { className: "form-select" },
                (isTF ? ["A", "B"] : ["A", "B", "C", "D"]).map((opt) =>
                  UIManager.el("option", { value: opt, text: opt, selected: q.correct_answer === opt ? "selected" : null })
                )
              );

              editors.push({ qInput, aInput, bInput, cInput, dInput, corrSelect });

              body.appendChild(UIManager.el("div", { className: "card", style: "margin-bottom:0.85rem;" }, [
                UIManager.el("strong", { style: "display:block; margin-bottom:0.5rem;", text: `السؤال ${q.sort_order} (${isTF ? "صح / خطأ" : "اختيار من متعدد"})` }),
                UIManager.el("div", { className: "form-group" }, [
                  UIManager.el("label", { className: "form-label", text: "نص السؤال" }),
                  qInput
                ]),
                UIManager.el("div", { className: "options-editor-grid" }, [
                  UIManager.el("div", { className: "form-group" }, [UIManager.el("label", { className: "form-label", text: "الاختيار A" }), aInput]),
                  UIManager.el("div", { className: "form-group" }, [UIManager.el("label", { className: "form-label", text: "الاختيار B" }), bInput]),
                  cInput ? UIManager.el("div", { className: "form-group" }, [UIManager.el("label", { className: "form-label", text: "الاختيار C" }), cInput]) : null,
                  dInput ? UIManager.el("div", { className: "form-group" }, [UIManager.el("label", { className: "form-label", text: "الاختيار D" }), dInput]) : null
                ]),
                UIManager.el("div", { className: "form-group", style: "margin-bottom:0;" }, [
                  UIManager.el("label", { className: "form-label", text: "الإجابة الصحيحة" }),
                  corrSelect
                ])
              ]));
            });

            const saveBtn = UIManager.el("button", {
              type: "button",
              className: "btn btn-primary",
              style: "width:100%; margin-top:0.25rem;",
              text: "حفظ تعديلات الأسئلة",
              onClick: () => UIManager.withButtonLoading(saveBtn, async () => {
                try {
                  const updatedQuestions = editors.map((ed) => ({
                    question_text: ed.qInput.value.trim(),
                    option_a: ed.aInput.value.trim(),
                    option_b: ed.bInput.value.trim(),
                    option_c: ed.cInput ? ed.cInput.value.trim() : null,
                    option_d: ed.dInput ? ed.dInput.value.trim() : null,
                    correct_answer: ed.corrSelect.value
                  }));
                  await SupabaseClient.callFunction("update-exam", {
                    action: "update_questions",
                    exam_id: ex.id,
                    questions: updatedQuestions
                  }, { authToken: AuthManager.getToken() });
                  SupabaseClient.invalidateCache();
                  dialog.close();
                  UIManager.toast("تم حفظ تعديلات الأسئلة بنجاح", "success");
                } catch (err) {
                  UIManager.toast(err.message, "error");
                }
              })
            });
            body.appendChild(saveBtn);
          }

          dialog.showModal();
        } catch (err) {
          UIManager.toast(err.message, "error");
        }
      });
    }
  };

  /* ---------------------------------------------------------
     9. StudentManager (Exam Students Popup Modal)
     --------------------------------------------------------- */
  const StudentManager = {
    examId: "",
    examTitle: "",
    page: 1,
    pageSize: 20,
    search: "",
    statusFilter: "all",

    init() {
      const dlg = document.getElementById("exam-students-dialog");
      document.getElementById("close-exam-students-btn").addEventListener("click", () => dlg.close());
      document.getElementById("ok-exam-students-btn").addEventListener("click", () => dlg.close());

      const debouncedSearch = UIManager.debounce(() => {
        this.page = 1;
        this.load(true);
      }, 280);
      document.getElementById("exam-students-search").addEventListener("input", (e) => {
        this.search = e.target.value.trim();
        debouncedSearch();
      });
      document.getElementById("exam-students-status-filter").addEventListener("change", (e) => {
        this.statusFilter = e.target.value;
        this.page = 1;
        this.load();
      });

      document.getElementById("exam-student-add-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        if (!this.examId) return;
        const nid = ValidationManager.normalizeNationalId(document.getElementById("exam-student-nid").value);
        const fullName = document.getElementById("exam-student-name").value.trim();
        const err = ValidationManager.validateNationalId(nid);
        if (err) return UIManager.toast(err, "warning");
        if (fullName.length < 2) return UIManager.toast("يرجى إدخال اسم الطالب", "warning");

        const submitBtn = document.getElementById("exam-student-add-btn");
        await UIManager.withButtonLoading(submitBtn, async () => {
          try {
            await SupabaseClient.callFunction("add-exam-student", {
              exam_id: this.examId,
              national_id: nid,
              full_name: fullName
            }, { authToken: AuthManager.getToken() });
            SupabaseClient.invalidateCache();
            document.getElementById("exam-student-add-form").reset();
            UIManager.toast("تمت إضافة الطالب للاختبار بنجاح", "success");
            await this.load(true);
            ExamManager.loadList(true);
          } catch (apiErr) {
            UIManager.toast(apiErr.message, "error");
          }
        });
      });
    },

    async openForExam(ex, triggerBtn) {
      this.examId = ex.id;
      this.examTitle = ex.title;
      this.page = 1;
      this.search = "";
      this.statusFilter = "all";
      document.getElementById("exam-students-title").textContent = `طلاب الاختبار: ${ex.title}`;
      document.getElementById("exam-student-add-form").reset();
      document.getElementById("exam-students-search").value = "";
      document.getElementById("exam-students-status-filter").value = "all";

      await UIManager.withButtonLoading(triggerBtn, async () => {
        await this.load(true);
        const dlg = document.getElementById("exam-students-dialog");
        dlg.showModal();
        UIManager.refreshIcons(dlg);
      });
    },

    _abortCtrl: null,
    async load(forceRefresh = false) {
      if (!this.examId) return;
      if (this._abortCtrl) this._abortCtrl.abort();
      this._abortCtrl = new AbortController();
      const { signal } = this._abortCtrl;

      const tbody = document.getElementById("exam-students-table-body");
      UIManager.clear(tbody);
      tbody.appendChild(UIManager.loadingRow(3));

      try {
        const token = AuthManager.getToken();
        const offset = (this.page - 1) * this.pageSize;
        const cacheKey = `rest:exam_students:${this.examId}:${this.page}:${this.pageSize}:${this.search}:${this.statusFilter}`;

        const data = await SupabaseClient.callCached(cacheKey, async () => {
          const rpcRows = await SupabaseClient.rpc("fn_get_exam_details_rows", {
            p_exam_id: this.examId,
            p_search: this.search,
            p_status_filter: this.statusFilter,
            p_limit: this.pageSize,
            p_offset: offset
          }, { authToken: token, signal });
          const total = rpcRows?.length ? Number(rpcRows[0].total_count ?? 0) : 0;
          const rows = (rpcRows || []).map((r) => ({
            student_id: r.student_id,
            national_id: r.national_id,
            full_name: r.full_name,
            completed: Boolean(r.completed),
            status_label: r.completed ? "مكتمل" : "لم يؤد الاختبار",
            added_at: r.added_at
          }));
          return { rows, pagination: { page: this.page, page_size: this.pageSize, total } };
        }, { cacheTtlMs: 20000, forceRefresh });

        const list = data.rows || [];
        UIManager.clear(tbody);
        if (list.length === 0) {
          tbody.appendChild(UIManager.el("tr", {}, UIManager.el("td", { colSpan: "3", className: "empty-state", text: "لا يوجد طلاب مسجلون في هذا الاختبار." })));
        } else {
          const frag = document.createDocumentFragment();
          list.forEach((st) => {
            const actionCell = UIManager.el("td");
            const btnsWrap = UIManager.el("div", { style: "display:flex; gap:0.4rem; flex-wrap:wrap;" });
            if (!st.completed) {
              btnsWrap.appendChild(UIManager.el("button", {
                type: "button",
                className: "btn btn-danger btn-sm",
                text: "حذف الطالب",
                onClick: (e) => this.removeFromExam(st, e.currentTarget)
              }));
            } else {
              btnsWrap.appendChild(UIManager.el("button", {
                type: "button",
                className: "btn btn-soft-warning btn-sm",
                text: "إعادة المحاولة",
                onClick: (e) => this.resetAttempt(st, e.currentTarget)
              }));
              btnsWrap.appendChild(UIManager.el("button", {
                type: "button",
                className: "btn btn-soft-danger btn-sm",
                text: "حذف الطالب",
                onClick: (e) => this.deleteStudent(st, e.currentTarget)
              }));
            }
            actionCell.appendChild(btnsWrap);

            frag.appendChild(UIManager.el("tr", {}, [
              UIManager.el("td", { text: st.full_name }),
              UIManager.el("td", { text: st.national_id }),
              actionCell
            ]));
          });
          tbody.appendChild(frag);
        }
        this.renderPagination(data.pagination);
      } catch (err) {
        if (err.code === "ABORTED") return;
        if (err.status === 401) { AuthManager.logout(); return; }
        UIManager.toast(err.message, "error");
      }
    },

    renderPagination(pag) {
      const box = document.getElementById("exam-students-pagination");
      UIManager.clear(box);
      if (!pag || pag.total <= pag.page_size) return;
      const totalPages = Math.ceil(pag.total / pag.page_size);
      box.appendChild(UIManager.el("span", { text: `صفحة ${pag.page} من ${totalPages} (الإجمالي: ${pag.total})` }));
      box.appendChild(UIManager.el("div", { style: "display:flex; gap:0.5rem;" }, [
        UIManager.el("button", {
          type: "button",
          className: "btn btn-secondary btn-sm",
          text: "السابق",
          disabled: pag.page <= 1 ? "disabled" : null,
          onClick: (e) => UIManager.withButtonLoading(e.currentTarget, () => { this.page--; return this.load(); })
        }),
        UIManager.el("button", {
          type: "button",
          className: "btn btn-secondary btn-sm",
          text: "التالي",
          disabled: pag.page >= totalPages ? "disabled" : null,
          onClick: (e) => UIManager.withButtonLoading(e.currentTarget, () => { this.page++; return this.load(); })
        })
      ]));
    },

    async removeFromExam(st, btn) {
      const ok = await UIManager.confirm("حذف طالب من الاختبار", `هل تريد حذف الطالب "${st.full_name}" من هذا الاختبار؟`, "حذف", true);
      if (!ok) return;
      await UIManager.withButtonLoading(btn, async () => {
        try {
          await SupabaseClient.callFunction("remove-exam-student", {
            exam_id: this.examId,
            student_id: st.student_id
          }, { authToken: AuthManager.getToken() });
          SupabaseClient.invalidateCache();
          UIManager.toast("تم حذف الطالب من الاختبار", "success");
          await this.load(true);
          ExamManager.loadList(true);
        } catch (err) {
          UIManager.toast(err.message, "error");
        }
      });
    },

    async resetAttempt(st, btn) {
      const ok = await UIManager.confirm(
        "حذف محاولة الطالب",
        `هل تريد حذف اختبار الطالب "${st.full_name}"؟ سيتم مسح إجاباته ودرجته الحالية ليتمكن من إعادة الاختبار من جديد.`,
        "حذف وإتاحة الإعادة",
        true
      );
      if (!ok) return;
      await UIManager.withButtonLoading(btn, async () => {
        try {
          await SupabaseClient.rpc("fn_reset_student_attempt", {
            p_exam_id: this.examId,
            p_student_id: st.student_id
          }, { authToken: AuthManager.getToken() });
          SupabaseClient.invalidateCache();
          UIManager.toast("تم حذف محاولة الطالب ويمكنه الآن إعادة الاختبار", "success");
          await this.load(true);
          ExamManager.loadList(true);
        } catch (err) {
          UIManager.toast(err.message, "error");
        }
      });
    },

    async deleteStudent(st, btn) {
      const ok = await UIManager.confirm(
        "حذف الطالب نهائيًا",
        `تحذير: سيتم حذف الطالب "${st.full_name}" (رقم الهوية: ${st.national_id}) وجميع محاولاته ودرجاته من المنصة نهائيًا ولا يمكن التراجع. هل تريد المتابعة؟`,
        "نعم، حذف نهائي",
        true
      );
      if (!ok) return;
      await UIManager.withButtonLoading(btn, async () => {
        try {
          await SupabaseClient.rpc("fn_delete_student", {
            p_student_id: st.student_id
          }, { authToken: AuthManager.getToken() });
          SupabaseClient.invalidateCache();
          UIManager.toast("تم حذف الطالب بنجاح", "success");
          await this.load(true);
          ExamManager.loadList(true);
        } catch (err) {
          UIManager.toast(err.message, "error");
        }
      });
    }
  };

  /* ---------------------------------------------------------
     10. ResultsManager
     --------------------------------------------------------- */
  const ResultsManager = {
    examId: "",
    page: 1,
    pageSize: 25,
    search: "",

    init() {
      document.getElementById("results-exam-select").addEventListener("change", (e) => {
        this.examId = e.target.value;
        this.page = 1;
        AppRouter.syncHash();
        this.load();
      });
      const debouncedResultsSearch = UIManager.debounce(() => {
        this.page = 1;
        this.load(true);
      }, 280);
      document.getElementById("results-search-input").addEventListener("input", (e) => {
        this.search = e.target.value.trim();
        debouncedResultsSearch();
      });
      document.getElementById("export-results-btn").addEventListener("click", () => this.exportExcel());
    },

    _abortCtrl: null,
    async load(forceRefresh = false) {
      if (this._abortCtrl) this._abortCtrl.abort();
      this._abortCtrl = new AbortController();
      const { signal } = this._abortCtrl;

      const exportBtn = document.getElementById("export-results-btn");
      const tbody = document.getElementById("results-table-body");
      UIManager.clear(tbody);

      exportBtn.disabled = false;
      tbody.appendChild(UIManager.loadingRow(7));

      try {
        const token = AuthManager.getToken();
        const offset = (this.page - 1) * this.pageSize;
        const targetExamId = this.examId || null;
        const cacheKey = `rest:results:completed:${targetExamId || "all"}:${this.page}:${this.pageSize}:${this.search}`;

        const data = await SupabaseClient.callCached(cacheKey, async () => {
          const rpcRows = await SupabaseClient.rpc("fn_get_all_results_rows", {
            p_exam_id: targetExamId,
            p_search: this.search,
            p_status_filter: "completed",
            p_limit: this.pageSize,
            p_offset: offset
          }, { authToken: token, signal });
          const total = rpcRows?.length ? Number(rpcRows[0].total_count ?? 0) : 0;
          const rows = (rpcRows || []).map((r) => ({
            exam_id: r.exam_id,
            exam_title: r.exam_title,
            student_id: r.student_id,
            national_id: r.national_id,
            full_name: r.full_name,
            completed: true,
            status_label: "مكتمل",
            score: r.score,
            submitted_at: r.submitted_at,
            added_at: r.added_at
          }));
          return { rows, pagination: { page: this.page, page_size: this.pageSize, total } };
        }, { cacheTtlMs: 20000, forceRefresh });

        UIManager.clear(tbody);
        const rows = data.rows || [];
        if (rows.length === 0) {
          tbody.appendChild(UIManager.el("tr", {}, UIManager.el("td", { colSpan: "7", className: "empty-state", text: "لا توجد نتائج مسجلة بعد." })));
        } else {
          const frag = document.createDocumentFragment();
          rows.forEach((r) => {
            const actionCell = UIManager.el("td", { "data-label": "إجراءات" });
            actionCell.appendChild(UIManager.el("button", {
              type: "button",
              className: "btn btn-soft-danger btn-sm",
              text: "حذف المحاولة / إعادة",
              onClick: (e) => this.resetAttempt(r, e.currentTarget)
            }));

            frag.appendChild(UIManager.el("tr", {}, [
              UIManager.el("td", { "data-label": "رقم الهوية", text: r.national_id }),
              UIManager.el("td", { "data-label": "اسم الطالب", text: r.full_name }),
              UIManager.el("td", { "data-label": "اسم الاختبار", text: r.exam_title }),
              UIManager.el("td", { "data-label": "الدرجة من 10", text: `${r.score} / 10` }),
              UIManager.el("td", { "data-label": "حالة الاختبار" }, UIManager.el("span", {
                className: "badge badge-published",
                text: r.status_label
              })),
              UIManager.el("td", { "data-label": "تاريخ الإرسال", text: UIManager.formatDate(r.submitted_at) }),
              actionCell
            ]));
          });
          tbody.appendChild(frag);
        }
        this.renderPagination(data.pagination);
      } catch (err) {
        if (err.code === "ABORTED") return;
        if (err.status === 401) { AuthManager.logout(); return; }
        UIManager.toast(err.message, "error");
      }
    },

    async resetAttempt(r, btn) {
      const ok = await UIManager.confirm(
        "حذف محاولة الطالب",
        `هل تريد حذف اختبار "${r.exam_title}" للطالب "${r.full_name}"؟ سيتم مسح إجاباته ودرجته الحالية ليتمكن من إعادة الاختبار من جديد.`,
        "حذف وإتاحة الإعادة",
        true
      );
      if (!ok) return;
      await UIManager.withButtonLoading(btn, async () => {
        try {
          await SupabaseClient.rpc("fn_reset_student_attempt", {
            p_exam_id: r.exam_id,
            p_student_id: r.student_id
          }, { authToken: AuthManager.getToken() });
          SupabaseClient.invalidateCache();
          UIManager.toast("تم حذف محاولة الطالب ويمكنه الآن إعادة الاختبار", "success");
          this.load(true);
        } catch (err) {
          UIManager.toast(err.message, "error");
        }
      });
    },

    renderPagination(pag) {
      const box = document.getElementById("results-pagination");
      UIManager.clear(box);
      if (!pag || pag.total <= pag.page_size) return;
      const totalPages = Math.ceil(pag.total / pag.page_size);
      box.appendChild(UIManager.el("span", { text: `صفحة ${pag.page} من ${totalPages} (الإجمالي: ${pag.total})` }));
      box.appendChild(UIManager.el("div", { style: "display:flex; gap:0.5rem;" }, [
        UIManager.el("button", {
          type: "button",
          className: "btn btn-secondary btn-sm",
          text: "السابق",
          disabled: pag.page <= 1 ? "disabled" : null,
          onClick: (e) => UIManager.withButtonLoading(e.currentTarget, () => { this.page--; return this.load(); })
        }),
        UIManager.el("button", {
          type: "button",
          className: "btn btn-secondary btn-sm",
          text: "التالي",
          disabled: pag.page >= totalPages ? "disabled" : null,
          onClick: (e) => UIManager.withButtonLoading(e.currentTarget, () => { this.page++; return this.load(); })
        })
      ]));
    },

    async exportExcel() {
      const btn = document.getElementById("export-results-btn");
      await UIManager.withButtonLoading(btn, async () => {
        try {
          const token = AuthManager.getToken();
          if (this.examId) {
            const data = await SupabaseClient.callFunction("export-exam-results", {
              exam_id: this.examId
            }, { authToken: token, timeoutMs: 45000 });
            await ExcelExportManager.exportExamResults(data.exam, data.stats, data.rows, false);
          } else {
            const stats = await SupabaseClient.rpc("fn_get_all_results_stats", { p_exam_id: null }, { authToken: token });
            const allRows = [];
            let offset = 0;
            const chunk = 1000;
            while (true) {
              const batch = await SupabaseClient.rpc("fn_get_all_results_rows", {
                p_exam_id: null,
                p_search: this.search,
                p_status_filter: "completed",
                p_limit: chunk,
                p_offset: offset
              }, { authToken: token });
              for (const r of batch || []) {
                allRows.push({
                  national_id: r.national_id,
                  full_name: r.full_name,
                  exam_title: r.exam_title,
                  score: r.completed ? r.score : null,
                  status_label: r.completed ? "مكتمل" : "لم يؤد الاختبار",
                  submitted_at: r.completed ? r.submitted_at : null
                });
              }
              if (!batch || batch.length < chunk) break;
              offset += chunk;
            }
            await ExcelExportManager.exportExamResults({ title: "جميع_الاختبارات" }, stats, allRows, true);
          }
          UIManager.toast("تم تصدير ملف النتائج بنجاح", "success");
        } catch (err) {
          UIManager.toast(err.message, "error");
        }
      });
    }
  };

  /* ---------------------------------------------------------
     11. ExamSessionManager (Student Exam Flow & Offline Draft)
     --------------------------------------------------------- */
  const ExamSessionManager = {
    ACTIVE_SESSION_KEY: "si_active_student_exam",
    sessionToken: null,
    examId: null,
    nationalId: null,
    questions: [],
    answers: {},
    urlExamId: null,

    draftKey(examId, nid) {
      return `exam_draft_${examId}_${nid}`;
    },

    loadDraft(examId, nid) {
      try {
        const raw = localStorage.getItem(this.draftKey(examId, nid));
        return raw ? JSON.parse(raw) : {};
      } catch {
        return {};
      }
    },

    saveDraft() {
      if (!this.examId || !this.nationalId) return;
      localStorage.setItem(this.draftKey(this.examId, this.nationalId), JSON.stringify({
        answers: this.answers,
        idempotency_key: this.getOrCreateIdempotencyKey()
      }));
    },

    clearDraft() {
      if (this.examId && this.nationalId) {
        localStorage.removeItem(this.draftKey(this.examId, this.nationalId));
      }
      sessionStorage.removeItem(this.ACTIVE_SESSION_KEY);
    },

    saveActiveSession(data, nid) {
      try {
        sessionStorage.setItem(this.ACTIVE_SESSION_KEY, JSON.stringify({
          session_token: data.session_token,
          exam: data.exam,
          student: data.student,
          questions: data.questions,
          national_id: nid
        }));
      } catch {}
    },

    restoreActiveSession() {
      try {
        const raw = sessionStorage.getItem(this.ACTIVE_SESSION_KEY);
        if (!raw) return false;
        const saved = JSON.parse(raw);
        if (!saved?.session_token || !saved?.exam?.id || !Array.isArray(saved?.questions)) return false;
        this.activateExamSession(saved, saved.national_id);
        return true;
      } catch {
        return false;
      }
    },

    activateExamSession(data, nid) {
      this.sessionToken = data.session_token;
      this.examId = data.exam.id;
      this.nationalId = nid;
      this.questions = data.questions || [];

      const draft = this.loadDraft(this.examId, this.nationalId);
      this.answers = draft.answers || {};

      document.getElementById("active-exam-title").textContent = data.exam.title;
      document.getElementById("active-student-name").textContent = `الطالب: ${data.student.full_name}`;

      this.renderQuestions();
      document.getElementById("view-student").classList.add("exam-active");
      document.getElementById("student-login-section").classList.add("hidden");
      document.getElementById("student-portal-footer").classList.add("hidden");
      document.getElementById("student-exam-section").classList.remove("hidden");
      if (location.hash !== "#exam") {
        history.replaceState(null, "", "#exam");
      }
    },

    getOrCreateIdempotencyKey() {
      const existing = this.loadDraft(this.examId, this.nationalId)?.idempotency_key;
      if (existing) return existing;
      return (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
    },

    urlExamId: null,

    async init() {
      const params = new URLSearchParams(location.search);
      const rawExamId = params.get("exam");
      this.urlExamId = rawExamId && ValidationManager.isUuid(rawExamId) ? rawExamId.trim() : null;

      document.getElementById("student-login-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        await this.handleStudentEnter();
      });
    },

    async handleStudentEnter() {
      const alertEl = document.getElementById("student-login-alert");
      const btn = document.getElementById("student-enter-btn");
      UIManager.hideAlert(alertEl);

      const nid = ValidationManager.normalizeNationalId(document.getElementById("student-national-id").value);

      const nidErr = ValidationManager.validateNationalId(nid);
      if (nidErr) {
        UIManager.showAlert(alertEl, nidErr, "danger");
        return;
      }

      await UIManager.withButtonLoading(btn, async () => {
        btn.lastChild.textContent = " جاري التحقق...";
        try {
          const payload = { national_id: nid };
          if (this.urlExamId) payload.exam_id = this.urlExamId;

          const data = await SupabaseClient.callFunction("get-exam-access", payload);
          this.saveActiveSession(data, nid);
          this.activateExamSession(data, nid);
        } catch (err) {
          if (err.code === "NOT_AUTHORIZED") {
            UIManager.clear(alertEl);
            alertEl.className = "alert alert-danger";
            alertEl.style.justifyContent = "center";
            alertEl.style.textAlign = "center";
            alertEl.appendChild(UIManager.el("div", {}, [
              UIManager.el("div", { text: err.message }),
              UIManager.el("div", { style: "margin-top: 0.25rem;" }, [
                UIManager.el("a", {
                  href: "https://wa.me/966504669243",
                  target: "_blank",
                  rel: "noopener noreferrer",
                  className: "alert-wa-link",
                  text: "تواصل واتساب مشرف دبلوم إدارة الموارد البشرية"
                })
              ])
            ]));
            alertEl.classList.remove("hidden");
          } else {
            alertEl.style.justifyContent = "";
            alertEl.style.textAlign = "";
            UIManager.showAlert(alertEl, err.message, "danger");
          }
          alertEl.scrollIntoView({ behavior: "smooth", block: "center" });
        } finally {
          btn.lastChild.textContent = "دخول الاختبار";
        }
      });
    },

    renderQuestions() {
      const container = document.getElementById("questions-container");
      UIManager.clear(container);
      const frag = document.createDocumentFragment();

      this.questions.forEach((q, idx) => {
        const qNum = idx + 1;
        const currentAns = this.answers[q.id] || "";
        const card = UIManager.el("article", {
          className: `question-card ${currentAns ? "answered" : ""}`,
          id: `q-card-${q.id}`
        });

        card.appendChild(UIManager.el("span", { className: "question-num", text: `السؤال ${qNum}` }));
        card.appendChild(UIManager.el("h3", { className: "question-text", text: q.question_text }));

        const optsList = UIManager.el("div", { className: "options-list" });
        const entries = [
          ["A", q.option_a],
          ["B", q.option_b],
          q.option_c ? ["C", q.option_c] : null,
          q.option_d ? ["D", q.option_d] : null
        ].filter(Boolean);

        entries.forEach(([key, labelText]) => {
          const isSelected = currentAns === key;
          const radio = UIManager.el("input", {
            type: "radio",
            name: `q_${q.id}`,
            value: key,
            checked: isSelected ? "checked" : null,
            onChange: () => {
              this.answers[q.id] = key;
              this.saveDraft();
              card.classList.add("answered");
              optsList.querySelectorAll(".option-label").forEach((lbl) => lbl.classList.remove("selected"));
              label.classList.add("selected");
              this.updateCounter();
            }
          });
          const label = UIManager.el("label", {
            className: `option-label ${isSelected ? "selected" : ""}`
          }, [radio, UIManager.el("span", { text: labelText })]);
          optsList.appendChild(label);
        });

        card.appendChild(optsList);
        frag.appendChild(card);
      });

      container.appendChild(frag);
      this.updateCounter();
    },

    updateCounter() {
      const count = Object.keys(this.answers).filter((qid) =>
        this.questions.some((q) => q.id === qid && this.answers[qid])
      ).length;
      document.getElementById("answered-counter").textContent = `تمت الإجابة: ${count} / 10`;
    }
  };

  /* ---------------------------------------------------------
     12. ExamSubmissionManager (Idempotent & Network-Safe)
     --------------------------------------------------------- */
  const ExamSubmissionManager = {
    submitting: false,
    pendingIdempotencyKey: null,

    init() {
      document.getElementById("student-exam-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        await this.handleSubmit();
      });

      window.addEventListener("online", () => {
        document.getElementById("network-badge").classList.add("hidden");
        const alertEl = document.getElementById("student-exam-alert");
        if (this.pendingIdempotencyKey) {
          UIManager.showAlert(alertEl, "عاد الاتصال بالإنترنت. جاري التحقق من إرسال إجاباتك...", "info");
          this.executeSubmission(this.pendingIdempotencyKey);
        }
      });

      window.addEventListener("offline", () => {
        document.getElementById("network-badge").classList.remove("hidden");
      });
    },

    async handleSubmit() {
      if (this.submitting) return;
      const alertEl = document.getElementById("student-exam-alert");
      UIManager.hideAlert(alertEl);

      const qs = ExamSessionManager.questions;
      const ans = ExamSessionManager.answers;
      const missing = qs.filter((q) => !ans[q.id]);

      if (missing.length > 0) {
        UIManager.showAlert(alertEl, `يجب الإجابة عن جميع الأسئلة العشرة قبل الإرسال (متبقي ${missing.length}).`, "warning");
        document.getElementById(`q-card-${missing[0].id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }

      const confirmed = await UIManager.confirm(
        "تأكيد إرسال الاختبار",
        "هل أنت متأكد من إرسال إجاباتك النهائية؟ لا يمكن التعديل أو إعادة المحاولة بعد الإرسال.",
        "نعم، إرسال الإجابات"
      );
      if (!confirmed) return;

      const idempKey = ExamSessionManager.getOrCreateIdempotencyKey();
      this.pendingIdempotencyKey = idempKey;
      await this.executeSubmission(idempKey);
    },

    async executeSubmission(idempotencyKey) {
      if (this.submitting) return;
      this.submitting = true;
      const btn = document.getElementById("submit-exam-btn");
      const alertEl = document.getElementById("student-exam-alert");

      const answersPayload = ExamSessionManager.questions.map((q) => ({
        question_id: q.id,
        selected_answer: ExamSessionManager.answers[q.id]
      }));

      await UIManager.withButtonLoading(btn, async () => {
        btn.lastChild.textContent = " جاري الإرسال...";
        try {
          const res = await SupabaseClient.callFunction("submit-exam", {
            session_token: ExamSessionManager.sessionToken,
            exam_id: ExamSessionManager.examId,
            idempotency_key: idempotencyKey,
            answers: answersPayload
          }, { timeoutMs: 25000 });

          this.pendingIdempotencyKey = null;
          ExamSessionManager.clearDraft();
          document.getElementById("view-student").classList.remove("exam-active");
          document.getElementById("student-exam-section").classList.add("hidden");
          document.getElementById("student-portal-footer").classList.add("hidden");
          document.getElementById("student-success-section").classList.remove("hidden");
          document.getElementById("submission-timestamp").textContent = `وقت التسجيل: ${UIManager.formatDate(res.submitted_at)}`;
          UIManager.refreshIcons();
        } catch (err) {
          if (err.code === "NETWORK_ERROR" || err.code === "TIMEOUT") {
            UIManager.showAlert(
              alertEl,
              "انقطع الاتصال أثناء الإرسال. إجاباتك محفوظة محليًا، وسيتم إعادة التحقق عند عودة الاتصال أو يمكنك الضغط على إرسال مرة أخرى.",
              "warning"
            );
          } else {
            this.pendingIdempotencyKey = null;
            UIManager.showAlert(alertEl, err.message, "danger");
          }
        } finally {
          btn.lastChild.textContent = "إرسال الاختبار";
          this.submitting = false;
        }
      });
    }
  };

  /* ---------------------------------------------------------
     AppRouter & Bootstrap
     --------------------------------------------------------- */
  const AppRouter = {
    mode: "student",
    currentTab: "exams",
    VALID_TABS: ["exams", "create-exam", "results"],

    init() {
      document.getElementById("go-admin-link").addEventListener("click", (e) => {
        e.preventDefault();
        if (AuthManager.getToken()) this.showAdminApp(this.currentTab);
        else this.showAdminLogin();
      });

      document.getElementById("back-to-student-link").addEventListener("click", (e) => {
        e.preventDefault();
        this.showStudentPortal();
      });

      window.addEventListener("hashchange", () => this.applyRouteFromHash());

      document.getElementById("mobile-nav-btn").addEventListener("click", () => {
        document.getElementById("admin-sidebar").classList.toggle("open");
      });

      document.getElementById("admin-login-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const alertEl = document.getElementById("admin-login-alert");
        const btn = document.getElementById("admin-login-btn");
        UIManager.hideAlert(alertEl);
        await UIManager.withButtonLoading(btn, async () => {
          try {
            await AuthManager.login(
              document.getElementById("admin-username").value.trim(),
              document.getElementById("admin-password").value
            );
            this.showAdminApp();
          } catch (err) {
            UIManager.showAlert(alertEl, err.message, "danger");
          }
        });
      });

      document.getElementById("admin-logout-btn").addEventListener("click", () => AuthManager.logout());

      document.querySelectorAll(".nav-item[data-tab]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.switchAdminTab(btn.getAttribute("data-tab"));
          document.getElementById("admin-sidebar").classList.remove("open");
        });
      });

      document.getElementById("close-generic-dialog-btn").addEventListener("click", () => document.getElementById("generic-dialog").close());
      document.getElementById("ok-generic-dialog-btn").addEventListener("click", () => document.getElementById("generic-dialog").close());

      if (!("closedBy" in HTMLDialogElement.prototype)) {
        const outside = (e, dialog) => {
          const r = dialog.getBoundingClientRect();
          return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
        };
        for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
          let pressedOutside = false;
          dialog.addEventListener("pointerdown", (e) => { pressedOutside = outside(e, dialog); });
          dialog.addEventListener("pointerup", (e) => { if (pressedOutside && outside(e, dialog)) dialog.close(); });
        }
      }

      document.addEventListener("invalid", (e) => {
        const el = e.target;
        if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement)) return;
        e.preventDefault();
        if (el.form && el.form.dataset.invalidToastShown === "1") return;
        if (el.form) {
          el.form.dataset.invalidToastShown = "1";
          queueMicrotask(() => { delete el.form.dataset.invalidToastShown; });
        }
        const labelText = el.closest(".form-group, .floating-field")?.querySelector("label")?.textContent?.replace(/\*/g, "").trim()
          || el.getAttribute("aria-label")
          || el.placeholder
          || "هذا الحقل";
        let msg = `يرجى إدخال ${labelText}`;
        if (el.validity.valueMissing) {
          msg = el.type === "file" ? `يرجى اختيار ${labelText}` : `يرجى إدخال ${labelText}`;
        } else if (el.validity.tooShort || el.validity.patternMismatch) {
          msg = `يرجى إدخال ${labelText} بشكل صحيح`;
        } else if (el.validationMessage) {
          msg = el.validationMessage;
        }
        UIManager.toast(msg, "warning");
        if (el.offsetParent !== null) el.focus();
      }, true);

      ExamManager.init();
      StudentManager.init();
      ResultsManager.init();
      ExamSessionManager.init();
      ExamSubmissionManager.init();
      ValidationManager.bindDigitsOnly10(document.getElementById("student-national-id"));
      ValidationManager.bindDigitsOnly10(document.getElementById("exam-student-nid"));
      this.loadInitialSettings();

      this.applyRouteFromHash();

      UIManager.refreshIcons();
    },

    syncHash() {
      let targetHash = "#student";
      if (this.mode === "admin-login") {
        targetHash = "#admin";
      } else if (this.mode === "admin") {
        targetHash = `#admin/${this.currentTab}`;
        if (this.currentTab === "results" && ResultsManager.examId) {
          targetHash += `/${ResultsManager.examId}`;
        }
      } else if (ExamSessionManager.sessionToken) {
        targetHash = "#exam";
      }
      if (location.hash !== targetHash) {
        history.replaceState(null, "", targetHash);
      }
    },

    applyRouteFromHash() {
      const raw = (location.hash || "").replace(/^#\/?/, "");
      if (raw.startsWith("admin")) {
        const parts = raw.split("/");
        const tab = this.VALID_TABS.includes(parts[1]) ? parts[1] : "exams";
        const subId = parts[2] && ValidationManager.isUuid(parts[2]) ? parts[2] : "";

        if (AuthManager.getToken()) {
          if (tab === "results" && subId) ResultsManager.examId = subId;
          this.showAdminApp(tab);
        } else {
          this.currentTab = tab;
          this.showAdminLogin();
        }
        return;
      }

      if (raw === "exam" && ExamSessionManager.restoreActiveSession()) {
        this.mode = "student";
        document.getElementById("view-student").classList.remove("hidden");
        document.getElementById("view-admin-login").classList.add("hidden");
        document.getElementById("view-admin-app").classList.add("hidden");
        return;
      }

      this.showStudentPortal();
    },

    async loadInitialSettings() {
      const cached = SupabaseClient.getCachedPublicSettings();
      if (cached) this.applySettings(cached);
      const settings = await SupabaseClient.fetchPublicSettings();
      if (settings) this.applySettings(settings);
    },

    applySettings(s) {
      if (!s) return;
      ValidationManager.settings.national_id_length = s.national_id_length || 10;
      ValidationManager.settings.national_id_digits_only = s.national_id_digits_only !== false;

      if (s.platform_title) {
        document.getElementById("st-platform-title").textContent = s.platform_title;
      }
      if (s.institute_name) {
        document.getElementById("st-institute-name").textContent = s.institute_name;
      }
    },

    showStudentPortal() {
      this.mode = "student";
      document.getElementById("view-student").classList.remove("hidden");
      document.getElementById("view-admin-login").classList.add("hidden");
      document.getElementById("view-admin-app").classList.add("hidden");
      if (!ExamSessionManager.sessionToken) {
        document.getElementById("view-student").classList.remove("exam-active");
        document.getElementById("student-login-section").classList.remove("hidden");
        document.getElementById("student-portal-footer").classList.remove("hidden");
        document.getElementById("student-exam-section").classList.add("hidden");
        document.getElementById("student-success-section").classList.add("hidden");
      }
      this.syncHash();
    },

    showAdminLogin() {
      this.mode = "admin-login";
      document.getElementById("view-student").classList.add("hidden");
      document.getElementById("view-admin-login").classList.remove("hidden");
      document.getElementById("view-admin-app").classList.add("hidden");
      this.syncHash();
    },

    showAdminApp(tab = this.currentTab || "exams") {
      this.mode = "admin";
      document.getElementById("view-student").classList.add("hidden");
      document.getElementById("view-admin-login").classList.add("hidden");
      document.getElementById("view-admin-app").classList.remove("hidden");
      this.switchAdminTab(tab);
      if (this.currentTab !== "exams") {
        ExamManager.ensureExamsLoaded();
      }
    },

    switchAdminTab(tabName) {
      this.currentTab = this.VALID_TABS.includes(tabName) ? tabName : "exams";
      document.querySelectorAll(".admin-tab").forEach((el) => el.classList.add("hidden"));
      const activeTabEl = document.getElementById(`tab-${this.currentTab}`);
      activeTabEl?.classList.remove("hidden");
      document.querySelectorAll(".nav-item[data-tab]").forEach((btn) => {
        btn.classList.toggle("active", btn.getAttribute("data-tab") === this.currentTab);
      });

      this.syncHash();
      if (this.currentTab === "exams") ExamManager.loadList();
      if (this.currentTab === "results") ResultsManager.load();
      UIManager.refreshIcons(activeTabEl || document);
    }
  };

  window.__onLucideReady = () => UIManager.refreshIcons();
  document.addEventListener("DOMContentLoaded", () => AppRouter.init());
})();
