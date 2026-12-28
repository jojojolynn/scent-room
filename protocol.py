import base64, csv, io, json, os, threading, time, urllib.request, uuid, zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

root = Path("data")
store=Path("records")
store.mkdir(exist_ok=True, parents=True, mode=0o700)
templates = {}
with zipfile.ZipFile(root / "九气味现场材料.zip") as z:
    assert z.testzip() is None
    extras={f:z.read(f) for f in ("实验员照读稿.txt","编码规则.txt","复算.py","allocate9.py","baseline.py","基线模拟.csv","基线说明.txt","使用说明.txt","Study2复算.py")}
    for name in z.namelist():
        if name[:2].isdigit() and name.endswith(".csv"):
            templates[int(name[:2])] = (
                name,
                list(csv.reader(io.StringIO(z.read(name).decode("utf-8-sig")))),
            )
    images = {r[1]: z.read("基准图/" + r[4]) for r in templates[1][1][1:]}


    candidates=json.loads(z.read('候选图索引.json'))
    for c,ids in candidates.items():
        for x in ids[1:]:images[x]=z.read('候选图/'+x+'.png')
import allocate9 as algo
def resolved(s):
    a=s.get('allocation12',{})
    pid=s['pid']
    order={k:v for k,v in zip(s.get('pairs',[]),algo.sides(pid))}
    return sorted([dict(r,side=order.get(r["key"],"")) | a.get(r["key"],{}) for r in participants[pid]["trials"]],key=lambda x:x.get("position",x["order"]))
def allocate(s):
    pid=s['pid'];previous=get(pid)
    if previous.get('allocation12'):return {k:previous[k] for k in ('seed12','allocation12','prior12')}
    history={'balance':2}
    seed='ABC9-'+pid+'-N9'
    return dict(seed12=seed,prior12=history,allocation12=algo.assign(pid,s["items"],seed,history))
def validate12(pid,s,prior):
    pairs=s.get("pairs",[])
    if s.get('seed12'):algo.verify_sides(s)
    for i,k in enumerate(prior.get('pairs',[])):
        if prior['items'][k].get('decoded') and pairs[i:i+1]!=[k]:raise ValueError("已评价图对顺序不可改变")
    if len(set(pairs))!=len(pairs) or len(pairs)>2 or any(k not in pairs and v.get("answer") for k,v in s["items"].items()):raise ValueError("共创限两对不同经历")
    for r in participants[pid]['trials']:
        k=r['key'];t=s['items'][k];prev=prior.get('items',{}).get(k,{})
        if t.get('base',r['code']) not in candidates[r['code']]:raise ValueError('候选图不属于本气味')
        if prev.get('locked') and any(t.get(f)!=prev.get(f) for f in ('base','naturalRelation','lockedRelation','interviewMissing','locked')):raise ValueError('已锁定的经历不可重新分类')
    if s.get('allocation12') or prior.get('allocation12') or 2<=s['phase']<=4:
        if prior.get('allocation12'):
            if any(prior.get(f)!=s.get(f) for f in ('allocation12','seed12','prior12')):raise ValueError('分配已锁定')
        elif s.get('prior12')!={'balance':2} or s.get('seed12')!='ABC9-'+pid+'-N9' or s.get('allocation12')!=algo.assign(pid,s['items'],s['seed12'],s.get('prior12')):raise ValueError('请完成场景分配')
def rows(n):
    return templates[n][1][1:]


participants = {r[0]: dict(priority=r[1:10], trials=[],pairSides=algo.sides(r[0])) for r in rows(13)}
allocation = {r[0]: r for r in rows(9)}
blind = {r[0]: r[1] for r in rows(12)}
assert len(blind) == len(set(blind.values())) == len(allocation) == 594
assert len(candidates) == 9 and len(participants) == 33
for pid, pos, key, code, *_ in rows(2):
    _, odor, condition, side = allocation[key][:4]
    q = [r[2] for r in sorted(rows(3)) if r[0] == key]
    assert len(set(q)) == len(q) == 6 and key[:-3] == pid + "-" + code
    assert [key, ""] in [v[:2] for v in rows(10)] and [odor, code] in [r[:2] for r in rows(1)]
    participants[pid]["trials"].append(
        dict(
            key=key,
            code=code,event=key[-2:],
            order=int(pos),
            odor=odor,
            condition=condition,
            side=side,
            blind=blind[key],
            questions=q,
        )
    )
