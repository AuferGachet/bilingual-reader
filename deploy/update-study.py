"""One-time upgrade from the initial reader release. Run only on the target server."""
from pathlib import Path
import shutil, subprocess, hashlib, time, urllib.request, json, pwd, os
stage=Path(__file__).resolve().parents[1]
app=Path('/opt/bilingual-reader')
unit=Path('/etc/systemd/system/bilingual-reader.service')
proxy=Path('/etc/nginx/snippets/reader-proxy.conf')
baselines={app/'server.mjs':'34961c75a131be6a9ab3c21afc43b151ff88bee0901b9425e4ff2dad6034d36c',unit:'db3da6894b7ee88ce698e2d493fdfd6e68d253286260d558fa4b2d9d86414d7a',proxy:'5b5618f9e2015dc9366c5f0236e0038687e9e7c987b1e5113123f52fd6ace577'}
for file,digest in baselines.items():
 assert hashlib.sha256(file.read_bytes()).hexdigest()==digest, 'Production changed; inspect before updating: '+str(file)
backup=Path('/opt/backups/reader-study-'+time.strftime('%Y%m%d-%H%M%S'));backup.mkdir(parents=True,mode=0o700)
for file in baselines:shutil.copy2(file,backup/file.name)
shutil.copytree(app/'dist',backup/'dist')
data=app/'data'
if data.exists():shutil.copytree(data,backup/'data')
else:data.mkdir(mode=0o700)
account=pwd.getpwnam('bilingual-reader');os.chown(data,account.pw_uid,account.pw_gid)
def run(*args):subprocess.run(args,check=True)
try:
 for name in ['server.mjs','store.mjs','model.mjs']:shutil.copy2(stage/name,app/name)
 # Keep hashed assets required by any already-open browser pages.
 shutil.copytree(stage/'dist',app/'dist',dirs_exist_ok=True)
 shutil.copy2(stage/'deploy/reader.service',unit);shutil.copy2(stage/'deploy/reader-proxy.conf',proxy)
 run('nginx','-t');run('systemctl','daemon-reload');run('systemctl','restart','bilingual-reader')
 for i in range(30):
  try:
   assert urllib.request.urlopen('http://127.0.0.1:3031/reader/health',timeout=2).status==200
   result=json.load(urllib.request.urlopen('http://127.0.0.1:3031/reader/api/public',timeout=2))
   assert len(result['documents'])==2
   break
  except Exception:
   if i==29:raise
   time.sleep(.3)
 run('systemctl','reload','nginx')
 print('Study upgrade deployed. Backup:',backup)
except Exception:
 shutil.copy2(backup/'server.mjs',app/'server.mjs');shutil.copy2(backup/unit.name,unit);shutil.copy2(backup/proxy.name,proxy)
 shutil.copytree(backup/'dist',app/'dist',dirs_exist_ok=True)
 run('systemctl','daemon-reload');run('systemctl','restart','bilingual-reader');run('nginx','-t');run('systemctl','reload','nginx')
 raise
