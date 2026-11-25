"""
PINNACLE core: featurisation, pocket/graph construction, model training/loading, inference helpers.

The pocket-extraction and graph-construction block is copied VERBATIM from the executed notebook
(PINNACLE_FINAL_with_3D.ipynb, section 22) so the website builds exactly the graphs the GNN was trained on.
The ligand and ligand+AAC features follow the notebook (Morgan r=2, 2048 bits; 20 amino-acid fractions).
"""
import io, os, re, json, tempfile
from pathlib import Path
import numpy as np
from rdkit import Chem
from scipy.spatial import cKDTree

# ---- constants identical to the notebook configuration ----
POCKET_CUTOFF = 8.0       # Angstrom: residue is in the pocket if ANY heavy atom is within this distance of ANY ligand heavy atom
EDGE_CUTOFF = 4.5         # Angstrom: atoms closer than this are connected by an edge
COVALENT_CUTOFF = 2.1     # Angstrom: protein atom pairs closer than this are labelled covalent (approximation)
FP_RADIUS, FP_BITS = 2, 2048
AMINO_ACIDS = list("ACDEFGHIKLMNPQRSTVWY")
RF_PARAMS = dict(n_estimators=250, max_features="sqrt", min_samples_leaf=2, n_jobs=-1)

# ======================= copied from the notebook (section 22) =======================

ELEMENTS = ["C", "N", "O", "S", "P", "F", "Cl", "Br", "I"]
METALS = {"Zn", "Mg", "Ca", "Mn", "Fe", "Co", "Ni", "Cu", "Na", "K", "Cd", "Hg", "Cs", "Li", "Sr", "Ba", "Mo", "W", "Pt", "Au", "Ag", "Al", "Cr", "V"}
NODE_FEATURE_NAMES = ELEMENTS + ["metal", "other_element", "is_ligand", "is_backbone", "ligand_aromatic", "ligand_in_ring", "ligand_formal_charge"]
IS_LIGAND_COL = NODE_FEATURE_NAMES.index("is_ligand")
N_RBF, N_EDGE_TYPES = 8, 5
EDGE_FEATURE_DIM = N_RBF + N_EDGE_TYPES
EDGE_TYPE_NAMES = ["ligand-ligand bonded", "ligand-ligand non-bonded", "protein-protein covalent(approx)", "protein-protein non-covalent", "protein-ligand"]
WATERS = {"HOH", "WAT", "H2O", "DOD", "TIP"}
BACKBONE = {"N", "CA", "C", "O"}

def element_vector(symbol):
    v = np.zeros(len(ELEMENTS) + 2, dtype=np.float32)
    if symbol in ELEMENTS:
        v[ELEMENTS.index(symbol)] = 1
    elif symbol in METALS:
        v[len(ELEMENTS)] = 1
    else:
        v[len(ELEMENTS) + 1] = 1
    return v

def parse_protein_pdb(path):
    atoms, seen = [], set()
    with open(path, errors="ignore") as fh:
        for line in fh:
            rec = line[:6]
            if rec not in ("ATOM  ", "HETATM"):
                continue
            name, resname = line[12:16].strip(), line[17:20].strip()
            if resname in WATERS:
                continue
            try:
                x, y_, z = float(line[30:38]), float(line[38:46]), float(line[46:54])
            except ValueError:
                continue
            el = line[76:78].strip() if len(line) >= 78 else ""
            if not el:
                el = re.sub(r"[^A-Za-z]", "", name)[:1]
            el = el.capitalize()
            if el in ("H", "D"):
                continue
            key = (line[21], line[22:26].strip(), line[26].strip(), name)
            if key in seen:
                continue                      # keep only the first alternate location
            seen.add(key)
            atoms.append((key[:3] + (resname,), name, el, x, y_, z, rec == "ATOM  "))
    return atoms

