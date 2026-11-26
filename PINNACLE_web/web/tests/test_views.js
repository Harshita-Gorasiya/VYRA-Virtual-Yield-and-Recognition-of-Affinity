// Front-end rendering tests (run with:  node tests/test_views.js). They feed REAL metric files from artifacts/metrics into the view functions.
const fs = require("fs"), path = require("path"), assert = require("assert");
const V = require("../frontend/js/views.js"), C = require("../frontend/js/charts.js");
const root = path.join(__dirname, "..");
function csv(file) {
  const t = fs.readFileSync(path.join(root, "artifacts/metrics", file), "utf8").trim().split(/\r?\n/);
  const split = (l) => { const out = []; let cur = "", q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === "," && !q) { out.push(cur); cur = ""; } else cur += ch; } out.push(cur); return out; };
  const head = split(t[0]);
  return t.slice(1).map((l) => { const v = split(l), o = {}; head.forEach((h, i) => { const n = Number(v[i]); o[h] = v[i] !== "" && v[i] !== undefined && !isNaN(n) && /^-?[\d.eE+-]+$/.test(v[i]) ? n : (v[i] === "" ? null : v[i]); }); return o; });
}
const S = {
  structure_10seed: csv("PINNACLE_gnn10_FINAL_seed_summary.csv"), structure_10seed_paired: csv("PINNACLE_gnn10_paired_seed_differences.csv"),
  structure_central_3seed: csv("PINNACLE_FINAL_three_model_central_table.csv"), structure_affinity_bins: csv("PINNACLE_gnn_error_by_affinity_bin.csv"),
  metadata_official_seeds: csv("PINNACLE_official_test_seed_summary.csv"), metadata_group_partitions: csv("PINNACLE_group_repeated_partitions_summary.csv"),
  metadata_similarity_bins: csv("PINNACLE_official_performance_by_ligand_similarity.csv"), leakage_direct_identity: csv("PINNACLE_official_direct_chain_identity.csv"),
  metadata_sensitivity: csv("PINNACLE_sensitivity_test_summary.csv"),
};
const h = csv("PINNACLE_gnn10_training_history.csv"); const agg = {};
h.forEach((r) => { const k = r.Model + "|" + r.Epoch; (agg[k] = agg[k] || { Model: r.Model, Epoch: r.Epoch, v: [], s: new Set() }); agg[k].v.push(r.Val_RMSE); agg[k].s.add(r.Seed); });
S.structure_training_curves = Object.values(agg).filter((a) => a.s.size >= 3).map((a) => ({ Model: a.Model, Epoch: a.Epoch, Val_RMSE_mean: a.v.reduce((x, y) => x + y, 0) / a.v.length, n_seeds: a.s.size }));
const metrics = { sections: S, plots: [{ file: "x.png", caption: "<b>cap</b>", url: "/artifacts/plots/x.png" }], missing_files: [] };
const models = [{ id: "ligand_rf", name: "Ligand-only Random Forest", available: true, description: "d", required_inputs: ["smiles"] },
                { id: "ligand_aac_rf", name: "Ligand + AAC", available: false, unavailable_reason: "Coming soon - model not yet available (artifact not deployed).", description: "d", required_inputs: ["smiles", "protein_sequence"] }];
let n = 0; const ok = (name, fn) => { fn(); n++; console.log("ok -", name); };

