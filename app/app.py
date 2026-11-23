"""
PINNACLE - protein-ligand binding-affinity prediction (research prototype)
Run:  streamlit run app/app.py
All predictions come from the real trained models in app/models/ - nothing is hard-coded.
"""
import sys, tempfile
from pathlib import Path

import numpy as np
import pandas as pd
import streamlit as st

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
import pinnacle_core as core                       # noqa: E402

st.set_page_config(page_title="PINNACLE - binding-affinity prediction", layout="wide")


@st.cache_resource(show_spinner="Loading ligand-only model ...")
def get_ligand_model():
    return core.load_ligand_model()


@st.cache_resource(show_spinner="Loading GNN ...")
def get_gnn():
    return core.load_gnn()


def fmt_affinity(value):
    """value = -log10(constant in molar). Show the corresponding concentration."""
    nm = 10 ** (9 - value)
    if nm < 1:
        return f"{nm * 1000:.3g} pM"
    if nm < 1000:
        return f"{nm:.3g} nM"
    if nm < 1e6:
        return f"{nm / 1000:.3g} µM"
    return f"{nm / 1e6:.3g} mM"


def similarity_message(sim):
    if sim >= 0.7:
        return "success", "Close analogues of this ligand exist in the training data - predictions are most reliable here (still uncertain)."
    if sim >= 0.5:
        return "info", "Moderately similar ligands exist in the training data."
    if sim >= 0.3:
        return "warning", "Few similar ligands in the training data - treat the prediction with caution."
    return "error", "This ligand is dissimilar to everything in the training data - the prediction is an extrapolation and likely unreliable."


def show_csv(relpath, columns=None, rename=None, decimals=3):
    path = ROOT / relpath
    if not path.exists():
        st.info(f"Result file not found: {relpath}")
        return
    df = pd.read_csv(path)
    if columns:
        df = df[[c for c in columns if c in df.columns]]
    if rename:
        df = df.rename(columns=rename)
    st.dataframe(df.round(decimals), use_container_width=True, hide_index=True)


# ----------------------------------------------------------------------------- sidebar
st.sidebar.title("PINNACLE")
st.sidebar.caption("Protein-ligand binding-affinity regression - ATLAS SkillTech University\n\nHarshita Gorasiya · Janisha Sonigara · Manushree Padature")
st.sidebar.warning("Research prototype. Not for real drug-discovery decisions.")

ligand_ok = core.RF_PATH.exists() and core.FPS_PATH.exists()
gnn_ok = core.GNN_PATH.exists()
st.sidebar.markdown("**Model files**")
st.sidebar.write(("✅" if ligand_ok else "❌") + " ligand-only Random Forest")
st.sidebar.write(("✅" if gnn_ok else "❌") + " structure-aware GNN (seed 42)")

if not ligand_ok:
    st.sidebar.info("The ligand-only model has not been created yet. Upload the original PDBBind_real_metadata_dataset.csv to train it (about 1-2 minutes, same settings as the notebook).")
    up = st.sidebar.file_uploader("PDBBind_real_metadata_dataset.csv", type=["csv"], key="csv_for_rf")
    if up is not None and st.sidebar.button("Train ligand-only model now"):
        with st.spinner("Training the Random Forest ..."):
            with tempfile.TemporaryDirectory() as tmp:
                p = Path(tmp) / "data.csv"
                p.write_bytes(up.getvalue())
                core.train_ligand_rf(p, log=lambda m: None)
        st.cache_resource.clear()
        st.rerun()

st.title("PINNACLE - protein-ligand binding-affinity prediction")
st.write("Predicts the **negative log of a binding constant** (higher = tighter binding). "
         "Two real trained models are available: a **ligand-only** model and a **structure-aware graph neural network (GNN)**. "
         "The project question is whether protein information adds anything beyond the ligand - see the *Evidence* tab for the honest answer.")

tab1, tab2, tab3, tab4 = st.tabs(["1. Ligand-only (SMILES)", "2. Structure-aware GNN", "3. Evidence & results", "4. About & limitations"])