def load_ligand(sdf_path, mol2_path):
    attempts = [("sdf", lambda: Chem.MolFromMolFile(sdf_path, sanitize=True, removeHs=False) if sdf_path else None),
                ("mol2", lambda: Chem.MolFromMol2File(mol2_path, sanitize=True, removeHs=False) if mol2_path else None),
                ("sdf_unsanitized", lambda: Chem.MolFromMolFile(sdf_path, sanitize=False, removeHs=False) if sdf_path else None),
                ("mol2_unsanitized", lambda: Chem.MolFromMol2File(mol2_path, sanitize=False, removeHs=False) if mol2_path else None)]
    for name, fn in attempts:
        try:
            mol = fn()
        except Exception:
            mol = None
        if mol is not None and mol.GetNumAtoms() > 0 and mol.GetNumConformers() > 0:
            if name.endswith("unsanitized"):
                try:
                    mol.UpdatePropertyCache(strict=False); Chem.FastFindRings(mol)
                except Exception:
                    pass
            return mol, name
    return None, "none"

class StructureError(Exception):
    pass

def build_complex_graph(protein_path, sdf_path, mol2_path):
    if not protein_path or not os.path.exists(protein_path):
        raise StructureError("protein file missing")
    mol, source = load_ligand(sdf_path, mol2_path)
    if mol is None:
        raise StructureError("ligand file unreadable")
    conf = mol.GetConformer()
    keep = [a.GetIdx() for a in mol.GetAtoms() if a.GetAtomicNum() > 1]
    if not keep:
        raise StructureError("ligand has no heavy atoms")
    remap = {old: new for new, old in enumerate(keep)}
    lig_pos = np.array([[conf.GetAtomPosition(i).x, conf.GetAtomPosition(i).y, conf.GetAtomPosition(i).z] for i in keep], dtype=np.float64)
    if not np.isfinite(lig_pos).all():
        raise StructureError("ligand coordinates not finite")
    bonded = set()
    for b in mol.GetBonds():
        a, c = b.GetBeginAtomIdx(), b.GetEndAtomIdx()
        if a in remap and c in remap:
            bonded.add((remap[a], remap[c])); bonded.add((remap[c], remap[a]))
    lig_feat = []
    for old in keep:
        a = mol.GetAtomWithIdx(old)
        try:
            ring = int(a.IsInRing())
        except Exception:
            ring = 0
        f = np.concatenate([element_vector(a.GetSymbol().capitalize()), [1.0, 0.0, float(a.GetIsAromatic()), float(ring), float(np.clip(a.GetFormalCharge(), -2, 2))]])
        lig_feat.append(f)
    prot = parse_protein_pdb(protein_path)
    if not prot:
        raise StructureError("no protein atoms parsed")
    prot_pos = np.array([[p[3], p[4], p[5]] for p in prot])
    dmin, _ = cKDTree(lig_pos).query(prot_pos)
    residues = {}
    for k, p in enumerate(prot):
        residues.setdefault(p[0], []).append(k)
    pocket_idx = [k for ks in residues.values() if dmin[ks].min() <= POCKET_CUTOFF for k in ks]
    n_res = sum(1 for ks in residues.values() if dmin[ks].min() <= POCKET_CUTOFF)
    if not pocket_idx:
        raise StructureError(f"empty pocket (no residue within {POCKET_CUTOFF} A)")
    prot_feat = [np.concatenate([element_vector(prot[k][2]), [0.0, float(prot[k][6] and prot[k][1] in BACKBONE), 0.0, 0.0, 0.0]]) for k in pocket_idx]
    pos = np.vstack([lig_pos, prot_pos[pocket_idx]])
    x = np.vstack([np.array(lig_feat), np.array(prot_feat)]).astype(np.float32)
    n_lig = len(keep)
    is_lig = np.arange(len(pos)) < n_lig
    pairs = cKDTree(pos).query_pairs(EDGE_CUTOFF, output_type="ndarray")
    if len(pairs) == 0:
        raise StructureError("no edges within the edge cutoff")
    i, j = pairs[:, 0], pairs[:, 1]
    d = np.linalg.norm(pos[i] - pos[j], axis=1)
    li, lj = is_lig[i], is_lig[j]
    etype = np.full(len(i), 4)
    both_l, both_p = li & lj, (~li) & (~lj)
    for e in np.where(both_l)[0]:
        etype[e] = 0 if (int(i[e]), int(j[e])) in bonded else 1
    etype[both_p] = np.where(d[both_p] <= COVALENT_CUTOFF, 2, 3)
    centers, sigma = np.linspace(0, EDGE_CUTOFF, N_RBF), EDGE_CUTOFF / (N_RBF - 1)
    rbf = np.exp(-((d[:, None] - centers[None, :]) / sigma) ** 2)
    attr = np.concatenate([rbf, np.eye(N_EDGE_TYPES)[etype]], axis=1).astype(np.float32)
    edge_index = np.concatenate([np.stack([i, j]), np.stack([j, i])], axis=1).astype(np.int32)
    edge_attr = np.concatenate([attr, attr], axis=0)
    return {"x": x, "edge_index": edge_index, "edge_attr": edge_attr, "n_lig": n_lig, "n_prot": len(pocket_idx),
            "n_res": n_res, "ligand_source": source}


