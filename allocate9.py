import random,json,sys
from collections import Counter
groups=['仅闻香','基准','个性化']
rels=['相容','缺少细节','核心冲突']
LEFT=set(random.Random(9241).sample(range(1,34),17))
def sides(pid):
 return ['左','右'] if int(pid[1:]) in LEFT else ['右','左']
def assign(pid,items,seed,history=None):
 if not seed.endswith('-N9') or len(items)!=18 or any(not t.get('locked') for t in items.values()):raise ValueError('请核对九种气味的访谈记录')
 rng=random.Random(seed)
 a={k:dict(condition='缺失') for k in sorted(items)}
 valid=[k for k in a if not items[k].get('interviewMissing')]
 if valid:
  base=rng.choice(valid);a[base]['condition']=groups[0]
  # Pair odd strata, alternating the extra slot with a random starting side.
  extra=None
  if history is None or history.get('balance')==2:
   odd=[h for h in rels+['证据不足'] if sum(k!=base and items[k]['lockedRelation']==h for k in valid)%2]
   rng.shuffle(odd);first=rng.randrange(2)
   extra={h:(first+i)%2 for i,h in enumerate(odd)}
  for h in rels+['证据不足']:
   keys=[k for k in valid if k!=base and items[k]['lockedRelation']==h]
   rng.shuffle(keys);offset=extra[h] if extra and h in extra else rng.randrange(2)
   for j,k in enumerate(keys):a[k]['condition']=groups[1+(j+offset)%2]
  if any(a[k]['condition']=='缺失' for k in valid):raise ValueError('核对场景关系')
 pairs=[[k for k in a if k.split('-')[1]==c] for c in sorted({k.split('-')[1] for k in a})]
 if len(pairs)!=9 or any(len(x)!=2 for x in pairs):raise ValueError('气味编号错误')
 singles=[p for p in pairs if sum(k in valid for k in p)==1];rng.shuffle(singles)
 blocks=[[],[]];offset=rng.randrange(2)
 for pair in pairs:
  if pair in singles:
   pair.sort(key=lambda k:k not in valid)
   if (singles.index(pair)+offset)%2:pair.reverse()
  else:rng.shuffle(pair)
  for i,k in enumerate(pair):blocks[i].append(k)
 prev=None
 for i,block in enumerate(blocks):
  rng.shuffle(block)
  active=[k for k in block if k in valid]
  if prev and len(active)>1 and active[0].split('-')[1]==prev:active.append(active.pop(0))
  for j,k in enumerate(active+[k for k in block if k not in valid]):
   a[k].update(position=i*9+j+1,block=i+1)
  if active:prev=active[-1].split('-')[1]
 return a
def verify_sides(s):
 if not s['seed12'].endswith('-N9'):return
 for i,k in enumerate(s['pairs']):
  t=s['items'][k];side=sides(s['pid'])[i]
  if t.get('pairShown') and t.get('side12')!=side:raise ValueError('共创侧别错误')
  if t.get('decoded') and t['answer'] in ['左','右'] and t['decoded']!=('调整图' if t['answer']==side else '基准图'):raise ValueError('解盲结果不一致')

if __name__=='__main__':
 s=json.load(open(sys.argv[1]));a=assign(s['pid'],s['items'],s['seed12'],s.get('prior12'))
 if a!=s['allocation12']:sys.exit('分配不一致')
 verify_sides(s)
 print('分配及重闻顺序核对通过',s['pid'])

def audit_pair(s,six,nine,thirteen):
 if not s.get("seed12","").endswith("-N9"):return
 verify_sides(s)
 pid=s['pid'];expected=sides(pid)
 if [thirteen['第一对调整侧'],thirteen['第二对调整侧']]!=expected:raise ValueError(pid+' 表13侧别不一致')
 actual=[thirteen['实际一'],thirteen['实际二']]
 for i,k in enumerate(s['pairs']):
  t=s['items'][k]
  if t.get('answer') and t.get('decoded'):
   if actual[i]!=k or nine[k]['调整图位置']!=expected[i]:raise ValueError(k+' 表09与13侧别不符')
   valid=[x for x in six if x['试次']==k and x['合格'] in ['是','1','True']]
   if len(valid)!=1 or (valid[0]['调整侧'],valid[0]['回答'],valid[0]['解盲结果'])!=(expected[i],t['answer'],t['decoded']):raise ValueError(k+' 表06解盲不符')
