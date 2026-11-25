/* PINNACLE front-end: router, API calls and page behaviour. All predictions come from the backend; nothing is simulated here. */
(function () {
  "use strict";
  var V = window.PViews, esc = V.esc;
  var S = { models: [], target: null, metrics: null, methodology: null, last: null, selected: null, files: {}, validated: {} };
  var main = document.getElementById("app");

  /* ---------------------------------------------------------------- API */
  function apiError(res, body) {
    var msg = (body && body.error && body.error.message) || ("Request failed (HTTP " + res.status + ")");
    var e = new Error(msg); e.status = res.status; return e;
  }
  function api(method, url, body) {
    var opts = { method: method, headers: {} };
    if (body instanceof FormData) opts.body = body;
    else if (body) { opts.headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(body); }
    return fetch(url, opts).then(function (res) {
      return res.json().catch(function () { return null; }).then(function (data) { if (!res.ok) throw apiError(res, data); return data; });
    }, function () { throw new Error("Cannot reach the PINNACLE server. Is it running?"); });
  }
  function loadModels() { return api("GET", "/api/models").then(function (d) { S.models = d.models; S.target = d.target; return d; }); }
  function loadMetrics() { return S.metrics ? Promise.resolve(S.metrics) : api("GET", "/api/metrics").then(function (d) { S.metrics = d; return d; }); }
  function loadMethodology() { return S.methodology ? Promise.resolve(S.methodology) : api("GET", "/api/methodology").then(function (d) { S.methodology = d; return d; }); }

  /* ---------------------------------------------------------------- helpers */
  function $(id) { return document.getElementById(id); }
  function show(el, html) { if (el) el.innerHTML = html; }
  function readText(file) { return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(r.result); }; r.onerror = rej; r.readAsText(file); }); }
  function modelById(id) { return S.models.filter(function (m) { return m.id === id; })[0]; }
  function setStatus(html, kind) { var el = $("predict-status"); if (el) el.innerHTML = html ? '<div class="alert alert-' + (kind || "info") + '" role="' + (kind === "error" ? "alert" : "status") + '">' + html + "</div>" : ""; }
  function saveLast() { try { sessionStorage.setItem("pinnacle_last", JSON.stringify(S.last)); } catch (e) { /* ignore */ } }
  try { var saved = sessionStorage.getItem("pinnacle_last"); if (saved) S.last = JSON.parse(saved); } catch (e) { S.last = null; }

  /* ---------------------------------------------------------------- pages */
  var pages = {
    "": function () {
      main.innerHTML = '<p class="muted">Loading…</p>';
      Promise.all([loadModels().catch(function () { return null; }), loadMetrics().catch(function () { return null; })]).then(function () {
        if (currentKey() !== "") return; // user navigated away while loading
        main.innerHTML = V.viewLanding({ models: S.models, metrics: S.metrics }); mountGlassHero();
      });
    },
    predict: function () {
      loadModels().then(function () { main.innerHTML = V.viewPredict({ models: S.models }); initPredict(); },
        function (e) { main.innerHTML = '<h1 class="page-title">Prediction workspace</h1><div class="alert alert-error">' + esc(e.message) + "</div>"; });
    },
    results: function () { main.innerHTML = V.viewResults(S.last); bindResults(); },
    performance: function () {
      main.innerHTML = '<p class="muted">Loading metrics…</p>';
      loadMetrics().then(function (m) { main.innerHTML = V.viewPerformance(m); }, function (e) { main.innerHTML = '<div class="alert alert-error">' + esc(e.message) + "</div>"; });
    },
    methodology: function () {
      main.innerHTML = '<p class="muted">Loading…</p>';
      loadMethodology().then(function (m) { main.innerHTML = V.viewMethodology(m); }, function (e) { main.innerHTML = '<div class="alert alert-error">' + esc(e.message) + "</div>"; });
    },
    about: function () { main.innerHTML = V.viewAbout(); }
  };

  /* glass-cube hero (js/glasshero.js is an ES module and may load after the first render) */
  function mountGlassHero() {
    var el = $("glass-hero"); if (!el) return;
    if (window.PGlassHero) window.PGlassHero.mount(el);
    else window.addEventListener("pglasshero:ready", function () { var h = $("glass-hero"); if (h) window.PGlassHero.mount(h); }, { once: true });
  }
  function currentKey() { var k = (location.hash || "#/").replace(/^#\/?/, "").split("?")[0]; return k in pages ? k : ""; }

  function route() {
    var key = currentKey();
    if (window.PGlassHero) window.PGlassHero.unmount();
    document.body.classList.toggle("is-home", key === "");
    document.querySelectorAll("[data-nav]").forEach(function (a) { a.classList.toggle("active", a.getAttribute("data-nav") === key); a.setAttribute("aria-current", a.getAttribute("data-nav") === key ? "page" : "false"); });
    document.getElementById("nav").classList.remove("open");
    pages[key]();
    window.scrollTo(0, 0);
  }

  /* ---------------------------------------------------------------- prediction workspace */
  function selectedModel() { var r = document.querySelector('input[name="model"]:checked'); return r ? r.value : null; }

  function renderInputPanels() {
    var id = selectedModel(); S.selected = id; var lp = $("ligand-panel"), pp = $("protein-panel");
    if (!id) { show(lp, "<h2>2 · Ligand</h2><p class=\"muted\">No model is available on this server.</p>"); show(pp, ""); return; }
    S.validated = {};
    if (id === "structure_gnn") { show(lp, V.viewLigandPanelGNN()); show(pp, V.viewProteinPanel("structure")); }
    else { show(lp, V.viewLigandPanelRF()); show(pp, V.viewProteinPanel(id === "ligand_aac_rf" ? "sequence" : "none")); }
    bindInputs(id);
  }

  function bindInputs(id) {
    var smiles = $("smiles"), vb = $("validate-smiles"), ex = $("example-smiles");
    function validateSmiles() {
      var v = smiles.value.trim(); if (!v) { show($("ligand-result"), '<div class="alert alert-error">Please enter a SMILES string.</div>'); return; }
      show($("ligand-result"), '<p class="muted small">Validating…</p>');
      api("POST", "/api/validate/ligand", { smiles: v }).then(function (r) { S.validated.ligand = r; show($("ligand-result"), V.viewLigandResult(r)); },
        function (e) { show($("ligand-result"), '<div class="alert alert-error">' + esc(e.message) + "</div>"); });
    }
    if (vb) vb.addEventListener("click", validateSmiles);
    if (ex) ex.addEventListener("click", function () { smiles.value = "CC(=O)Oc1ccccc1C(=O)O"; validateSmiles(); });

    var seq = $("sequence"), ff = $("fasta-file"), vs = $("validate-seq");
    function validateSeq() {
      var v = seq.value.trim(); if (!v) { show($("protein-result"), '<div class="alert alert-error">Please enter or upload a protein sequence.</div>'); return; }
      show($("protein-result"), '<p class="muted small">Validating…</p>');
      api("POST", "/api/validate/protein", { sequence: v }).then(function (r) { S.validated.protein = r; show($("protein-result"), V.viewProteinResult(r)); },
        function (e) { show($("protein-result"), '<div class="alert alert-error">' + esc(e.message) + "</div>"); });
    }
    if (vs) vs.addEventListener("click", validateSeq);
    if (ff) ff.addEventListener("change", function () { if (ff.files[0]) readText(ff.files[0]).then(function (t) { seq.value = t; validateSeq(); }); });

    var pf = $("protein-file"), lf = $("ligand-file");
    if (pf) pf.addEventListener("change", function () {
      var f = pf.files[0]; if (!f) return; S.files.protein = f; S.files.proteinName = f.name; S.files.proteinText = null;
      var fd = new FormData(); fd.append("file", f); show($("protein-result"), '<p class="muted small">Validating…</p>');
      api("POST", "/api/validate/protein", fd).then(function (r) { S.validated.protein = r; show($("protein-result"), V.viewProteinResult(r)); if (r.valid) readText(f).then(function (t) { S.files.proteinText = t; }); },
        function (e) { show($("protein-result"), '<div class="alert alert-error">' + esc(e.message) + "</div>"); });
    });
    if (lf) lf.addEventListener("change", function () {
      var f = lf.files[0]; if (!f) return; S.files.ligand = f; S.files.ligandName = f.name; S.files.ligandText = null;
      var fd = new FormData(); fd.append("file", f); show($("ligand-result"), '<p class="muted small">Validating…</p>');
      api("POST", "/api/validate/ligand-structure", fd).then(function (r) { S.validated.ligand = r; show($("ligand-result"), V.viewLigandResult(r)); if (r.valid) readText(f).then(function (t) { S.files.ligandText = t; }); },
        function (e) { show($("ligand-result"), '<div class="alert alert-error">' + esc(e.message) + "</div>"); });
    });
  }

  function initPredict() {
    var grid = $("model-grid"); if (!grid) return;
    grid.addEventListener("change", renderInputPanels); renderInputPanels();
    $("predict-btn").addEventListener("click", runPrediction);
  }

  function runPrediction() {
    var id = selectedModel(), btn = $("predict-btn");
    if (!id) { setStatus("No available model is selected.", "error"); return; }
    var fd = new FormData(); fd.append("model_id", id);
    if (id === "structure_gnn") {
      if (!S.files.protein || !S.files.ligand) { setStatus("Please upload BOTH a protein structure (.pdb) and a ligand pose (.sdf / .mol2).", "error"); return; }
      fd.append("protein_file", S.files.protein); fd.append("ligand_file", S.files.ligand);
    } else {
      var smiles = ($("smiles") || {}).value || ""; if (!smiles.trim()) { setStatus("Please enter a ligand SMILES.", "error"); return; }
      fd.append("smiles", smiles.trim());
      if (id === "ligand_aac_rf") { var seq = ($("sequence") || {}).value || ""; if (!seq.trim()) { setStatus("This model requires a protein sequence.", "error"); return; } fd.append("sequence", seq); }
    }
    btn.disabled = true; setStatus('<span class="spinner"></span> Running the model on the server…', "info");
    api("POST", "/api/predict", fd).then(function (r) {
      S.last = r; saveLast(); btn.disabled = false; setStatus("");
      S.lastFiles = id === "structure_gnn" ? { proteinText: S.files.proteinText, ligandText: S.files.ligandText, ligandName: S.files.ligandName } : null;
      location.hash = "#/results";
    }, function (e) { btn.disabled = false; setStatus(esc(e.message), "error"); });
  }

  /* ---------------------------------------------------------------- results behaviour */
  function csvEscape(v) { v = String(v == null ? "" : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function exportCsv() {
    var r = S.last; if (!r) return;
    var rows = [["field", "value"], ["prediction_id", r.prediction_id], ["timestamp_utc", r.timestamp_utc], ["model", r.model.name], ["model_version", r.model.version],
      ["predicted_value_-log10K", r.prediction.value], ["target_definition", r.prediction.target.definition], ["ligand_smiles", (r.input_validation || {}).ligand_smiles || ""]];
    if (r.applicability && r.applicability.max_tanimoto_to_training_ligands != null) rows.push(["max_tanimoto_to_training_ligands", r.applicability.max_tanimoto_to_training_ligands]);
    if (r.uncertainty && r.uncertainty.tree_spread_sd != null) rows.push(["tree_spread_sd", r.uncertainty.tree_spread_sd]);
    if (r.descriptors) Object.keys(r.descriptors).forEach(function (k) { rows.push(["descriptor_" + k, r.descriptors[k]]); });
    if (r.pocket) Object.keys(r.pocket).forEach(function (k) { rows.push(["pocket_" + k, r.pocket[k]]); });
    (r.warnings || []).forEach(function (w, i) { rows.push(["warning_" + (i + 1), w]); });
    rows.push(["disclaimer", "Research prototype; not experimental evidence."]);
    var blob = new Blob([rows.map(function (x) { return x.map(csvEscape).join(","); }).join("\n")], { type: "text/csv" });
    var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "pinnacle_prediction_" + r.prediction_id + ".csv"; document.body.appendChild(a); a.click(); a.remove();
  }
  function loadScript(src) {
    return new Promise(function (res, rej) { if (window.$3Dmol) return res(); var s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
  }
  function bindResults() {
    var r = S.last; if (!r) return;
    var b = $("export-csv"), p = $("print-report");
    if (b) b.addEventListener("click", exportCsv); if (p) p.addEventListener("click", function () { window.print(); });
    var el = $("viewer3d"), f = S.lastFiles;
    if (el && f && f.proteinText && f.ligandText) {
      loadScript("https://3Dmol.org/build/3Dmol-min.js").then(function () {
        try {
          el.innerHTML = ""; var v = window.$3Dmol.createViewer(el, { backgroundColor: "#0a0a0a" });
          v.addModel(f.proteinText, "pdb"); v.addModel(f.ligandText, /\.mol2$/i.test(f.ligandName || "") ? "mol2" : "sdf");
          v.setStyle({ model: 0 }, { cartoon: { color: "spectrum", opacity: 0.7 } });
          v.addStyle({ model: 0, within: { distance: 8, sel: { model: 1 } } }, { stick: { radius: 0.12, color: "#8B5CF6" } });
          v.setStyle({ model: 1 }, { stick: { colorscheme: "magentaCarbon", radius: 0.22 } });
          v.zoomTo({ model: 1 }); v.render();
        } catch (e) { el.innerHTML = '<p class="muted small">The 3D viewer could not render this structure.</p>'; }
      }, function () { el.innerHTML = '<p class="muted small">The 3D viewer needs an internet connection to load its library. The numerical results above are unaffected.</p>'; });
    } else if (el) {
      el.innerHTML = '<p class="muted small">The structure files are only kept in the browser during the session that ran the prediction, so the 3D view is not available for a reloaded page.</p>';
    }
  }

  /* ---------------------------------------------------------------- start */
  document.getElementById("nav-toggle").addEventListener("click", function () { document.getElementById("nav").classList.toggle("open"); });
  window.addEventListener("hashchange", route);
  api("GET", "/api/health").then(function (h) {
    var el = document.getElementById("server-status"); if (el) el.textContent = "server online · " + h.inference_modes.length + " model(s) available";
  }, function () { var el = document.getElementById("server-status"); if (el) { el.textContent = "server offline"; el.classList.add("off"); } });
  route();
})();