# ======================= end of copied code =======================


# ============================== features (as in the notebook) ==============================
def morgan_bits(smiles):
    """2,048-bit Morgan fingerprint (radius 2, no chirality) as uint8, or None for an invalid SMILES."""
    from rdkit.Chem import rdFingerprintGenerator
    from rdkit import DataStructs
    mol = Chem.MolFromSmiles(str(smiles).strip())
    if mol is None:
        return None
    gen = rdFingerprintGenerator.GetMorganGenerator(radius=FP_RADIUS, fpSize=FP_BITS, includeChirality=False)
    arr = np.zeros((FP_BITS,), dtype=np.uint8)
    DataStructs.ConvertToNumpyArray(gen.GetFingerprint(mol), arr)
    return arr


def sequence_to_aac(sequence):
    """20 standard amino-acid fractions; ':' chain separators and other symbols are removed (identical to the notebook)."""
    seq = re.sub(r"[^A-Z]", "", str(sequence).upper())
    counts = np.array([seq.count(a) for a in AMINO_ACIDS], dtype=np.float32)
    total = counts.sum()
    return counts / total if total > 0 else np.zeros(20, dtype=np.float32)


def ligand_aac_features(bits, aac):
    return np.concatenate([bits.astype(np.float32), aac.astype(np.float32)]).reshape(1, -1)


def _parse_bool(v):
    import pandas as pd
    if pd.isna(v):
        return False
    if isinstance(v, (bool, np.bool_)):
        return bool(v)
    return str(v).strip().lower() in {"true", "1", "yes", "y"}


# ============================== Random Forest models ==============================
def train_models(csv_path, out_dir, seed=42, log=print):
    """Train the ligand-only RF and the ligand+AAC RF exactly as in the notebook (official TRAINING split, CL1, non-covalent,
    non-empty SMILES and sequence, valid SMILES; 250 trees, sqrt features, min_samples_leaf=2) and save the artifacts."""
    import pandas as pd, joblib, sklearn
    from sklearn.ensemble import RandomForestRegressor
    out_dir = Path(out_dir); out_dir.mkdir(parents=True, exist_ok=True)
    df = pd.read_csv(csv_path)
    missing = [c for c in ["smiles", "seq", "value", "new_split", "CL1", "covalent"] if c not in df.columns]
    if missing:
        raise ValueError(f"CSV is missing columns: {missing}")
    df["split"] = df["new_split"].fillna("").astype(str).str.strip().str.lower()
    df["value"] = pd.to_numeric(df["value"], errors="coerce")
    df["smiles"] = df["smiles"].fillna("").astype(str).str.strip(); df["seq"] = df["seq"].fillna("").astype(str).str.strip()
    d = df[(df["split"] == "train") & df["value"].notna() & (df["smiles"] != "") & (df["seq"] != "") & df["CL1"].map(_parse_bool) & ~df["covalent"].map(_parse_bool)]
    log(f"Training rows before SMILES validation: {len(d)} (expected 7393)")
    bits, aacs, ys = [], [], []
    for smi, seq, val in zip(d["smiles"], d["seq"], d["value"]):
        b = morgan_bits(smi)
        if b is not None:
            bits.append(b); aacs.append(sequence_to_aac(seq)); ys.append(val)
    Xl, Xa, y = np.vstack(bits).astype(np.float32), np.vstack(aacs).astype(np.float32), np.asarray(ys, dtype=np.float32)
    log(f"Valid training ligands: {len(y)} (expected 7384)")
    rf1 = RandomForestRegressor(**RF_PARAMS, random_state=seed).fit(Xl, y)
    joblib.dump(rf1, out_dir / "ligand_rf.joblib", compress=3)
    rf2 = RandomForestRegressor(**RF_PARAMS, random_state=seed).fit(np.concatenate([Xl, Xa], axis=1), y)
    joblib.dump(rf2, out_dir / "ligand_aac_rf.joblib", compress=3)
    np.savez_compressed(out_dir / "ligand_train_fps.npz", packed=np.packbits(Xl.astype(np.uint8), axis=1), n_bits=FP_BITS, y=y)
    meta = {"n_train": int(len(y)), "train_target_mean": float(y.mean()), "train_target_sd": float(y.std()), "seed": seed,
            "rf_params": {k: str(v) for k, v in RF_PARAMS.items()}, "sklearn": sklearn.__version__,
            "fingerprint": f"Morgan radius {FP_RADIUS}, {FP_BITS} bits, no chirality", "protein_features": "20 amino-acid fractions"}
    (out_dir / "models_meta.json").write_text(json.dumps(meta, indent=2))
    for f in ("ligand_rf.joblib", "ligand_aac_rf.joblib"):
        log(f"Saved {f} ({(out_dir / f).stat().st_size / 1e6:.1f} MB)")
    return meta