# ----------------------------------------------------------------------------- tab 1
with tab1:
    st.subheader("Ligand-only Random Forest")
    st.write("Input: a ligand SMILES. The model sees **only the ligand** (2,048-bit Morgan fingerprint), so it gives the **same answer for every protein**.")
    if not ligand_ok:
        st.warning("Create the ligand-only model first (see the sidebar).")
    else:
        examples = {"": "", "Aspirin": "CC(=O)Oc1ccccc1C(=O)O", "Caffeine": "Cn1cnc2c1c(=O)n(C)c(=O)n2C", "Imatinib": "Cc1ccc(NC(=O)c2ccc(CN3CCN(C)CC3)cc2)cc1Nc1nccc(-c2cccnc2)n1"}
        choice = st.selectbox("Example ligands (optional)", list(examples.keys()))
        smiles = st.text_input("Ligand SMILES", value=examples[choice], key=f"smiles_{choice}")
        if st.button("Predict (ligand-only)", key="btn_ligand") and smiles.strip():
            res = core.predict_ligand(smiles, get_ligand_model())
            if res is None:
                st.error("RDKit could not read this SMILES. Please check it.")
            else:
                c1, c2, c3 = st.columns(3)
                c1.metric("Predicted value  (−log10 K, K in M)", f"{res['value']:.2f}")
                c2.metric("Corresponding concentration", fmt_affinity(res["value"]))
                c3.metric("Max similarity to training ligands", f"{res['max_similarity']:.2f}")
                level, msg = similarity_message(res["max_similarity"])
                getattr(st, level)(msg)
                st.caption(f"Spread of the 250 individual trees: ±{res['tree_sd']:.2f} (a rough indicator, **not** a calibrated confidence interval). "
                           "On the official test split this model's typical error is about 1.5 units (RMSE).")
                try:
                    from rdkit import Chem
                    from rdkit.Chem import Draw
                    st.image(Draw.MolToImage(Chem.MolFromSmiles(smiles.strip()), size=(380, 260)), caption="Ligand as read by RDKit")
                except Exception:
                    pass

# ----------------------------------------------------------------------------- tab 2
with tab2:
    st.subheader("Structure-aware GNN (protein pocket + ligand graph)")
    st.write("Input: a **protein structure** and the **ligand pose** inside it. The app extracts the binding pocket (every residue with an atom within **8 Å** of the ligand), "
             "builds the atom graph exactly as in the notebook, and predicts with the trained GNN (seed 42).")
    st.caption("Use your own files - for example from a PDBbind download you are licensed to use. PDBbind structure files are not included in this app.")
    mode = st.radio("Input source", ["Upload files", "Local PDBbind-style folder"], horizontal=True)
    protein_file = ligand_file = None
    folder, pdb_id = "", ""
    if mode == "Upload files":
        c1, c2 = st.columns(2)
        protein_file = c1.file_uploader("Protein structure (.pdb)", type=["pdb"], key="prot")
        ligand_file = c2.file_uploader("Ligand pose (.sdf or .mol2)", type=["sdf", "mol2", "mol"], key="lig")
    else:
        folder = st.text_input("Folder that contains the complexes (e.g. .../refined-set or the unpacked PDBbind folder)")
        pdb_id = st.text_input("PDB ID (e.g. 1a1e)").strip().lower()
    known = st.checkbox("I know the experimental value (to compare)")
    exp_value = st.number_input("Experimental −log10 K", value=6.0, step=0.1) if known else None

    if st.button("Build pocket graph and predict", key="btn_gnn"):
        try:
            if mode == "Upload files":
                if protein_file is None or ligand_file is None:
                    st.warning("Please upload both a protein and a ligand file.")
                    st.stop()
                graph, lig_smiles = core.graph_from_bytes(protein_file.getvalue(), ligand_file.getvalue(), ligand_file.name)
            else:
                if not folder or not pdb_id:
                    st.warning("Please enter the folder and the PDB ID.")
                    st.stop()
                graph, lig_smiles = core.graph_from_folder(folder, pdb_id)
        except Exception as e:
            st.error(f"Could not build the pocket graph: {e}")
            st.stop()

        c1, c2, c3, c4 = st.columns(4)
        c1.metric("Ligand heavy atoms", graph["n_lig"])
        c2.metric("Pocket residues (8 Å)", graph["n_res"])
        c3.metric("Pocket atoms", graph["n_prot"])
        c4.metric("Graph edges", int(graph["edge_index"].shape[1]))
        st.caption(f"Ligand read from: {graph['ligand_source']}")
        for m in core.applicability_warnings(graph):
            st.warning(m)

        if not gnn_ok:
            st.error("GNN checkpoint app/models/gnn_full_seed42.pt is missing.")
        else:
            try:
                gnn_pred = core.predict_gnn(get_gnn(), graph)
            except ImportError as e:
                st.error(f"PyTorch / PyTorch Geometric are not installed ({e}). Install them with:  pip install torch torch_geometric")
                st.stop()
            except Exception as e:
                st.error(f"GNN prediction failed: {e}")
                st.stop()
            r1, r2 = st.columns(2)
            r1.metric("GNN prediction  (−log10 K)", f"{gnn_pred:.2f}", help="Structure-aware model, seed 42")
            r1.write(f"≈ {fmt_affinity(gnn_pred)}")
            rf_pred = None
            if ligand_ok and lig_smiles:
                res = core.predict_ligand(lig_smiles, get_ligand_model())
                if res is not None:
                    rf_pred = res["value"]
                    r2.metric("Ligand-only RF prediction", f"{rf_pred:.2f}", help=f"max similarity to training ligands {res['max_similarity']:.2f}")
                    r2.write(f"≈ {fmt_affinity(rf_pred)}")
            if known and exp_value is not None:
                st.write(f"**Experimental:** {exp_value:.2f} → GNN error {abs(gnn_pred - exp_value):.2f}" + (f" | ligand-only error {abs(rf_pred - exp_value):.2f}" if rf_pred is not None else ""))
            st.info("The two models usually agree within about 1-1.5 units. Over 10 seeds on our test set, the GNN had a slightly lower average error than the ligand-only model "
                    "but equal correlation - one prediction cannot show which is right. See the Evidence tab.")

