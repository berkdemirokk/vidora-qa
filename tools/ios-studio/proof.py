"""Read-only validation of this ephemeral simulator's synthetic local projects."""
import sys, json, hashlib, re, os
from pathlib import Path

base = Path(sys.argv[1]) / 'Documents/KareviaMedia'
out = Path('evidence')
hashes = json.loads((out/'inputs.json').read_text())
phase = sys.argv[2]
expected = {'SKY':('Sky Serum','849','signature'), 'EMBER':('Ember Oil','579','ritim')}
def check(label, kind='drafts'):
    title,price,cut = expected[label]
    folder = base / kind
    matches = [json.loads(f.read_text()) for f in folder.glob('*.json') if f.stem.count('.')==0]
    matches = [x for x in matches if x.get('headline')==title]
    assert len(matches)==1, (title,kind,len(matches))
    doc=matches[0]
    key=doc['id']
    assert re.fullmatch(r'[A-Fa-f0-9-]{36}',key)
    assert json.loads((folder/(key+'.json')).read_text())==doc
    assert doc['price']==price and doc['editorialCut']==cut and doc['editorial']
    photo=doc.get('photo') or key+'.png'
    assert photo in (key+'.p.jpg',key+'.png')
    digest=hashlib.sha256((folder/photo).read_bytes()).hexdigest()
    assert digest==hashes[label], (label,'original JPEG mismatch')
    return dict(id=key,title=title,price=price,cut=cut,original_sha256=digest,ratio=doc['ratio'])

if phase=='before':
    rows={key:check(key) for key in expected}
    assert rows['SKY']['id']!=rows['EMBER']['id']
    with open(os.environ['GITHUB_ENV'],'a') as env:
        for label,row in rows.items(): print(label+'_ID='+row['id'],file=env)
else:
    before=json.loads((out/'before.json').read_text())
    rows={'EMBER':check('EMBER')}
    assert rows['EMBER']==before['EMBER']
    if phase=='restored':
        rows['SKY']=check('SKY')
        assert rows==before
    elif phase=='export':
        edit=check('SKY','edits')
        assert {**edit,'id':before['SKY']['id']}==before['SKY']
        assert not (base/'drafts'/(before['SKY']['id']+'.json')).exists()
        mp4=base/(edit['id']+'.mp4')
        assert mp4.is_file() and mp4.stat().st_size>1000
        rows['SKY']={**edit,'source_draft':before['SKY']['id'],'bytes':mp4.stat().st_size,'mp4_sha256':hashlib.sha256(mp4.read_bytes()).hexdigest()}
        with open(os.environ['GITHUB_ENV'],'a') as env: print('LOCAL_VIDEO='+str(mp4),file=env)
    else: raise ValueError(phase)
(out/(phase+'.json')).write_text(json.dumps(rows,indent=2))
print(rows)
