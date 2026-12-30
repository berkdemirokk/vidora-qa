"""Test only the verifier with synthetic records outside the simulator."""
from tempfile import TemporaryDirectory
from pathlib import Path
import os, json, subprocess, uuid, shutil, sys
script=Path(__file__).with_name("proof.py").resolve()
with TemporaryDirectory() as work:
    cwd=Path(work)
    evidence=cwd/'evidence'
    evidence.mkdir()
    shutil.copy('evidence/inputs.json', evidence)
    env={**os.environ,'GITHUB_ENV':str(cwd/'env')}
    def run(phase, fail=False):
        r=subprocess.run([sys.executable,script,cwd,phase],cwd=cwd,env=env,capture_output=True)
        if fail: assert r.returncode!=0 and b'JPEG mismatch' in r.stderr, r.stderr
        else: assert r.returncode==0, r.stderr
    base=cwd/'Documents/KareviaMedia'
    drafts=base/'drafts'
    drafts.mkdir(parents=True)
    edits=base/'edits'
    edits.mkdir()
    def insert(folder,label,title,price,cut):
        key=str(uuid.uuid4())
        photo=key+'.p.jpg'
        shutil.copy('evidence/'+label+'.jpg',folder/photo)
        doc=dict(id=key,headline=title,price=price,editorial=True,editorialCut=cut,photo=photo,ratio='9:16')
        (folder/(key+'.json')).write_text(json.dumps(doc))
        return key
    sky=('SKY','Sky Serum','849','signature')
    a=insert(drafts,*sky)
    b=insert(drafts,'EMBER','Ember Oil','579','ritim')
    run('before')
    run('restored')
    shutil.copy(drafts/(b+'.p.jpg'),drafts/(a+'.p.jpg'))
    run('restored',True)
    (drafts/(a+'.json')).unlink()
    c=insert(edits,*sky)
    (base/(c+'.mp4')).write_bytes(b'test-only'*200)
    run('export')
    print('Verifier rejected a substituted equal-sized image and accepted correct records')