# ----------------------------------------------------------------------------- tab 3
with tab3:
    st.subheader("What did we find?")
    st.markdown("""
**Question:** does protein information improve binding-affinity prediction beyond a ligand-only model?

* **Ligand + protein *composition* (metadata study, 13,525 complexes):** a small, inconsistent gain in correlation and **no reduction in error**; not consistent across protein-held-out partitions.
* **Structure-aware GNN (3D pockets, 2,500 complexes, 10 seeds):** about the **same correlation** as the ligand-only Random Forest, a consistently **lower error** (RMSE ≈ 1.46 vs 1.53), and better than a control with shuffled protein features - but the evidence that it uses protein chemistry is **moderate, not strong**.
* A high score alone does not prove the model learned binding physics.
""")
    st.markdown("#### Final 3D comparison - mean ± SD over 10 training seeds (test set, n = 732)")
    show_csv("results/gnn_10seed/PINNACLE_gnn10_FINAL_seed_summary.csv",
             ["Model", "n_seeds", "Pearson_R_mean", "Pearson_R_sd", "RMSE_mean", "RMSE_sd", "MAE_mean", "Ranking_mean"],
             {"Pearson_R_mean": "Pearson R", "Pearson_R_sd": "R SD", "RMSE_mean": "RMSE", "RMSE_sd": "RMSE SD", "MAE_mean": "MAE", "Ranking_mean": "Ranking power"})
    st.markdown("#### Paired differences across seeds (A minus B; for RMSE/MAE negative = A better)")
    show_csv("results/gnn_10seed/PINNACLE_gnn10_paired_seed_differences.csv",
             ["Comparison", "Metric", "Mean_diff", "CI95_low", "CI95_high", "CI_excludes_0", "Seeds_A_better"])
    st.caption("These intervals reflect training randomness only (same test set). Test-set sampling uncertainty is larger; see the protein-group bootstrap table below.")
    st.markdown("#### Primary seed (42) with 95 % protein-group bootstrap intervals (3-seed run)")
    show_csv("results/structure_study/PINNACLE_FINAL_three_model_central_table.csv",
             ["Model", "Pearson_R", "Pearson_R_CI_95%", "RMSE", "RMSE_CI_95%", "Spearman_R", "MAE", "Ranking_Spearman_per_protein"])
    st.markdown("#### Metadata study (ligand + amino-acid composition), official split, 10 seeds")
    show_csv("results/metadata_study/PINNACLE_official_test_seed_summary.csv",
             ["Model", "n_seeds", "Pearson_R_mean", "Pearson_R_sd", "RMSE_mean", "RMSE_sd"])
    for rel, cap in [("results/gnn_10seed/PINNACLE_gnn10_seed_spread.png", "Spread of test R and RMSE over 10 seeds"),
                     ("results/structure_study/PINNACLE_gnn_prediction_residual_plots.png", "Predicted vs experimental and residuals (3-seed run, seed 42)")]:
        if (ROOT / rel).exists():
            st.image(str(ROOT / rel), caption=cap)

# ----------------------------------------------------------------------------- tab 4
with tab4:
    st.subheader("Scope and limitations")
    st.markdown("""
* **Target:** PDBbind's −log(Kd/Ki) value. About **43 %** of the labels are IC50-derived and ~2.7 % are bounds or approximations, so it is not a pure dissociation constant.
* **Ligand-only model:** ignores the protein completely; reliable only for ligands similar to the training set (see the similarity indicator).
* **GNN:** trained on a reduced cohort of 2,500 PDBbind v2020 complexes (whole protein groups sampled), small ready-made architecture (GINEConv), seed 42 shown here. Requires a **real 3D pocket**; a SMILES alone is **not** enough.
* **Leakage:** the official split controls ligand similarity but about 64 % of test complexes still have a ≥ 50 %-identical protein chain in training.
* **Protein-shuffled control** removes protein atom *chemistry* but keeps pocket size/geometry.
* Protein covalent / non-covalent edge labels are distance-based approximations.
* A benchmark correlation does **not** demonstrate real-world drug-design utility.

**Data:** PDBbind v2020 (downloaded 21 Nov 2026 under the PDBbind registration terms). PDBbind files are **not** distributed with this project; labels and splits come from the LP-PDBBind-derived metadata CSV.
""")
