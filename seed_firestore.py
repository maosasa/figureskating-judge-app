import json
from pathlib import Path
import firebase_admin
from firebase_admin import credentials, firestore

# Firebase Admin SDK 初期化（GCP環境上ではデフォルト認証が自動で効きます）
# ローカルから実行する場合はサービスアカウントキーのパスを指定してください:
# cred = credentials.Certificate("serviceAccountKey.json")
# firebase_admin.initialize_app(cred)
firebase_admin.initialize_app()
db = firestore.client()
DATA_DIR = Path(__file__).resolve().parent / "src" / "data"

def seed_sov_master():
    with open(DATA_DIR / "sov_master.json", "r", encoding="utf-8") as f:
        sov_list = json.load(f)

    batch = db.batch()
    for item in sov_list:
        doc_ref = db.collection("sov_master").document(item["id"])
        batch.set(doc_ref, item)
    batch.commit()
    print(f"Seeded {len(sov_list)} SOV master documents.")

def seed_competition_entries():
    with open(DATA_DIR / "gpf_entries_full.json", "r", encoding="utf-8") as f:
        data = json.load(f)

    comp = data["competition"]
    comp_ref = db.collection("competitions").document(comp["id"])
    comp_ref.set({
        "title": comp["title"],
        "season": comp["season"],
        "is_active": comp["is_active"],
        "created_at": firestore.SERVER_TIMESTAMP
    })

    batch = db.batch()
    for entry in data["entries"]:
        entry_id = entry["id"]
        entry_data = {k: v for k, v in entry.items() if k != "id"}
        entry_ref = comp_ref.collection("entries").document(entry_id)
        batch.set(entry_ref, entry_data)
    batch.commit()
    print(f"Seeded competition '{comp['id']}' with {len(data['entries'])} entries.")

if __name__ == "__main__":
    seed_sov_master()
    seed_competition_entries()
    print("All initial data seeded successfully!")
