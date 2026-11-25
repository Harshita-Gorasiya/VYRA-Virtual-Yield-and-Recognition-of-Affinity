"""Input validation and descriptors. Everything returned here is computed from the user's input."""
import os, re, tempfile
from collections import Counter
from .errors import ApiError
from . import pinnacle_core as core

STANDARD = "ACDEFGHIKLMNPQRSTVWY"
RESIDUE_MASS = {"A": 71.0788, "C": 103.1388, "D": 115.0886, "E": 129.1155, "F": 147.1766, "G": 57.0519, "H": 137.1411, "I": 113.1594,
                "K": 128.1741, "L": 113.1594, "M": 131.1926, "N": 114.1038, "P": 97.1167, "Q": 128.1307, "R": 156.1875, "S": 87.0782,
                "T": 101.1051, "V": 99.1326, "W": 186.2132, "Y": 163.1760}      # average residue masses (Da)
WATER = 18.0153
MAX_SMILES_LEN, MAX_HEAVY_ATOMS, MAX_SEQ_SYMBOLS = 600, 200, 10000


def smiles_svg(mol, width=420, height=280):
    try:
        from rdkit.Chem.Draw import rdMolDraw2D
        d = rdMolDraw2D.MolDraw2DSVG(width, height)
        d.DrawMolecule(mol); d.FinishDrawing()
        return d.GetDrawingText()
    except Exception:
        return None


def validate_smiles(smiles, with_image=True):
    from rdkit import Chem
    s = (smiles or "").strip()
    if not s:
        return {"valid": False, "message": "Please enter a SMILES string."}
    if len(s) > MAX_SMILES_LEN:
        return {"valid": False, "message": f"SMILES is too long (maximum {MAX_SMILES_LEN} characters)."}
    mol = Chem.MolFromSmiles(s)
    if mol is None:
        return {"valid": False, "message": "RDKit could not parse this SMILES (invalid syntax or chemistry). Please check it."}
    heavy = mol.GetNumHeavyAtoms()
    if heavy == 0:
        return {"valid": False, "message": "The molecule has no heavy atoms."}
    if heavy > MAX_HEAVY_ATOMS:
        return {"valid": False, "message": f"The molecule has {heavy} heavy atoms; the limit is {MAX_HEAVY_ATOMS}."}
    from rdkit.Chem import Descriptors, Crippen, Lipinski, rdMolDescriptors
    warnings = []
    n_frag = len(Chem.GetMolFrags(mol))
    if n_frag > 1:
        warnings.append(f"The SMILES contains {n_frag} separate fragments (e.g. a salt or mixture). The models were trained on single ligands; consider keeping only the active fragment.")
    out = {"valid": True, "canonical_smiles": Chem.MolToSmiles(mol), "formula": rdMolDescriptors.CalcMolFormula(mol), "heavy_atoms": heavy,
           "descriptors": {"molecular_weight": round(Descriptors.MolWt(mol), 2), "logp": round(Crippen.MolLogP(mol), 2), "h_bond_donors": int(Lipinski.NumHDonors(mol)),
                           "h_bond_acceptors": int(Lipinski.NumHAcceptors(mol)), "rotatable_bonds": int(rdMolDescriptors.CalcNumRotatableBonds(mol)),
                           "tpsa": round(rdMolDescriptors.CalcTPSA(mol), 2)},
           "warnings": warnings}
    bits = core.morgan_bits(s)
    out["morgan_on_bits"] = int(bits.sum()) if bits is not None else None
    if with_image:
        out["svg"] = smiles_svg(mol)
    return out