for plan in participants.values():
    tt = plan["trials"]
    assert [t["order"] for t in tt] == list(range(1, 19))
    assert sorted(plan["priority"]) == sorted(set(t["code"] for t in tt)) == sorted(candidates)


def get(pid):
    assert pid in participants
    f = store / (pid + ".json")
    return json.loads(f.read_text()) if f.exists() else {}


def write(f, data):
    tmp = f.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2))
    tmp.replace(f)


mutex = threading.RLock()
secret=None
class seedream:
    ArkError=Exception
def jobfile(k):
    assert k in blind
    return store / (k + ".job.json")


def job(k):
    f = jobfile(k)
    return json.loads(f.read_text()) if f.exists() else {}


for key in blind:
    j = job(key)
    if j.get("status") == "生成中":
        j.update(status="失败", error="服务重启，请重试")
        write(jobfile(key), j)


def edit(k, j, upload):
    start = time.time()
    try:
        if upload:
            data = base64.b64decode(upload, validate=True)
        else:raise ValueError()
        if not data.startswith(b"\x89PNG\r\n\x1a\n") or b"IEND" not in data[-32:]:
            raise ValueError()
        if data == images[j["base"]]:
            raise ValueError()
        (store / j["file"]).write_bytes(data)
        j["status"] = "待质检"
    except seedream.ArkError as e:
        j.update(status="失败",error=str(e))
    except Exception as e:
        j.update(
            status="失败",
            error="请检查服务、额度或 PNG 文件（不能为原图） "
            + str(getattr(e, "code", type(e).__name__)),
        )
    with mutex:
        j["seconds"] = round(time.time() - start, 1)
        write(jobfile(k), j)


def submit(body):
    k = body["key"]
    pid = k.split("-")[0]
    s = get(pid)
    t = s["items"][k]
    prev = job(k)
    upload = body.get("upload")
    if (
        not (s.get("consent") is True or (s.get("paper") is True and s.get("consent")=="见纸质同意书"))
        or s.get("allow") is not True
        or not t.get("locked")
        or t.get("version")
        or not t.get("prompt")
        or s["phase"] > 2
    ):
        raise ValueError("该试次不可制图")
    if prev.get("status") == "生成中" or prev.get("attempt", 0) >= 3:
        raise ValueError("正在生成或已达三次上限")
    if not upload and not secret:
        raise ValueError("未配置图片编辑服务，请导入 PNG")
    attempt = prev.get("attempt", 0) + 1
    j = dict(
        base=t.get("base",k.split("-")[1]),attempt=attempt,
        status="生成中",
        file=f"{k}-{attempt}.png",
        prompt=t["prompt"],
        model="外部导入",
        parameters="",
    )
    if prev:
        write(store / (k + f"-{attempt-1}.history.json"), prev)
    write(jobfile(k), j)
    edit(k,j,upload)


def approved(k, t):
    j = job(k)
    return (
        j.get("status") == "待质检" and t.get("passFile") == j["file"] and t.get("qc")
    )


def pic(k, t, personal):
    if personal:
        if not approved(k, t):
            raise ValueError("图像未通过质检")
        return (store / t["passFile"]).read_bytes()
    return images[t.get("base",k.split("-")[1])]


def shown(pid, k, pair):
    s = get(pid)
    tt = resolved(s)
    t = s["items"][k]
    r = next(x for x in tt if x["key"] == k)
    if pair:
        if (
            s["phase"] != 4
            or not all(s["items"][x["key"]].get("done") for x in tt)
            or k not in s["pairs"]
        ):
            raise ValueError("请先完成重闻回忆")
        left = r["side"] == "左"
        return [pic(k, t, left), pic(k, t, not left)]
    if (
        s["phase"] != 3
        or tt[s["index"]]["key"] != k
        or t.get("done")
        or not t.get("version")
        or t.get("missing")
    ):
        raise ValueError("试次未开放")
    if r["condition"]=="仅闻香":
        return []
    return [pic(k, t, t["version"] == "个性化" and r["condition"] == "个性化")]