def max_tanimoto(bits, train_float):
    q = bits.astype(np.float32)
    inter = train_float @ q
    union = train_float.sum(1) + q.sum() - inter
    return float((inter / np.maximum(union, 1)).max())


def load_train_fingerprints(path):
    z = np.load(path)
    return np.unpackbits(z["packed"], axis=1)[:, :int(z["n_bits"])].astype(np.float32)


def forest_predict(rf, x):
    """Mean and spread over the individual trees (a rough indicator, not a calibrated interval)."""
    per_tree = np.array([t.predict(x)[0] for t in rf.estimators_])
    return float(per_tree.mean()), float(per_tree.std())


# ============================== structure-aware GNN ==============================
def _gnn_class():
    import torch, torch.nn as nn, torch.nn.functional as F
    from torch_geometric.nn import GINEConv, global_mean_pool
    IS_LIG = IS_LIGAND_COL

    class GNNRegressor(nn.Module):          # identical to the notebook (section 24)
        def __init__(self, in_dim, edge_dim, hidden, layers, dropout):
            super().__init__()
            self.inp = nn.Linear(in_dim, hidden)
            self.convs = nn.ModuleList([GINEConv(nn.Sequential(nn.Linear(hidden, hidden), nn.ReLU(), nn.Linear(hidden, hidden)), edge_dim=edge_dim) for _ in range(layers)])
            self.norms = nn.ModuleList([nn.BatchNorm1d(hidden) for _ in range(layers)])
            self.head = nn.Sequential(nn.Linear(2 * hidden, hidden), nn.ReLU(), nn.Dropout(dropout), nn.Linear(hidden, 1))

        def forward(self, data):
            h = self.inp(data.x)
            for conv, norm in zip(self.convs, self.norms):
                h = h + F.relu(norm(conv(h, data.edge_index, data.edge_attr)))
            w = (data.x[:, IS_LIG] > 0.5).float().unsqueeze(1)
            n_graphs = int(data.batch.max()) + 1
            lig = torch.zeros(n_graphs, h.size(1), device=h.device).index_add_(0, data.batch, h * w) / torch.zeros(n_graphs, 1, device=h.device).index_add_(0, data.batch, w).clamp(min=1)
            return self.head(torch.cat([lig, global_mean_pool(h, data.batch)], dim=1)).squeeze(-1)
    return GNNRegressor


def load_gnn(path):
    import torch
    try:
        ckpt = torch.load(path, map_location="cpu", weights_only=True)
    except Exception:
        ckpt = torch.load(path, map_location="cpu", weights_only=False)      # our own shipped file, never a user upload
    model = _gnn_class()(ckpt["in_dim"], ckpt["edge_dim"], ckpt["hidden"], ckpt["layers"], ckpt["dropout"])
    model.load_state_dict(ckpt["state_dict"]); model.eval()
    return model, float(ckpt["mu"]), float(ckpt["sd"])


def predict_gnn(gnn, graph):
    import torch
    from torch_geometric.data import Data, Batch
    model, mu, sd = gnn
    data = Data(x=torch.from_numpy(graph["x"]), edge_index=torch.from_numpy(graph["edge_index"].astype(np.int64)), edge_attr=torch.from_numpy(graph["edge_attr"]))
    batch = Batch.from_data_list([data])
    with torch.no_grad():
        out = model(batch)
    return float(out.item() * sd + mu)