def validate_protein_sequence(text):
    raw = (text or "").strip()
    if not raw:
        return {"valid": False, "message": "Please enter a protein sequence (plain or FASTA)."}
    if len(raw) > MAX_SEQ_SYMBOLS * 3:
        return {"valid": False, "message": "Input is too large."}
    chains, cur = [], []
    for line in raw.splitlines():
        line = line.strip()
        if line.startswith(">"):
            if cur:
                chains.append("".join(cur)); cur = []
        elif line:
            cur.append(re.sub(r"\s+", "", line))
    if cur:
        chains.append("".join(cur))
    chains = [c.upper() for c in chains if c]
    if not chains:
        return {"valid": False, "message": "No sequence found."}
    joined = ":".join(chains)
    letters = re.sub(r"[^A-Z]", "", joined)
    if len(letters) > MAX_SEQ_SYMBOLS:
        return {"valid": False, "message": f"Sequence is longer than {MAX_SEQ_SYMBOLS} residues."}
    standard = [c for c in letters if c in STANDARD]
    unknown = Counter(c for c in joined.replace(":", "") if c not in STANDARD)
    if len(standard) < 10:
        return {"valid": False, "message": "Fewer than 10 standard amino-acid letters were found - this does not look like a protein sequence."}
    counts = Counter(standard)
    comp = {aa: round(counts.get(aa, 0) / len(standard), 5) for aa in STANDARD}
    mw = sum(RESIDUE_MASS[a] * n for a, n in counts.items()) + WATER * len(chains)
    warnings = []
    unk_frac = sum(unknown.values()) / max(len(joined.replace(":", "")), 1)
    if unknown:
        warnings.append(f"{sum(unknown.values())} non-standard symbol(s) ignored in the composition: {', '.join(f'{k}×{v}' for k, v in sorted(unknown.items()))}.")
    if unk_frac > 0.05:
        warnings.append("More than 5 % of the symbols are not standard amino acids.")
    if len(standard) < 30:
        warnings.append("Very short sequence: amino-acid composition is unreliable for short chains.")
    if len(standard) > 2000:
        warnings.append("Long sequence: global composition becomes less informative for large multi-domain proteins.")
    return {"valid": True, "n_chains": len(chains), "length": len(standard), "composition": comp, "unknown_symbols": dict(unknown),
            "approx_molecular_weight_kda": round(mw / 1000, 2), "sequence_clean": joined, "warnings": warnings}


def validate_structure(pdb_bytes, filename="protein.pdb"):
    name = (filename or "").lower()
    if name.endswith((".cif", ".mmcif")):
        return {"valid": False, "message": "mmCIF is not supported yet - please upload a PDB (.pdb) file."}
    if not name.endswith(".pdb"):
        return {"valid": False, "message": "Please upload a protein structure in PDB format (.pdb)."}
    if len(pdb_bytes) > 30 * 1024 * 1024:
        return {"valid": False, "message": "File is too large (limit 30 MB)."}
    head = pdb_bytes[:2000].decode("utf-8", "ignore")
    if "_atom_site" in head or head.lstrip().startswith("data_"):
        return {"valid": False, "message": "This looks like an mmCIF file; please upload a PDB file."}
    with tempfile.TemporaryDirectory() as tmp:
        p = os.path.join(tmp, "protein.pdb")
        with open(p, "wb") as fh:
            fh.write(pdb_bytes)
        atoms = core.parse_protein_pdb(p)
    if not atoms:
        return {"valid": False, "message": "No ATOM/HETATM records could be read from this PDB file."}
    residues = {a[0] for a in atoms}
    chains = sorted({a[0][0] for a in atoms})
    return {"valid": True, "heavy_atoms": len(atoms), "residues": len(residues), "chains": chains,
            "warnings": ["Hydrogens and waters are ignored; only the first alternate location is used."]}


def validate_ligand_structure(ligand_bytes, filename):
    ext = os.path.splitext((filename or "").lower())[1]
    if ext not in (".sdf", ".mol", ".mol2"):
        return {"valid": False, "message": "Ligand pose must be .sdf, .mol or .mol2."}
    if len(ligand_bytes) > 10 * 1024 * 1024:
        return {"valid": False, "message": "Ligand file is too large (limit 10 MB)."}
    with tempfile.TemporaryDirectory() as tmp:
        p = os.path.join(tmp, "ligand" + ext)
        with open(p, "wb") as fh:
            fh.write(ligand_bytes)
        mol, source = core.load_ligand(p if ext != ".mol2" else "", p if ext == ".mol2" else "")
    if mol is None:
        return {"valid": False, "message": "RDKit could not read a 3D ligand from this file."}
    heavy = sum(1 for a in mol.GetAtoms() if a.GetAtomicNum() > 1)
    out = {"valid": True, "heavy_atoms": heavy, "read_as": source, "smiles": core.ligand_smiles_from_mol(mol), "warnings": []}
    if source.endswith("unsanitized"):
        out["warnings"].append("The ligand could not be fully sanitised by RDKit; aromaticity/ring flags may be incomplete.")
    return out
