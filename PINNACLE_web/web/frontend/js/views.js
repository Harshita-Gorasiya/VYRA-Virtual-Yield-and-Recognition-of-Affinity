/* Pure view functions: data in -> HTML string out. (They are unit-tested in Node.) Every dynamic string is escaped. */
(function (root) {
  "use strict";
  var C = (typeof require !== "undefined" && typeof module !== "undefined") ? require("./charts.js") : root.PCharts;
  var esc = C.esc;

  function num(v, d) { return (typeof v === "number" && isFinite(v)) ? v.toFixed(d == null ? 3 : d) : "—"; }
  function pm(m, s, d) { return (typeof m === "number" && isFinite(m)) ? num(m, d) + (typeof s === "number" && isFinite(s) ? " ± " + num(s, d) : "") : "—"; }
  function row(m, name, rows) { return (rows || []).filter(function (r) { return r.Model === name; })[0]; }
  function table(head, rows, cls) {
    return '<div class="table-wrap"><table class="' + (cls || "") + '"><thead><tr>' + head.map(function (h) { return "<th>" + esc(h) + "</th>"; }).join("") + "</tr></thead><tbody>" +
      rows.map(function (r) { return "<tr>" + r.map(function (c) { return "<td>" + (c && c.html != null ? c.html : esc(c == null ? "—" : c)) + "</td>"; }).join("") + "</tr>"; }).join("") + "</tbody></table></div>";
  }
  function parseCI(s) { var m = /\[\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\]/.exec(String(s || "")); return m ? [parseFloat(m[1]), parseFloat(m[2])] : null; }
  function chip(ok, text) { return '<span class="chip ' + (ok ? "chip-ok" : "chip-off") + '">' + esc(text) + "</span>"; }
  function section(label, title, body, id) {
    return '<section class="section"' + (id ? ' id="' + id + '"' : "") + '><div class="label">' + esc(label) + "</div><h2>" + esc(title) + "</h2>" + body + "</section>";
  }

  /* ---------------------------------------------------------------- hero schematic (decorative, not data) */
  function heroSVG() {
    // glossy sphere gradients (highlight offset gives a 3D look)
    var cols = { c: ["#22D3EE", "#0E7490"], b: ["#5B6CFF", "#2B37B8"], v: ["#A78BFA", "#6D28D9"], p: ["#FF4FA0", "#B0186A"], g: ["#34D399", "#047857"] };
    var defs = '<radialGradient id="hx-glow"><stop offset="0" stop-color="#8B5CF6" stop-opacity="0.22"/><stop offset=".55" stop-color="#06B6D4" stop-opacity="0.08"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>' +
      '<linearGradient id="hx-ring" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#06B6D4"/><stop offset=".5" stop-color="#8B5CF6"/><stop offset="1" stop-color="#D6338A"/></linearGradient>' +
      '<linearGradient id="hx-bond" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#3B4BDB"/><stop offset="1" stop-color="#D6338A"/></linearGradient>' +
      '<filter id="hx-soft" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="3" stdDeviation="3" flood-color="#3B4BDB" flood-opacity=".25"/></filter>';
    Object.keys(cols).forEach(function (k) {
      defs += '<radialGradient id="hx-' + k + '" cx=".38" cy=".32" r=".7"><stop offset="0" stop-color="#fff"/><stop offset=".22" stop-color="' + cols[k][0] + '"/><stop offset=".75" stop-color="' + cols[k][0] + '"/><stop offset="1" stop-color="' + cols[k][1] + '"/></radialGradient>';
    });
    var keys = ["c", "b", "v", "p", "g"];
    function ringAtoms(n, r0, jitter, size, offset) {
      var s = "", pts = [], i;
      for (i = 0; i < n; i++) {
        var a = (i / n) * Math.PI * 2 + offset, r = r0 + ((i * 7) % 3 - 1) * jitter, x = 210 + Math.cos(a) * r, y = 210 + Math.sin(a) * r;
        pts.push([x, y]);
      }
      for (i = 0; i < n; i++) { // backbone bonds
        var p = pts[i], q = pts[(i + 1) % n];
        s += '<line x1="' + p[0].toFixed(1) + '" y1="' + p[1].toFixed(1) + '" x2="' + q[0].toFixed(1) + '" y2="' + q[1].toFixed(1) + '" stroke="url(#hx-ring)" stroke-width="3" stroke-opacity=".35" stroke-linecap="round"/>';
      }
      for (i = 0; i < n; i++) {
        var rr = size + (i % 3) * 1.6, k = keys[(i * 3) % keys.length];
        s += '<circle cx="' + pts[i][0].toFixed(1) + '" cy="' + pts[i][1].toFixed(1) + '" r="' + rr.toFixed(1) + '" fill="url(#hx-' + k + ')" opacity="' + (0.7 + (i % 3) * 0.1).toFixed(2) + '"/>';
      }
      return s;
    }
    var outer = '<g class="hx-spin">' + ringAtoms(22, 158, 8, 8.5, 0) + "</g>";
    var inner = '<g class="hx-spin-r">' + ringAtoms(16, 112, 6, 7, 0.3) + "</g>";
    // ligand: aromatic ring + side groups, ball-and-stick
    var L = [[-30, -14, "b"], [-8, -32, "b"], [18, -24, "c"], [28, 2, "b"], [8, 22, "b"], [-20, 16, "c"], [-54, -26, "p"], [54, -6, "v"], [76, -22, "p"], [70, 16, "p"], [10, 50, "g"]];
    var LB = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [0, 6], [3, 7], [7, 8], [7, 9], [4, 10]];
    var lig = '<g class="hx-lig"><g class="hx-float" filter="url(#hx-soft)"><g transform="translate(210 210)">';
    LB.forEach(function (b, i) { var p = L[b[0]], q = L[b[1]]; lig += '<line x1="' + p[0] + '" y1="' + p[1] + '" x2="' + q[0] + '" y2="' + q[1] + '" stroke="url(#hx-bond)" stroke-width="' + (i % 2 ? 4 : 5.5) + '" stroke-linecap="round"/>'; });
    L.forEach(function (p, i) { lig += '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="' + (i < 6 ? 9 : 8) + '" fill="url(#hx-' + p[2] + ')"/>'; });
    lig += "</g></g></g>";
    // H-bond style dashed interactions from pocket to ligand
    var hb = '<g stroke="#D6338A" stroke-width="1.5" stroke-dasharray="3 4" stroke-opacity=".55"><line x1="156" y1="184" x2="110" y2="160"><animate attributeName="stroke-dashoffset" values="0;-14" dur="1.2s" repeatCount="indefinite"/></line><line x1="286" y1="186" x2="330" y2="150"><animate attributeName="stroke-dashoffset" values="0;-14" dur="1.4s" repeatCount="indefinite"/></line><line x1="220" y1="262" x2="236" y2="318"><animate attributeName="stroke-dashoffset" values="0;-14" dur="1s" repeatCount="indefinite"/></line></g>';
    return '<svg class="hero-art" viewBox="0 0 420 420" role="img" aria-label="Schematic: ligand inside a protein binding pocket (illustration only)"><defs>' + defs + '</defs>' +
      '<circle class="hx-pulse" cx="210" cy="210" r="205" fill="url(#hx-glow)"/>' +
      '<circle cx="210" cy="210" r="186" fill="none" stroke="url(#hx-ring)" stroke-opacity=".35" stroke-width="1.2" stroke-dasharray="2 7" class="hx-spin-r"/>' +
      '<circle cx="210" cy="210" r="80" fill="none" stroke="url(#hx-ring)" stroke-opacity=".25" stroke-width="1" stroke-dasharray="4 6" class="hx-spin"/>' +
      outer + inner + hb + lig + "</svg>";
  }

  /* ---------------------------------------------------------------- landing */
  function viewLanding(ctx) {
    ctx = ctx || {}; var models = ctx.models || [], s = (ctx.metrics && ctx.metrics.sections) || {};
    var st = s.structure_10seed || [], gnn = row(0, "Full GNN", st), rf = row(0, "Ligand-only RF", st);
    var glance = "";
    if (gnn && rf) {
      glance = '<div class="grid g3">' +
        '<div class="stat"><div class="stat-n">' + pm(gnn.RMSE_mean, gnn.RMSE_sd, 2) + '</div><div class="stat-l">Full GNN test RMSE (10 seeds)</div></div>' +
        '<div class="stat"><div class="stat-n">' + pm(rf.RMSE_mean, rf.RMSE_sd, 2) + '</div><div class="stat-l">Ligand-only RF test RMSE (same cohort)</div></div>' +
        '<div class="stat"><div class="stat-n">' + num(gnn.Pearson_R_mean, 2) + " vs " + num(rf.Pearson_R_mean, 2) + '</div><div class="stat-l">Pearson R: GNN vs ligand-only RF</div></div></div>' +
        '<p class="muted small">Read from the result files of the 3D study (732 test complexes, 10 training seeds). Lower RMSE is better. These are research benchmark numbers, not evidence of real-world drug-discovery utility.</p>';
    } else glance = '<p class="muted">Result files not found on this server.</p>';
    var chips = models.length ? models.map(function (m) { return chip(m.available, m.name + (m.available ? " — available" : " — coming soon")); }).join(" ") : '<span class="muted">Checking model status…</span>';
    var nAvail = models.filter(function (m) { return m.available; }).length;
    return '<section class="glass-hero" id="glass-hero">' +
      '<div class="gh-fallback" aria-hidden="true"><span>Predict</span><span>Binding</span><span>Affinity</span></div>' +
      '<div class="gh-ui"><h1 class="sr-only">VYRA — predict protein–ligand binding affinity</h1>' +
      '<div class="gh-arrows"><button class="gh-arrow" id="gh-prev" type="button" aria-label="Rotate molecule left"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5M11 6l-6 6 6 6"/></svg></button>' +
      '<button class="gh-arrow" id="gh-next" type="button" aria-label="Rotate molecule right"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button></div>' +
      '<p class="gh-tagline">Measuring the<br>strength of <strong>binding.</strong></p>' +
      '<div class="gh-cta-row"><a class="gh-cta" href="#/predict">Start Prediction</a><span class="gh-line"></span><span class="gh-count" aria-hidden="true" title="Models available">' + (nAvail < 10 ? "0" : "") + nAvail + '</span></div>' +
      '<div class="gh-loader" id="gh-loader">Loading</div></div></section>' +
      '<section class="intro"><div class="label">Protein–ligand interaction and affinity prediction platform</div>' +
      '<p class="lead"><strong>VYRA</strong> (Virtual Yield and Recognition of Affinity) is an AI-powered research platform exploring protein–ligand binding affinity through molecular representations, machine learning, and structural bioinformatics, built in the PINNACLE research project.</p>' +
      '<div class="cta"><a class="btn btn-primary" href="#/predict">Start Prediction</a><a class="btn btn-ghost" href="#/methodology">Explore Methodology</a></div>' +
      '<div class="chips" aria-live="polite">' + chips + '</div></section>' +
      section("Context", "Why binding affinity matters",
        '<div class="grid g3"><div class="card"><h3>Finding binders</h3><p>Drug discovery needs molecules that bind a target protein effectively. Binding affinity measures how tightly a ligand binds.</p></div>' +
        '<div class="card"><h3>Experiments are costly</h3><p>Measuring affinity in the lab takes time and money, so only a small fraction of candidate molecules can be tested.</p></div>' +
        '<div class="card"><h3>Models can prioritise</h3><p>Machine learning can help prioritise candidates for follow-up. A prediction is a research aid — never a substitute for experimental validation.</p></div></div>') +
      section("Workflow", "How a prediction is made",
        '<div class="steps"><div class="step"><span>1</span><h3>Provide inputs</h3><p>A ligand (SMILES or 3D pose) and, depending on the model, a protein sequence or structure.</p></div>' +
        '<div class="step"><span>2</span><h3>Extract features</h3><p>Morgan fingerprints, amino-acid composition, or an 8 Å binding-pocket atom graph.</p></div>' +
        '<div class="step"><span>3</span><h3>Predict and interpret</h3><p>The trained model returns −log10(K) with its version, limits and warnings.</p></div></div>') +
      section("Research approach", "Does protein information add anything?",
        '<div class="grid g4"><div class="card"><h4>Ligand-only baseline</h4><p>Random Forest on ligand fingerprints. Never sees the protein.</p></div>' +
        '<div class="card"><h4>Protein-augmented model</h4><p>Adds the protein’s global amino-acid composition (sequence-based).</p></div>' +
        '<div class="card"><h4>Permutation control</h4><p>Protein features shuffled across complexes, then retrained, to test whether correct pairing matters.</p></div>' +
        '<div class="card"><h4>Structure-aware GNN</h4><p>Graph network on the 8 Å pocket of the real 3D complex — trained on a reduced 2,500-complex cohort.</p></div></div>') +
      section("Verified results", "At a glance", glance) +
      '<div class="notice"><strong>Capabilities depend on the models deployed on this server.</strong> Only models whose trained files are present can be used; anything else is shown as “coming soon”. This is an academic prototype (ATLAS SkillTech University) and is not validated for real drug-discovery decisions.</div>';
  }

  /* ---------------------------------------------------------------- predict workspace (shell; behaviour in app.js) */
  function viewPredict(ctx) {
    var models = (ctx && ctx.models) || [];
    var firstOk = -1; models.forEach(function (m, i) { if (firstOk < 0 && m.available) firstOk = i; });
    var cards = models.map(function (m, i) {
      return '<label class="model-card' + (m.available ? "" : " disabled") + '"><input type="radio" name="model" value="' + esc(m.id) + '"' + (m.available ? "" : " disabled") + (i === firstOk ? " checked" : "") + '>' +
        '<div class="mc-head"><span class="mc-name">' + esc(m.name) + "</span>" + chip(m.available, m.available ? "Available" : "Coming soon") + "</div><p>" + esc(m.description) + "</p>" +
        '<p class="small muted">Requires: ' + esc((m.required_inputs || []).join(", ").replace(/_/g, " ")) + "</p>" +
        (m.available ? "" : '<p class="small warn">' + esc(m.unavailable_reason || "Coming soon – model not yet available.") + "</p>") + "</label>";
    }).join("");
    return '<h1 class="page-title">Prediction workspace</h1><p class="lead narrow">Choose a model, provide the inputs it needs, and run the prediction. Inputs are validated by the server; the model output is shown exactly as returned.</p>' +
      '<div class="panel"><h2>1 · Model</h2><div class="model-grid" id="model-grid">' + (cards || '<p class="muted">Loading models…</p>') + "</div></div>" +
      '<div class="two-col"><div class="panel" id="ligand-panel"></div><div class="panel" id="protein-panel"></div></div>' +
      '<div class="panel action"><button class="btn btn-primary btn-big" id="predict-btn" type="button">PREDICT BINDING AFFINITY</button><div id="predict-status" role="status" aria-live="polite"></div></div>';
  }

  function viewLigandPanelRF() {
    return '<h2>2 · Ligand</h2><label class="field-label" for="smiles">Ligand SMILES</label><textarea id="smiles" rows="3" spellcheck="false" placeholder="e.g. CC(=O)Oc1ccccc1C(=O)O"></textarea>' +
      '<div class="row"><button class="btn btn-ghost" id="validate-smiles" type="button">Validate SMILES</button><button class="btn btn-link" id="example-smiles" type="button">Load example SMILES</button></div><div id="ligand-result" aria-live="polite"></div>';
  }
  function viewLigandPanelGNN() {
    return '<h2>2 · Ligand pose (3D)</h2><label class="field-label" for="ligand-file">Ligand file (.sdf, .mol or .mol2) — the pose inside the protein</label><input type="file" id="ligand-file" accept=".sdf,.mol,.mol2"><div id="ligand-result" aria-live="polite"></div>' +
      '<p class="small muted">The ligand coordinates must be in the same frame as the protein structure (e.g. a PDBbind <code>_ligand.sdf</code> next to its <code>_protein.pdb</code>).</p>';
  }
  function viewProteinPanel(kind) {
    if (kind === "none") return '<h2>3 · Protein</h2><div class="notice small">The selected model is <strong>ligand-only</strong>: it does not use any protein information, so the result is the same for every protein.</div>';
    if (kind === "sequence") return '<h2>3 · Protein sequence</h2><label class="field-label" for="sequence">Amino-acid sequence (plain or FASTA)</label><textarea id="sequence" rows="5" spellcheck="false" placeholder=">my_protein&#10;MKTAYIAKQRQISFVKSHFSRQLEERLGLIEVQAPILSRVGDGTQDN..."></textarea>' +
      '<div class="row"><input type="file" id="fasta-file" accept=".fasta,.fa,.faa,.txt"><button class="btn btn-ghost" id="validate-seq" type="button">Validate sequence</button></div><div id="protein-result" aria-live="polite"></div>';
    return '<h2>3 · Protein structure</h2><label class="field-label" for="protein-file">Protein structure (.pdb)</label><input type="file" id="protein-file" accept=".pdb"><div id="protein-result" aria-live="polite"></div>' +
      '<p class="small muted">PDB format only (mmCIF is not supported yet). Hydrogens and waters are ignored.</p>';
  }

  function viewLigandResult(v) {
    if (!v) return "";
    if (!v.valid) return '<div class="alert alert-error" role="alert">' + esc(v.message || "Invalid input") + "</div>";
    var d = v.descriptors || {}, props = v.descriptors ? '<div class="props">' + [["Mol. weight", d.molecular_weight], ["LogP", d.logp], ["H-bond donors", d.h_bond_donors], ["H-bond acceptors", d.h_bond_acceptors], ["Rotatable bonds", d.rotatable_bonds], ["TPSA", d.tpsa]]
      .map(function (p) { return '<div><span>' + esc(p[0]) + "</span><b>" + esc(p[1]) + "</b></div>"; }).join("") + "</div>" : "";
    var info = v.canonical_smiles ? '<p class="small"><span class="muted">Canonical SMILES:</span> <code>' + esc(v.canonical_smiles) + '</code> · <span class="muted">Formula</span> ' + esc(v.formula) + " · " + esc(v.heavy_atoms) + " heavy atoms</p>" : "";
    var struct = v.smiles ? '<p class="small"><span class="muted">Ligand read as:</span> <code>' + esc(v.smiles) + "</code> (" + esc(v.heavy_atoms) + " heavy atoms, " + esc(v.read_as) + ")</p>" : (v.read_as ? '<p class="small">' + esc(v.heavy_atoms) + " heavy atoms (" + esc(v.read_as) + ")</p>" : "");
    var warns = (v.warnings || []).map(function (w) { return '<div class="alert alert-warn">' + esc(w) + "</div>"; }).join("");
    return '<div class="alert alert-ok">Valid</div>' + info + struct + (v.svg ? '<div class="mol-svg">' + v.svg + "</div>" : "") + props + warns;
  }
  function viewProteinResult(v) {
    if (!v) return "";
    if (!v.valid) return '<div class="alert alert-error" role="alert">' + esc(v.message || "Invalid input") + "</div>";
    var warns = (v.warnings || []).map(function (w) { return '<div class="alert alert-warn">' + esc(w) + "</div>"; }).join("");
    if (v.kind === "structure") return '<div class="alert alert-ok">Valid PDB</div><p class="small">' + esc(v.heavy_atoms) + " heavy atoms · " + esc(v.residues) + " residues · chains " + esc((v.chains || []).join(", ")) + "</p>" + warns;
    return '<div class="alert alert-ok">Valid sequence</div><p class="small">' + esc(v.length) + " standard residues · " + esc(v.n_chains) + " chain(s) · ≈ " + esc(v.approx_molecular_weight_kda) + " kDa (computed from residue masses)</p>" + C.compositionSVG(v.composition) + warns;
  }

  /* ---------------------------------------------------------------- results */
  function viewResults(r) {
    if (!r) return '<h1 class="page-title">Results</h1><div class="notice">No prediction yet. Go to the <a href="#/predict">prediction workspace</a> and run one.</div>';
    var p = r.prediction || {}, m = r.model || {}, t = p.target || {}, ex = r.explanation || {}, ref = r.reference_performance, d = r.descriptors, ap = r.applicability || {};
    var head = '<h1 class="page-title">Results</h1><div class="result-hero"><div><div class="label">Predicted ' + esc(t.name || "−log10(K)") + '</div><div class="big">' + num(p.value, 2) + '</div>' +
      '<div class="muted small">≈ ' + esc(p.approx_equivalent_nM_if_dissociation_constant) + " nM if read as a dissociation constant (a unit conversion, not a category)</div></div>" +
      '<div class="result-meta"><div><span>Model</span><b>' + esc(m.name) + "</b></div><div><span>Model version</span><b>" + esc(m.version) + "</b></div><div><span>Prediction ID</span><b>" + esc(r.prediction_id) + "</b></div><div><span>Timestamp (UTC)</span><b>" + esc(r.timestamp_utc) + "</b></div><div><span>Input validation</span><b>" + esc((r.input_validation || {}).status) + "</b></div></div></div>";
    var target = '<div class="card"><h3>What this number means</h3><p>' + esc(t.definition) + " Larger values mean " + esc(t.higher_means) + ".</p><p class=\"small muted\">" + esc(t.verification) + "</p></div>";
    var refc = ref ? '<div class="card"><h3>Reference performance of this model</h3><p>Pearson R ' + num(ref.pearson_r, 2) + " · RMSE " + num(ref.rmse, 2) + " · MAE " + num(ref.mae, 2) + '</p><p class="small muted">Measured on the ' + esc(ref.evaluated_on) + ". A typical error of this size means a single prediction can be off by more than one unit.</p></div>" : "";
    var app = '<div class="card"><h3>Applicability</h3>' + (ap.max_tanimoto_to_training_ligands != null ? '<p><b>' + esc(ap.max_tanimoto_to_training_ligands) + '</b> max similarity to training ligands (' + esc(ap.level) + ")</p><p>" + esc(ap.message) + "</p>" : "<p>" + esc(ap.message || "") + "</p>") +
      (r.uncertainty ? '<p class="small muted">' + (r.uncertainty.tree_spread_sd != null ? "Tree spread ±" + esc(r.uncertainty.tree_spread_sd) + ". " : "") + esc(r.uncertainty.note) + "</p>" : "") + "</div>";
    var warn = (r.warnings || []).map(function (w) { return '<div class="alert alert-warn">' + esc(w) + "</div>"; }).join("");
    var props = d ? '<div class="card"><h3>Molecular properties</h3><div class="props">' + [["Mol. weight", d.molecular_weight], ["LogP", d.logp], ["H-bond donors", d.h_bond_donors], ["H-bond acceptors", d.h_bond_acceptors], ["Rotatable bonds", d.rotatable_bonds], ["TPSA", d.tpsa]]
      .map(function (q) { return "<div><span>" + esc(q[0]) + "</span><b>" + esc(q[1]) + "</b></div>"; }).join("") + "</div></div>" : "";
    var prot = r.protein ? '<div class="card"><h3>Protein sequence composition</h3><p class="small muted">' + esc(r.protein.length) + " residues, " + esc(r.protein.n_chains) + " chain(s)</p>" + C.compositionSVG(r.protein.composition) + "</div>" : "";
    var struct = "";
    if (r.pocket) {
      struct = '<div class="card wide"><h3>Binding pocket (8 Å) and 3D complex</h3><div class="props">' + [["Ligand heavy atoms", r.pocket.ligand_heavy_atoms], ["Pocket residues", r.pocket.pocket_residues_8A], ["Pocket atoms", r.pocket.pocket_atoms], ["Graph edges", r.pocket.graph_edges]].map(function (q) { return "<div><span>" + esc(q[0]) + "</span><b>" + esc(q[1]) + "</b></div>"; }).join("") + '</div><div id="viewer3d" class="viewer" aria-label="3D viewer"><p class="muted small">Loading 3D viewer…</p></div>';
      if (r.contacts) {
        struct += '<h4>Geometric proximity summary</h4><p class="small muted">Computed from the uploaded coordinates: distances only. These are not interaction energies and not confirmed hydrogen bonds.</p><div class="props"><div><span>Closest protein–ligand heavy-atom distance</span><b>' + esc(r.contacts.closest_heavy_atom_distance_A) + ' Å</b></div><div><span>Polar N/O···N/O pairs ≤ 3.5 Å</span><b>' + esc(r.contacts.polar_contacts_le_3_5A) + "</b></div><div><span>C···C pairs ≤ 4.0 Å</span><b>" + esc(r.contacts.carbon_carbon_contacts_le_4_0A) + "</b></div><div><span>Residues in contact</span><b>" + esc(r.contacts.residues_in_contact) + "</b></div></div>" +
          (r.contacts.top_residues && r.contacts.top_residues.length ? table(["Residue", "Contact pairs"], r.contacts.top_residues.map(function (x) { return [x.residue, x.contacts]; })) : "");
      }
      struct += "</div>";
    }
    var cmp = r.comparison ? '<div class="card"><h3>Comparison: ' + esc(r.comparison.model) + "</h3><p><b>" + num(r.comparison.value, 2) + "</b> (protein ignored)</p><p class=\"small muted\">" + esc(r.comparison.note) + "</p></div>" : "";
    var explain = '<div class="card wide"><h3>Transparent explanation</h3><div class="two-col"><div><h4>Information used</h4><ul>' + (ex.information_used || []).map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + '</ul></div><div><h4>Information NOT used</h4><ul>' + (ex.information_not_used || []).map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul></div></div><p>" + esc(ex.model_description) + '</p><p class="small muted">' + esc(ex.no_feature_importance) + "</p><h4>Known limitations</h4><ul>" + (ex.limitations || []).map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul></div>";
    var actions = '<div class="row no-print"><button class="btn btn-primary" id="export-csv" type="button">Download CSV report</button><button class="btn btn-ghost" id="print-report" type="button">Print / save as PDF</button><a class="btn btn-link" href="#/predict">New prediction</a></div>';
    return head + warn + actions + '<div class="grid g2">' + target + refc + app + cmp + props + prot + "</div>" + struct + explain;
  }

  /* ---------------------------------------------------------------- performance */
  function metricTable(rows, mcol, scol) {
    return table(["Model", "Seeds", "Pearson R", "RMSE", "Spearman", "MAE"], (rows || []).map(function (r) {
      return [r.Model, r.n_seeds, pm(r.Pearson_R_mean, r[scol.r], 3), pm(r.RMSE_mean, r[scol.rmse], 3), num(r.Spearman_R_mean, 3), num(r.MAE_mean, 3)];
    }));
  }
  function viewPerformance(metrics) {
    if (!metrics || !metrics.sections) return '<h1 class="page-title">Model performance</h1><div class="notice">Metrics are not available from the server.</div>';
    var s = metrics.sections, out = '<h1 class="page-title">Model performance</h1><p class="lead narrow">Everything on this page is read from the evaluation files produced by the project notebooks. Nothing is typed in by hand.</p>';

    var st = s.structure_10seed || [];
    if (st.length) {
      var order = ["Train-mean reference", "Ligand-only RF", "Full GNN", "Protein-shuffled GNN", "Full GNN, test-time protein features shuffled"];
      var rows = order.map(function (n) { return row(0, n, st); }).filter(Boolean);
      out += section("3D study · 10 seeds · 732 test complexes", "Structure-aware GNN vs ligand-only baseline",
        '<div class="table-wrap">' + table(["Model", "Seeds", "Pearson R", "RMSE", "Spearman", "MAE", "Ranking power"], rows.map(function (r) { return [r.Model, r.n_seeds, pm(r.Pearson_R_mean, r.Pearson_R_sd), pm(r.RMSE_mean, r.RMSE_sd), num(r.Spearman_R_mean), pm(r.MAE_mean, r.MAE_sd), num(r.Ranking_mean)]; })) + "</div>" +
        '<div class="grid g2"><div class="card"><h4>Test Pearson R (mean ± SD over seeds)</h4>' + C.hbarsSVG(rows.filter(function (r) { return r.Pearson_R_mean != null && r.Model !== "Train-mean reference"; }).map(function (r) { return { label: r.Model, value: r.Pearson_R_mean, err: r.Pearson_R_sd }; }), { label: "Pearson R by model" }) + '</div>' +
        '<div class="card"><h4>Test RMSE (mean ± SD over seeds; lower is better)</h4>' + C.hbarsSVG(rows.map(function (r) { return { label: r.Model, value: r.RMSE_mean, err: r.RMSE_sd }; }), { label: "RMSE by model" }) + "</div></div>");
    }
    var pr = s.structure_10seed_paired || [];
    if (pr.length) {
      out += section("3D study · paired seed-level differences", "Is the difference larger than training noise?",
        table(["Comparison (A minus B)", "Metric", "Mean diff", "95 % interval", "Excludes 0?", "Seeds A better"], pr.map(function (r) { return [r.Comparison, r.Metric, num(r.Mean_diff), "[" + num(r.CI95_low) + ", " + num(r.CI95_high) + "]", r.CI_excludes_0 ? "yes" : "no", r.Seeds_A_better + " / " + r.Seeds]; })) +
        '<p class="small muted">For RMSE and MAE a negative difference means A is better. These intervals reflect training randomness only (same test set); test-set sampling uncertainty is shown in the confidence-interval plot below.</p>');
    }
    var cc = s.structure_central_3seed || [];
    if (cc.length) {
      var f = cc.map(function (r) { var ci = parseCI(r["Pearson_R_CI_95%"]); return ci ? { label: r.Model, est: r.Pearson_R, lo: ci[0], hi: ci[1] } : null; }).filter(Boolean);
      out += section("3D study · primary seed 42 (3-seed run)", "Confidence intervals from protein-group bootstrap",
        '<div class="card">' + C.forestSVG(f, { label: "Pearson R with 95% CI" }) + '<p class="small muted">Whole protein groups are resampled because complexes of the same protein are not independent. Wide intervals reflect the small test set (732 complexes).</p></div>');
    }
    var sc = s.structure_training_curves || [];
    if (sc.length) {
      var names = {}; sc.forEach(function (r) { (names[r.Model] = names[r.Model] || []).push([r.Epoch, r.Val_RMSE_mean]); });
      out += section("3D study · training", "Validation curves (early stopping)", '<div class="card">' + C.linesSVG(Object.keys(names).map(function (k) { return { name: k, points: names[k].sort(function (a, b) { return a[0] - b[0]; }) }; }), { xLabel: "Epoch", yLabel: "Validation RMSE (mean over seeds)", label: "Validation RMSE by epoch" }) + '<p class="small muted">Only epochs reached by at least 3 seeds are shown. Training stops when validation RMSE stops improving.</p></div>');
    }
    var ab = s.structure_affinity_bins || [];
    if (ab.length) {
      out += section("3D study · error analysis", "Mean absolute error by affinity range",
        '<div class="card">' + C.groupedBarsSVG(ab.map(function (r) { return r.Affinity_bin + " (n=" + r.n + ")"; }), [{ name: "Full GNN", values: ab.map(function (r) { return r["MAE_Full GNN"]; }) }, { name: "Ligand-only RF", values: ab.map(function (r) { return r["MAE_Ligand-only RF"]; }) }, { name: "Protein-shuffled GNN", values: ab.map(function (r) { return r["MAE_Protein-shuffled GNN"]; }) }], { xLabel: "Experimental −log10(K) range", label: "MAE by affinity range" }) +
        '<p class="small muted">Both models regress toward the middle of the label range: errors are largest for very weak and very tight binders (3-seed run, seed 42).</p></div>');
    }

    var mo = s.metadata_official_seeds || [];
    if (mo.length) {
      var mrows = mo.filter(function (r) { return ["Train-mean reference", "Ligand-only RF", "Ligand + AAC RF", "Training-permuted AAC RF", "Protein-only RF (AAC)"].indexOf(r.Model) >= 0; });
      out += section("Metadata study · official split · 4,250 test complexes · 10 seeds", "Ligand-only vs ligand + protein composition",
        table(["Model", "Seeds", "Pearson R", "RMSE", "Spearman", "MAE"], mo.map(function (r) { return [r.Model, r.n_seeds, pm(r.Pearson_R_mean, r.Pearson_R_sd), pm(r.RMSE_mean, r.RMSE_sd), num(r.Spearman_R_mean), num(r.MAE_mean)]; })) +
        '<div class="grid g2"><div class="card"><h4>Pearson R (mean ± SD)</h4>' + C.hbarsSVG(mrows.filter(function (r) { return r.Model !== "Train-mean reference"; }).map(function (r) { return { label: r.Model, value: r.Pearson_R_mean, err: r.Pearson_R_sd }; })) + '</div><div class="card"><h4>RMSE (mean ± SD)</h4>' + C.hbarsSVG(mrows.map(function (r) { return { label: r.Model, value: r.RMSE_mean, err: r.RMSE_sd }; })) + "</div></div>");
    }
    var mg = s.metadata_group_partitions || [];
    if (mg.length) {
      out += section("Metadata study · protein-group-held-out · 5 random partitions", "Is the result consistent when whole protein groups are held out?",
        table(["Model", "Pearson R", "RMSE", "MAE"], mg.map(function (r) { return [r.Model, pm(r.Pearson_R_mean, r.Pearson_R_std), pm(r.RMSE_mean, r.RMSE_std), pm(r.MAE_mean, r.MAE_std)]; })) +
        '<p class="small muted">Mean ± SD across partitions. This split controls proteins but not ligands, and its test set differs from the official test set.</p>');
    }
    var sb = s.metadata_similarity_bins || [];
    if (sb.length) {
      out += section("Metadata study · applicability", "Performance rises with ligand similarity to the training set",
        '<div class="card">' + C.groupedBarsSVG(sb.map(function (r) { return r.Ligand_similarity_bin + " (n=" + r.n + ")"; }), [{ name: "Ligand-only", values: sb.map(function (r) { return r.R_Ligand; }) }, { name: "Ligand + AAC", values: sb.map(function (r) { return r.R_AAC; }) }, { name: "Permuted AAC", values: sb.map(function (r) { return r.R_Permuted; }) }], { xLabel: "Max Tanimoto similarity of the test ligand to any training ligand", label: "Pearson R by ligand similarity" }) + '<p class="small muted">Pearson R within each similarity bin (official split). Reliability is highest where close analogues exist in the training data.</p></div>');
    }
    var di = s.leakage_direct_identity || [];
    if (di.length) {
      out += section("Leakage audit", "How similar are test proteins to training proteins?",
        table(["Split", "Chain used", "Complexes", "≥ 50 % identity", "≥ 90 % identity", "Identical", "No hit ≥ 30 %"], di.map(function (r) { return [r.Split, r["Chain used"], r.Complexes, num(r["Identity>=50%_%"], 1) + " %", num(r["Identity>=90%_%"], 1) + " %", num(r["Identical(100%)_%"], 1) + " %", num(r["No_hit_>=30%_%"], 1) + " %"]; })) +
        '<p class="small muted">Best identity of each validation/test chain to any training chain (MMseqs2, ≥ 80 % coverage). The official split controls ligand similarity but still shares many protein families between training and test.</p>');
    }
    var se = s.metadata_sensitivity || [];
    if (se.length) {
      out += section("Sensitivity", "Do conclusions change with stricter label sets?", table(["Cohort", "Model", "Seeds", "Pearson R", "RMSE"], se.map(function (r) { return [r.Cohort, r.Model, r.n_seeds, pm(r.Pearson_R_mean, r.Pearson_R_sd), pm(r.RMSE_mean, r.RMSE_sd)]; })));
    }
    out += section("Plots from the notebooks", "Prediction and residual plots", (metrics.plots || []).map(function (p) { return '<figure class="plot"><img src="' + esc(p.url) + '" alt="' + esc(p.caption) + '" loading="lazy"><figcaption>' + esc(p.caption) + "</figcaption></figure>"; }).join("") || '<p class="muted">No plots found.</p>');
    out += section("Interpretation", "What these results do and do not establish",
      '<div class="card prose"><ul>' +
      "<li><b>Adding global amino-acid composition</b> gave a small, seed-consistent gain in correlation on the official split but no reduction in error; across protein-group-held-out partitions the gain was not consistent.</li>" +
      "<li><b>The permutation control</b> (protein features shuffled across training complexes) performed about like the ligand-only model, i.e. correct pairing mattered only slightly for this coarse descriptor.</li>" +
      "<li><b>The structure-aware GNN</b> reached about the same correlation as the ligand-only Random Forest and a consistently lower error, and did better than a protein-feature-shuffled control. The evidence that it uses protein chemistry is moderate, not strong; shuffling at test time hurt it only slightly.</li>" +
      "<li><b>Not established:</b> that protein information is irrelevant (composition is a coarse descriptor), that the GNN learned binding physics, or any real-world utility. The 3D cohort is reduced (2,500 complexes) and results are specific to it.</li></ul></div>");
    return out;
  }

  /* ---------------------------------------------------------------- methodology */
  function viewMethodology(m) {
    if (!m) return '<h1 class="page-title">Methodology</h1><div class="notice">Methodology not available.</div>';
    var stages = (m.stages || []).map(function (s) {
      return '<div class="stage ' + (s.status === "planned" ? "planned" : "") + '"><div class="stage-n">' + esc(s.n) + '</div><div><h3>' + esc(s.title) + " " + chip(s.status === "implemented", s.status) + "</h3><p>" + esc(s.text) + "</p>" +
        ((s.facts || []).length ? "<ul>" + s.facts.map(function (f) { return "<li>" + esc(f) + "</li>"; }).join("") + "</ul>" : "") + "</div></div>";
    }).join("");
    var met = '<div class="grid g2">' + (m.metrics || []).map(function (x) { return '<div class="card"><h4>' + esc(x.name) + "</h4><p>" + esc(x.text) + "</p></div>"; }).join("") + "</div>";
    return '<h1 class="page-title">Methodology</h1><p class="lead narrow">The research pipeline, with implemented stages clearly separated from planned ones.</p><div class="pipeline">' + stages + "</div>" + section("Evaluation", "Metrics used", met);
  }

  /* ---------------------------------------------------------------- about */
  function viewAbout() {
    return '<h1 class="page-title">About the research</h1>' +
      section("Motivation", "Why this project", '<p class="prose">Computational affinity prediction can reduce experimental cost, but a high benchmark correlation does not show that a model learned protein–ligand binding: it may reflect ligand chemistry, protein identity, or train/test similarity. VYRA therefore compares models with controls under a documented, leakage-audited split.</p>') +
      section("Research question", "Does protein information improve binding-affinity prediction beyond a ligand-only model?", '<p class="prose">We test this with a ligand-only baseline, a protein-composition model, a protein-feature permutation control, and a structure-aware graph neural network on 8 Å binding pockets.</p>') +
      section("Contribution", "What the project contributes", '<ul class="prose"><li>A reproducible, stage-checked pipeline with documented filtering and a data card.</li><li>Direct audits of ligand and protein similarity between training and test.</li><li>Multi-seed evaluation with protein-group bootstrap and paired comparisons.</li><li>An honest negative/ambiguous result reported as such.</li></ul>') +
      section("Limitations", "Current limitations", '<ul class="prose"><li>Mixed target (Kd, Ki, IC50-derived) and a reduced 3D cohort (2,500 complexes).</li><li>Small ready-made GNN; GNN training is not exactly reproducible across runs.</li><li>No experimental validation; not for drug-discovery decisions.</li></ul>') +
      section("Future work", "Next steps", '<ul class="prose"><li>Larger structure cohort and additional architectures.</li><li>Calibrated uncertainty and applicability-domain estimation.</li><li>mmCIF input and interaction analysis with dedicated tools.</li></ul>') +
      section("Team", "Project team", '<div class="grid g3"><div class="card"><h4>Harshita Gorasiya</h4></div><div class="card"><h4>Janisha Sonigara</h4></div><div class="card"><h4>Manushree Padature</h4></div></div><p class="muted">ATLAS SkillTech University, Mumbai · B.Tech Computer Science (AI &amp; ML)</p><p class="muted">Faculty guide: [to be added] · Contact: [to be added] · Repository: [to be added]</p>') +
      '<div class="notice small">Data: PDBbind v2020 (downloaded 21 Nov 2026 under the PDBbind registration terms) and LP-PDBBind-derived metadata. PDBbind files are not distributed with this website.</div>';
  }

  var api = { esc: esc, num: num, pm: pm, parseCI: parseCI, heroSVG: heroSVG, viewLanding: viewLanding, viewPredict: viewPredict, viewLigandPanelRF: viewLigandPanelRF, viewLigandPanelGNN: viewLigandPanelGNN,
              viewProteinPanel: viewProteinPanel, viewLigandResult: viewLigandResult, viewProteinResult: viewProteinResult, viewResults: viewResults, viewPerformance: viewPerformance,
              viewMethodology: viewMethodology, viewAbout: viewAbout };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.PViews = api;
})(typeof window !== "undefined" ? window : globalThis);