def _write_temp(tmp, protein_bytes, ligand_bytes, ligand_name):
    ext = Path(ligand_name).suffix.lower()
    if ext not in (".sdf", ".mol", ".mol2"):
        raise StructureError("ligand file must be .sdf, .mol or .mol2")
    pp = os.path.join(tmp, "protein.pdb")
    with open(pp, "wb") as fh:
        fh.write(protein_bytes)
    lp = os.path.join(tmp, "ligand" + ext)
    with open(lp, "wb") as fh:
        fh.write(ligand_bytes)
    return pp, (lp if ext in (".sdf", ".mol") else ""), (lp if ext == ".mol2" else "")


def ligand_smiles_from_mol(mol):
    try:
        heavy = Chem.RWMol(mol)
        for idx in sorted([a.GetIdx() for a in mol.GetAtoms() if a.GetAtomicNum() == 1], reverse=True):
            heavy.RemoveAtom(idx)
        m = heavy.GetMol(); Chem.SanitizeMol(m)
        return Chem.MolToSmiles(m)
    except Exception:
        return None


def graph_from_bytes(protein_bytes, ligand_bytes, ligand_name):
    """Pocket graph from uploaded files. Returns (graph, ligand_smiles_or_None)."""
    with tempfile.TemporaryDirectory() as tmp:
        pp, sdf, mol2 = _write_temp(tmp, protein_bytes, ligand_bytes, ligand_name)
        graph = build_complex_graph(pp, sdf, mol2)
        mol, _ = load_ligand(sdf, mol2)
    return graph, (ligand_smiles_from_mol(mol) if mol is not None else None)


def structure_contacts(protein_bytes, ligand_bytes, ligand_name):
    """Simple geometric proximity summary (NOT interaction energies, NOT confirmed hydrogen bonds):
    closest protein-ligand heavy-atom distance, polar N/O...N/O pairs <= 3.5 A, carbon-carbon pairs <= 4.0 A, and the residues involved."""
    with tempfile.TemporaryDirectory() as tmp:
        pp, sdf, mol2 = _write_temp(tmp, protein_bytes, ligand_bytes, ligand_name)
        mol, _ = load_ligand(sdf, mol2)
        if mol is None:
            raise StructureError("ligand file unreadable")
        conf = mol.GetConformer()
        keep = [a.GetIdx() for a in mol.GetAtoms() if a.GetAtomicNum() > 1]
        lig_pos = np.array([[conf.GetAtomPosition(i).x, conf.GetAtomPosition(i).y, conf.GetAtomPosition(i).z] for i in keep])
        lig_el = [mol.GetAtomWithIdx(i).GetSymbol().capitalize() for i in keep]
        prot = parse_protein_pdb(pp)
    if not prot or len(lig_pos) == 0:
        raise StructureError("no atoms to analyse")
    prot_pos = np.array([[p[3], p[4], p[5]] for p in prot]); prot_el = [p[2] for p in prot]
    tree = cKDTree(prot_pos)
    d_close, _ = tree.query(lig_pos)
    polar, hydro, residues = 0, 0, {}
    for li, (pos, el) in enumerate(zip(lig_pos, lig_el)):
        for pi in tree.query_ball_point(pos, 4.0):
            dist = float(np.linalg.norm(prot_pos[pi] - pos)); pel = prot_el[pi]
            label = f"{prot[pi][0][3]} {prot[pi][0][1]} {prot[pi][0][0]}".strip()
            if el in ("N", "O") and pel in ("N", "O") and dist <= 3.5:
                polar += 1; residues[label] = residues.get(label, 0) + 1
            elif el == "C" and pel == "C":
                hydro += 1; residues[label] = residues.get(label, 0) + 1
    top = sorted(residues.items(), key=lambda kv: -kv[1])[:8]
    return {"closest_heavy_atom_distance_A": round(float(d_close.min()), 2), "polar_contacts_le_3_5A": int(polar), "carbon_carbon_contacts_le_4_0A": int(hydro),
            "residues_in_contact": len(residues), "top_residues": [{"residue": k, "contacts": v} for k, v in top]}


def applicability_ranges(path):
    try:
        return json.loads(Path(path).read_text())
    except Exception:
        return {}