def export(pid):
    s = get(pid)
    buf = io.BytesIO()
    out = {i: [] for i in templates}
    out[1] = rows(1)

    def ts(t):
        return time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(t / 1000)) if t else ""

    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zipout:
        prior=[]
        for r in resolved(s):
            k = r["key"]
            t = s["items"][k]
            base=t.get("base",r["code"])
            odor_only = r["condition"]=="仅闻香"
            v = lambda key: t.get(key, "")
            mode="自适应演练" if s.get("adapt") else "完整采集"
            for seq,e in enumerate(t.get("trace",[]),1):
                out[19].append([k,mode,(s.get("rule") or {}).get("version","预排"),seq,e["time"],e["event"],e["item"],e["source"],json.dumps(e["states"],ensure_ascii=False),"、".join(e["options"]),e["suggested"],e["why"],e["sec"],v("stopReason")])
            dec=t.get("decision") or {}
            number=lambda x: int(x)+1 if str(x).isdigit() else ""
            for item in dec.get("list",[]) or [None]:
                c=t["clues"][item["i"]] if item else {}
                out[20].append([k,item["i"]+1 if item else "",c.get("cat",""),c.get("rank",""),not c.get("blocked") if item else "",item["op"] if item else "",item["ok"] if item else "",item["level"] if item else "","、".join(map(str,dec.get("order",[]))),number(dec.get("suggestion")),number(v("selected")) if s.get("allow") and not v("missing") else "","手选" if v("manual") else "默认",dec.get("why",""),v("choiceReason"),bool(c.get("essential")),s.get("allow",""),mode])
            out[2].append(
                [
                    pid,
                    r["order"],
                    k,
                    r["code"],
                    v("smell"),
                    v("story"),
                    v("free"),
                    v("confirmSec"),
                    v("interviewMissing"), v("confirmNotes"), v("initialRecord"),r["event"],
                ]
            )
            for i, q in enumerate(t["qs"]):
                out[3].append(
                    [
                        k,
                        i + 1,
                        r["questions"][i],
                        q.get("seq", ""),
                        "访谈",
                        q.get("status", ""),
                        q.get("sec", ""),
                        q.get("quote", ""),
                        ",".join(
                            str(a + 1)
                            for a, u in enumerate(t["clues"])
                            if u.get("source") == r["questions"][i]
                            and u.get("yes")
                            and u.get("key")
                            and u.get("visible")
                        ),q.get("clarify",False),
                    ]
                )
            for i, c in enumerate(t["clues"]):
                out[4].append(
                    [
                        k,
                        i + 1,
                        "自由" if c["source"] == "自由" else "追问",
                        c["source"],
                        c.get("quote", ""),
                        c["cat"],
                        c.get("yes", False),
                        c.get("key", False),
                        c.get("visible", False),
                        all(c.get(x) for x in ("yes", "key", "visible")),
                        c.get("base", ""),
                        c.get("rel", ""),
                        c.get("target", ""),
                        "否",
                    ]
                )
            if v("newClue"):
                out[4].append(
                    [
                        k,
                        "POST",
                        "双图共创",
                        "",
                        v("newClue"),
                        "",
                        "",
                        "",
                        "",
                        "否",
                        "",
                        "",
                        v("pairReason"),
                        "是",
                    ]
                )
            j = job(k)
            for n in range(1, j.get("attempt", 0) + 1):
                h = (
                    j
                    if n == j["attempt"]
                    else json.loads((store / f"{k}-{n}.history.json").read_text())
                )
                ok = h["file"] == v("passFile")
                c = (
                    t["clues"][int(t["selected"])]
                    if str(v("selected")).isdigit()
                    else {}
                )
                out[6].append(
                    [
                        k,
                        k + "-" + str(n),
                        int(v("selected")) + 1 if c else "",
                        c.get("cat", ""),
                        c.get("rel", ""),
                        c.get("base", ""),
                        c.get("target", ""),
                        h["model"],
                        h.get("parameters",""),
                        h["prompt"],
                        h["file"],
                        h.get("seconds", ""),
                        v("qc"),
                        ok,
                        t.get("rejections",{}).get(h["file"],h.get("error","")),
                        r["side"],
                        v("answer") if ok else "",
                        v("decoded") if ok else "",
                        v("pairReason") if ok else "",
                    ]
                )
                if (store / h["file"]).is_file():
                    zipout.write(store / h["file"], "images/" + h["file"])
            actual=t.get("presented") or {}
            ver=actual.get("version",v("version")) if v("show") else ""
            rel=t.get("lockedRelation",v("relation"))
            target=t.get("lockedTarget") or {}
            back=r["condition"]=="个性化" and ver=="基准" and (rel!="相容" or s.get("prior12",{}).get("balance")==2)
            out[9].append(
                [
                    k,
                    r["odor"],
                    r["condition"],
                    r["side"],
                    rel,v("prompt"),ver,
                    actual.get("file",v("passFile") if ver=="个性化" else base+".png" if ver=="基准" else ""),
                    v("fallback") if back else "","ABC9N9-v2" if s.get("prior12",{}).get("balance")==2 else "ABC9N9",
                    ts(v("lockedAt")),ts(v("versionAt")),ts(v("show")),
                    target.get("id",""),target.get("category",""),target.get("operation",""),
                    int(ver=="个性化") if ver in ("个性化","基准") else "",
                    int(back) if r["condition"]=="个性化" and ver else "",
                    r["condition"]+"×"+rel if rel and rel!="证据不足" else "证据不足",
                    base+".png",v("passFile"),r["event"],v("naturalRelation") or rel,base,s.get("seed12",""),r.get("block",""),int(rel=="相容" and r["condition"]=="个性化" and ver=="基准"),
                ]
            )
            out[10].append(
                [
                    k,
                    r.get("position",""),
                    ts(v("sniff")),
                    "" if odor_only else ts(v("show")),
                    ts(v("begin")) + " / " + ts(v("end")),
                    v("record"),
                    t.get("onset") if t.get("onset") is not None else "",
                    v("match"),
                    v("familiar"),
                    v("natural"),
                    v("why"),
                    v("missing"),ts(v("show")),
                    "不适用" if odor_only else ("中断" if v("missing") else "适用"),
                    round((t["end"]-t["begin"])/1000,3) if v("end") else "",
                    v("first"),"" if odor_only else len(t.get("fixTimes",[])),
                    "、".join(map(str,t.get("fixTimes",[]))),"缺失" if v("missing") else "未提及" if v("noEvent") else "已核听" if t.get("onset") not in (None,"") else "待核听",
                ]
            )
            baseline=" ｜ ".join(filter(None,[v("story"),*[q.get("quote") for q in t["qs"]],v("confirmNotes"),*[c.get("quote") for c in t["clues"]]]))
            import re
            norm=lambda x:re.sub(r"[^a-zA-Z0-9一-龥]","",x)
            segs=[z for clip in t.get("clips",{}).get("recall",[]) for z in clip.get("segments",[])]
            if not segs or norm("".join(z["text"] for z in segs))!=norm(v("recall")):
                segs=[dict(text=v("recall"),start="",end="")]
            for j,z in enumerate(segs,1):
                text=z["text"]
                hints=[]
                if not odor_only and re.search("图里|图上|画里|画中|画错|不是这样|不对|应该是|不是.*是",text):hints.append("核对纠图")
                if re.search("那天|那次|有一次|当时|我记得|那年|那晚",text):hints.append("核对经历起点")
                if re.search("大概|应该|好像|看起来|猜",text):hints.append("核对推测")
                if norm(text) and norm(text) in norm(baseline):hints.append("初访有相同文字")
                out[18].append([r["blind"],j,z["start"],z["end"],text,"、".join(hints),v("first"),"、".join(map(str,t.get("fixTimes",[]))),out[9][-1][7]])
            out[11].append([r["blind"]])
            out[12].append([k, r["blind"]])
            if "images/"+base+".png" not in zipout.namelist():zipout.writestr("images/"+base+".png",images[base])
            out[14].append([r["blind"], v("recall")])
            other=s['items'][k[:-2]+('02' if r['event']=='01' else '01')]
            other_text=' ｜ '.join(filter(None,[other.get('story'),*[q.get('quote') for q in other['qs']],other.get('confirmNotes'),*[c.get('quote') for c in other['clues']]]))
            out[15].append([r["blind"],v("story")," ｜ ".join(q["quote"] for q in t["qs"] if q.get("quote")),v("confirmNotes")," ｜ ".join(c["quote"] for c in t["clues"] if c.get("quote")),v("recall"),other_text])
            out[15][-1].extend([r.get("position",""),t.get("recallMode","未记录"),r["blind"],blind[k[:-2]+("02" if r["event"]=="01" else "01")],"、".join(prior)])
            if t.get("begin"):prior.append(r["blind"])
            out[17].append([r["blind"],"缺失" if v("missing") else "","",v("missing"),"","","","",int(bool(v("passFile") and v("qc")))])
        for f,data in extras.items():zipout.writestr(f,data)
        a = lambda key: s.get(key, "")
        for option in s.get("choices") or [{}]:
            out[7].append(
                [
                    pid,
                    option.get("topics", ""),
                    option.get("sec", ""),
                    option.get("kept", ""),
                    option.get("total", ""),
                    a("coverage"),
                    a("essential"),
                    a("feedback"),option.get("n") in s.get("presented",[]),s.get("accepted",{}).get(str(option.get("n")),False),a("preferred"),a("preferenceReason"),
                ]
            )
        out[8].append(
            [
                pid,
                ts(a("start")),
                a("consent"),
                "见纸质同意书" if a("paper") else a("audio"),
                "见纸质同意书" if a("paper") else a("allow"),
                a("checked"),
                a("batch"),
                "ABC9N9",
                a("device"),
                a("stop"),
                a("wait"),
                round(((a("finish") or time.time() * 1000) - a("start")) / 1000),
                "",
                a("verified"),
            ]
        )
        used = [
            k for k in s.get("pairs", []) if s["items"][k].get("answer")
        ]
        out[13].append(
            [
                pid,
                *participants[pid]["priority"],
                *(used + [""] * (2 - len(used))),
                *([s["allocation12"][k]["condition"] for k in used]+[""]*(2-len(used))),
                a("reason"),*algo.sides(pid),
            ]
        )
        for n, lines in out.items():
            name, headers = templates[n]
            f = io.StringIO()
            w = csv.writer(f)
            w.writerow(headers[0])
            if n in (11, 14, 15, 17):
                lines.sort(key=lambda row: row[0])
            if n==2:lines.sort(key=lambda x:int(x[1]))
            for row in lines:
                w.writerow(
                    [
                        (
                            "'" + x
                            if isinstance(x, str) and x.startswith(("=", "+", "-", "@"))
                            else x
                        )
                        for x in row
                    ]
                    + [""] * (len(headers[0]) - len(row))
                )
            zipout.writestr(name, f.getvalue().encode("utf-8-sig"))
        zipout.writestr("session.json", json.dumps(s, ensure_ascii=False, indent=2))
    return buf.getvalue()

def route(url,arg,practice):
    body=json.loads(arg)
    pid=body.get('pid')
    k=url.split('/')[-1]
    if url=='/plan':return dict(plans=participants,candidates=candidates,localASR=False,metricsV2=True,openRecall=True,nineABC=True,s2rules=True,practice=practice,ready=False,model='PNG',host='',sessions={i:get(i).get('phase') for i in participants})
    if url.startswith('/session/'):return get(k)
    if url.startswith('/jobs/'):return {r['key']:job(r['key']) for r in participants[k]['trials']}
    if url=='/allocate':return allocate(get(pid))
    if url=='/generate':submit(body);return True
    if url=='/save':
        s=body['session'];prior=get(pid)
        if prior.get('rev',0)!=s.get('rev',0) or s['pid']!=pid:raise ValueError('会话已改变，请刷新')
        validate12(pid,s,prior)
        s['rev']=prior.get('rev',0)+1
        write(store/(pid+'.json'),s)
        return s['rev']
    raise ValueError(url)
