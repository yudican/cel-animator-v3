#!/usr/bin/env python3
"""Pose ala Manzai — cerminan 1:1 dari src/lib/poses.ts.

Satu pose per segmen dialog, dipilih dari isi/emosi kalimat (klasifikasi
deterministik, tanpa LLM). Dipakai compose.py, lipsync.py, dan
scripts/apply_poses.py. Bila mengubah aturan klasifikasi di sini, ubah
juga di src/lib/poses.ts — keduanya harus selalu sama.
"""
import re

POSE_LIST = ["key", "delight", "hmm", "point", "turn", "tsk", "deadpan", "shock"]

POSE_LABELS = {
    "key": "Dasar",
    "delight": "Senang",
    "hmm": "Berpikir",
    "point": "Menunjuk",
    "turn": "Berbalik",
    "tsk": "Tsukkomi",
    "deadpan": "Datar",
    "shock": "Kaget",
}

_SHOCK_RE = re.compile(r"\b(loh|astaga|aduh|waduh|hah|ya ampun|masyaallah|kok bisa)\b", re.I)
_TSK_RE = re.compile(r"\b(lah|ih|ngaco|bukan|salah|ngawur|kesel|payah)\b", re.I)
_DELIGHT_RE = re.compile(r"\b(haha|hehe|wkwk|senang|senyum|asyik|mantap|bagus|hebat|gitu dong|pas banget)\b", re.I)
_HMM_RE = re.compile(r"\b(hmm|ehm|gimana|kenapa|bagaimana|kok|mikir|pikir|bingung|ragu|apa ya)\b", re.I)
_POINT_RE = re.compile(r"\b(lihat|tunjuk|nih|tuh|sana|sini)\b|yang (ini|itu)\b", re.I)
_TURN_RE = re.compile(r"\b(balik|balek|tengok|belakang|putar|muter)\b", re.I)
_DEADPAN_LONG_RE = re.compile(r"^\s*(ya sudah|ya udah|oh)\b", re.I)
_DEADPAN_SHORT_RE = re.compile(r"^\s*(oke|ok|baik|siap|hm)\b", re.I)


def classify_pose(text):
    """Pose untuk SATU kalimat dialog (lihat poses.ts untuk urutannya)."""
    t = (text or "").strip()
    if not t:
        return "key"
    if _SHOCK_RE.search(t):
        return "shock"
    if _TSK_RE.search(t):
        return "tsk"
    if _DELIGHT_RE.search(t):
        return "delight"
    if _HMM_RE.search(t):
        return "hmm"
    if _POINT_RE.search(t):
        return "point"
    if _TURN_RE.search(t):
        return "turn"
    # Datar: "ya sudah/oh" di awal kalimat (pasrah, sepanjang apa pun),
    # atau "oke/siap/baik" — tapi hanya bila kalimatnya pendek (<=25
    # karakter); "Siap. Artis Korea, ya? Saya hafal." bukan datar.
    if _DEADPAN_LONG_RE.search(t):
        return "deadpan"
    if len(t) <= 25 and _DEADPAN_SHORT_RE.search(t):
        return "deadpan"
    return "key"


def is_pose_id(v):
    return isinstance(v, str) and v in POSE_LIST


def in_between_keys(char, from_pose, to_pose):
    """Nama kunci file in-between di library (pola Manzai ib_<kode>_<33|67>)."""
    c = re.sub(r"[^a-z0-9]+", "", char.lower())
    return {
        "key33": f"ib_{c}_{from_pose}_{to_pose}_33",
        "key67": f"ib_{c}_{from_pose}_{to_pose}_67",
    }


# Jendela transisi (in-between) dalam frame saat pose berganti.
# 4 frame = 2 gambar unik di on-twos.
IB_FRAMES = 4


def held_frame(frame):
    """Hold on-twos ala Manzai: tiap gambar unik ditahan 2 frame."""
    return frame - (frame % 2)


def poses_for_dialogue(dialogue, speakers):
    """Pose per segmen: {speaker_lower: pose} untuk tiap segmen dialog.
    Pembicara dapat pose dari klasifikasi kalimatnya; pendengar = key.
    Mengembalikan list sejajar dialogue: [{speaker: pose, ...}, ...]."""
    out = []
    for seg in dialogue or []:
        sp = str(seg.get("speaker", "")).lower()
        poses = {s.lower(): "key" for s in speakers}
        if sp and sp != "narator":
            poses[sp] = classify_pose(seg.get("text", ""))
        out.append(poses)
    return out


def segment_at(dialogue, t):
    """Segmen dialog pada detik t, atau None."""
    for seg in dialogue or []:
        if seg["start"] <= t < seg["end"]:
            return seg
    return None
