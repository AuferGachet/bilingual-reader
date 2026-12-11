"""One-time upgrade from the study release; preserves documents and notes."""
from pathlib import Path
import hashlib, shutil, subprocess, time, urllib.request, json
stage=Path(__file__).resolve().parents[1];app=Path('/opt/bilingual-reader')
baseline={'server.mjs':'06ef8f0a14e6330c1547cd2e06322f38f2e11b7179bc554a7aa930a73820e507','store.mjs':'445f9643901d063eb5d2ea7660902a2f8c600cbcd015ce859f1b42c760791133','model.mjs':'0c30b91d6fc064db3f3ea15486c4fa1b59febaaf9e4df99fd3db0d06e3fbf9af'}
for name,digest in baseline.items():assert hashlib.sha256((app/name).read_bytes()).hexdigest()==digest,'Production changed: '+name
for name in [*baseline,'alignment.mjs']:subprocess.run(['node','--check',str(stage/name)],check=True)
backup=Path('/opt/backups/reader-fine-highlight-'+time.strftime('%Y%m%d-%H%M%S'));backup.mkdir(parents=True,mode=0o700)
for name in baseline:shutil.copy2(app/name,backup/name)
shutil.copytree(app/'dist',backup/'dist')
try:
 for name in [*baseline,'alignment.mjs']:shutil.copy2(stage/name,app/name)
 shutil.copytree(stage/'dist',app/'dist',dirs_exist_ok=True)
 subprocess.run(['systemctl','restart','bilingual-reader'],check=True)
 for i in range(30):
  try:
   data=json.load(urllib.request.urlopen('http://127.0.0.1:3031/reader/api/documents/example-md',timeout=2))
   assert data['document']['segments'][1]['alignment']
   break
  except Exception:
   if i==29:raise
   time.sleep(.3)
 print('Fine highlight deployed; documents unchanged. Backup:',backup)
except Exception:
 for name in baseline:shutil.copy2(backup/name,app/name)
 shutil.copytree(backup/'dist',app/'dist',dirs_exist_ok=True)
 subprocess.run(['systemctl','restart','bilingual-reader'],check=True)
 raise
