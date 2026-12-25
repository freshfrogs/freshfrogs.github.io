import json, math
from pathlib import Path
from collections import Counter
root=Path(__file__).resolve().parents[1]
rows={}
for i in range(1,4041):
    obj=json.loads((root/'frog/json'/f'{i}.json').read_text())
    attrs=obj['attributes']
    row={a['trait_type']:str(a['value']) for a in attrs}
    assert len(row)==len(attrs), i
    rows[i]=row
keys=sorted(set().union(*(r.keys() for r in rows.values())))
assert 'Frog' in keys and 'Trait' in keys
n=len(rows)
missing=None
counts={k:Counter(r.get(k,missing) for r in rows.values()) for k in keys}
joint=Counter((r.get('Frog'),r.get('Trait')) for r in rows.values())
def info(c): return math.log2(n/c)
def standard(r): return sum(info(counts[k][r.get(k)]) for k in keys)
def conditional(r):
    return info(joint[r.get('Frog'),r.get('Trait')])+sum(info(counts[k][r.get(k)]) for k in keys if k not in ('Frog','Trait'))
def rank(fn):
    scores={i:round(fn(r),10) for i,r in rows.items()}
    order=sorted(scores,key=lambda i:(-scores[i],i))
    out={}
    last=None
    for pos,i in enumerate(order,1):
        if scores[i]!=last: rank=pos
        out[str(i)]={'score':round(scores[i],6),'rank':rank}
        last=scores[i]
    return out
a,b=rank(standard),rank(conditional)
assert len(a)==len(b)==4040
old=json.loads((root/'assets/data/rarity.json').read_text())
for i,r in rows.items():
    if i==407 or ('peace' in str(r.get('Frog')).lower() and len(r)==3) or ('three' in str(r.get('Frog')).lower() and len(r)==3):
        print(i,r,old.get(str(i)),a[str(i)],b[str(i)])
(root/'assets/data/rarity.json').write_text(json.dumps(b,separators=(',',':'))+'\n')