ok("landing renders with real numbers and model chips", () => {
  const html = V.viewLanding({ models, metrics }); assert(html.includes("VYRA")); assert(html.includes("PINNACLE")); assert(html.includes("Start Prediction")); assert(html.includes("coming soon")); assert(/Full GNN test RMSE/.test(html));
  const gnn = S.structure_10seed.find((r) => r.Model === "Full GNN"); assert(html.includes(gnn.RMSE_mean.toFixed(2)));
});
ok("landing works without data", () => assert(V.viewLanding({}).includes("Result files not found")));
ok("predict shell disables unavailable models", () => { const h = V.viewPredict({ models }); assert(h.includes("disabled")); assert(h.includes("Coming soon")); });
ok("first AVAILABLE model is preselected", () => { const h = V.viewPredict({ models: [{ id: "a", name: "A", available: false, description: "d", required_inputs: [] }, { id: "b", name: "B", available: true, description: "d", required_inputs: [] }] }); assert(/value="b" checked/.test(h)); assert(!/value="a"[^>]*checked/.test(h)); });
ok("input panels", () => { assert(V.viewProteinPanel("none").includes("ligand-only")); assert(V.viewProteinPanel("sequence").includes("sequence")); assert(V.viewProteinPanel("structure").includes(".pdb")); assert(V.viewLigandPanelGNN().includes("ligand-file")); });
ok("ligand result: valid, invalid and XSS-safe", () => {
  assert(V.viewLigandResult({ valid: false, message: "<img src=x onerror=alert(1)>" }).includes("&lt;img"));
  const html = V.viewLigandResult({ valid: true, canonical_smiles: "CCO", formula: "C2H6O", heavy_atoms: 3, descriptors: { molecular_weight: 46, logp: -0.1, h_bond_donors: 1, h_bond_acceptors: 1, rotatable_bonds: 0, tpsa: 20 }, warnings: ["w"], svg: "<svg></svg>" });
  assert(html.includes("CCO")); assert(html.includes("Mol. weight"));
});
ok("results: no prediction", () => assert(V.viewResults(null).includes("No prediction yet")));
const result = { prediction_id: "abc123", timestamp_utc: "2026-11-23T10:00:00+00:00", model: { name: "Ligand-only Random Forest", version: "rf-v1" },
  prediction: { value: 6.789, target: { name: "-log10(K)", definition: "def", higher_means: "tighter measured binding", verification: "ver" }, approx_equivalent_nM_if_dissociation_constant: 162.1 },
  input_validation: { status: "valid" }, descriptors: { molecular_weight: 180, logp: 1.2, h_bond_donors: 1, h_bond_acceptors: 3, rotatable_bonds: 3, tpsa: 63 },
  applicability: { max_tanimoto_to_training_ligands: 0.45, level: "low", message: "msg" }, uncertainty: { tree_spread_sd: 0.9, note: "n" }, warnings: ["<script>x</script>"],
  explanation: { information_used: ["a"], information_not_used: ["b"], model_description: "md", limitations: ["l1"], no_feature_importance: "nf" }, reference_performance: { pearson_r: 0.5, rmse: 1.55, mae: 1.26, evaluated_on: "official test" } };
ok("results render value, version and escaped warnings", () => { const h = V.viewResults(result); assert(h.includes("6.79")); assert(h.includes("rf-v1")); assert(h.includes("&lt;script&gt;")); assert(!h.includes("<script>x")); assert(h.includes("Information NOT used")); assert(h.includes("Download CSV report")); });
ok("results with structure + contacts + protein", () => {
  const r2 = Object.assign({}, result, { pocket: { ligand_heavy_atoms: 20, pocket_residues_8A: 50, pocket_atoms: 400, graph_edges: 9000 }, contacts: { closest_heavy_atom_distance_A: 2.8, polar_contacts_le_3_5A: 4, carbon_carbon_contacts_le_4_0A: 30, residues_in_contact: 9, top_residues: [{ residue: "ALA 12 A", contacts: 5 }] },
    protein: { length: 100, n_chains: 1, composition: { A: 0.1, C: 0.05 } }, comparison: { model: "Ligand-only RF", value: 6.5, note: "n" } });
  const h = V.viewResults(r2); assert(h.includes("viewer3d")); assert(h.includes("Geometric proximity")); assert(h.includes("not confirmed hydrogen bonds")); assert(h.includes("<svg"));
});
ok("performance page renders every section from real files", () => {
  const h = V.viewPerformance(metrics);
  ["Structure-aware GNN vs ligand-only baseline", "Is the difference larger than training noise?", "Confidence intervals from protein-group bootstrap", "Validation curves", "Mean absolute error by affinity range",
   "Ligand-only vs ligand + protein composition", "Is the result consistent", "Performance rises with ligand similarity", "How similar are test proteins", "Do conclusions change", "What these results do and do not establish"]
    .forEach((t) => assert(h.includes(t), "missing section: " + t));
  assert(h.includes("<svg")); assert(!h.includes("NaN")); assert(!h.includes("undefined"));
});
ok("performance page with no metrics", () => assert(V.viewPerformance(null).includes("not available")));
ok("methodology + about", () => {
  const m = { stages: [{ n: 1, title: "Dataset", status: "implemented", text: "t", facts: ["f"] }, { n: 8, title: "Planned", status: "planned", text: "t", facts: [] }], metrics: [{ name: "RMSE", text: "x" }] };
  assert(V.viewMethodology(m).includes("planned")); const a = V.viewAbout(); assert(a.includes("Harshita Gorasiya")); assert(a.includes("[to be added]"));
});
ok("charts handle empty / non-finite data", () => { assert(C.hbarsSVG([]).includes("No data")); assert(C.groupedBarsSVG([], []).includes("No data")); assert(C.forestSVG([{ label: "a", est: NaN, lo: 0, hi: 1 }]).includes("No data")); assert(C.linesSVG([]).includes("No data")); assert(C.hbarsSVG([{ label: "<x>", value: 1, err: 0.1 }]).includes("&lt;x&gt;")); });
ok("parseCI", () => { assert.deepStrictEqual(V.parseCI("[0.338, 0.572]"), [0.338, 0.572]); assert.strictEqual(V.parseCI("n/a"), null); });
console.log("\n" + n + " front-end rendering tests passed");
